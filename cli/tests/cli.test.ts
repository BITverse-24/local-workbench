import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { LocalCoreClient, HttpCoreClient } from "../src/client.js";
import { decideConfirmation } from "../src/confirm.js";
import { runExecCommand } from "../src/commands/exec.js";
import { runBatchCommand } from "../src/commands/batch.js";
import { runWatchPass } from "../src/commands/watch.js";
import { startWorkbenchHttpServer, type WorkbenchHttpServer } from "../src/server.js";

describe("workbench CLI commands (exec, batch, watch, confirm, --server)", () => {
  const dirs: string[] = [];
  const servers: http.Server[] = [];
  let httpServer: WorkbenchHttpServer | null = null;
  let localClient: LocalCoreClient | null = null;

  afterEach(async () => {
    try { await httpServer?.close(); } catch {}
    try { await localClient?.close(); } catch {}
    httpServer = null;
    localClient = null;
    for (const s of servers.splice(0)) {
      await new Promise<void>((r) => s.close(() => r()));
    }
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  async function startMockOpenAIServer(): Promise<string> {
    const srv = http.createServer(async (req, res) => {
      const url = req.url ?? "";
      if (url.endsWith("/models")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "mock-qwen" }] }));
        return;
      }
      if (url.endsWith("/chat/completions")) {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.from(c));
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (body.stream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "CLI mock answer." } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
        } else {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            choices: [{ message: { role: "assistant", content: "CLI mock answer." }, finish_reason: "stop" }],
          }));
        }
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    servers.push(srv);
    const addr = srv.address() as any;
    return `http://127.0.0.1:${addr.port}/v1`;
  }

  async function makeEnv() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-cli-test-"));
    dirs.push(tmp);
    const endpoint = await startMockOpenAIServer();
    const dataDir = path.join(tmp, "data");
    const modelsPath = path.join(tmp, "models.json");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      modelsPath,
      JSON.stringify({
        models: [
          {
            id: "draft-qwen",
            runtime: "llama-server",
            baseUrl: endpoint,
            model: "mock-qwen",
            capabilities: ["text", "structured-output", "code-generation"],
            requestTimeoutMs: 30_000,
            healthPath: "/models",
            enabled: true,
            contextLength: 8192,
          },
        ],
      }),
    );
    localClient = new LocalCoreClient({
      dataDir,
      modelsPath,
      schemaPath: path.resolve("core/src/persistence/schema.sql"),
      restoreWorkspace: false,
    });
    return { tmp, client: localClient };
  }

  it("enforces non-interactive confirmation fail-safe vs --auto-approve", async () => {
    const denied = await decideConfirmation(
      { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
      { action: "write_file", summary: "Write foo.ts" },
    );
    expect(denied.approved).toBe(false);

    const scoped = await decideConfirmation(
      { autoApprove: false, approveScope: "workspace", json: true, interactiveTty: false },
      { action: "write_file", summary: "Write foo.ts" },
    );
    expect(scoped.approved).toBe(true);

    const auto = await decideConfirmation(
      { autoApprove: true, approveScope: "none", json: true, interactiveTty: false },
      { action: "execute_python", summary: "Run script" },
    );
    expect(auto.approved).toBe(true);
  });

  it("runs exec in-process and via --server HTTP+SSE client", async () => {
    const { client } = await makeEnv();

    const inProc = await runExecCommand(client, {
      task: "Say hello",
      mode: "chat",
      files: [],
      json: true,
      timeoutMs: 15_000,
      confirmationPolicy: { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
    });
    expect(inProc.ok).toBe(true);
    expect(inProc.finalText).toContain("CLI mock answer.");

    httpServer = await startWorkbenchHttpServer(client.core, { port: 0, token: "cli-tok" });
    const httpClient = new HttpCoreClient(httpServer.url, httpServer.token);
    const viaServer = await runExecCommand(httpClient, {
      task: "Say hello over HTTP",
      mode: "chat",
      files: [],
      json: true,
      timeoutMs: 15_000,
      confirmationPolicy: { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
    });
    expect(viaServer.ok).toBe(true);
    expect(viaServer.finalText).toContain("CLI mock answer.");
  });

  it("runs batch over multiple files and watch --once with manifest deduplication", async () => {
    const { tmp, client } = await makeEnv();
    const inbox = path.join(tmp, "inbox");
    fs.mkdirSync(inbox, { recursive: true });
    for (let i = 1; i <= 5; i++) {
      fs.writeFileSync(path.join(inbox, `report-${i}.txt`), `Report ${i} contents.`);
    }

    const batchRes = await runBatchCommand(client, {
      inputDir: inbox,
      glob: "*.txt",
      promptTemplate: "Summarize {{filename}} ({{basename}})",
      mode: "chat",
      concurrency: 1,
      continueOnError: false,
      json: true,
      timeoutMs: 15_000,
      confirmationPolicy: { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
    });
    expect(batchRes.results[0]?.error).toBeUndefined();
    expect(batchRes.ok).toBe(true);
    expect(batchRes.total).toBe(5);
    expect(batchRes.succeeded).toBe(5);

    const watchState = path.join(tmp, "watch-state.json");
    const pass1 = await runWatchPass(client, {
      dir: inbox,
      glob: "*.txt",
      promptTemplate: "Summarize {{filename}}",
      mode: "chat",
      stateFile: watchState,
      intervalMs: 1000,
      once: true,
      json: true,
      timeoutMs: 15_000,
      confirmationPolicy: { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
    });
    expect(pass1.processed).toBe(5);
    expect(pass1.skipped).toBe(0);

    const pass2 = await runWatchPass(client, {
      dir: inbox,
      glob: "*.txt",
      promptTemplate: "Summarize {{filename}}",
      mode: "chat",
      stateFile: watchState,
      intervalMs: 1000,
      once: true,
      json: true,
      timeoutMs: 15_000,
      confirmationPolicy: { autoApprove: false, approveScope: "none", json: true, interactiveTty: false },
    });
    expect(pass2.processed).toBe(0);
    expect(pass2.skipped).toBe(5);
  });
});
