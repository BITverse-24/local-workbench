import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWorkbenchCore, type WorkbenchCore } from "../../core/src/core.js";
import { ModelGateway } from "../../core/src/gateway/model-gateway.js";
import { startWorkbenchHttpServer, type WorkbenchHttpServer } from "../src/server.js";

describe("Workbench Loopback HTTP+SSE Server", () => {
  const dirs: string[] = [];
  let core: WorkbenchCore | null = null;
  let server: WorkbenchHttpServer | null = null;

  afterEach(async () => {
    try { await server?.close(); } catch {}
    try { core?.close(); } catch {}
    server = null;
    core = null;
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function makeCore() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-srv-"));
    dirs.push(tmp);
    const dataDir = path.join(tmp, "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const entry = {
      id: "draft-qwen3",
      runtime: "lmstudio" as const,
      baseUrl: "http://127.0.0.1:1234/v1",
      model: "mock-draft",
      capabilities: ["text", "tools", "stream"] as const,
      requestTimeoutMs: 30_000,
      healthPath: "/models" as const,
      enabled: true,
      contextLength: 8192,
    };
    const modelsPath = path.join(tmp, "models.json");
    fs.writeFileSync(modelsPath, JSON.stringify({ models: [entry] }));
    const gateway = new ModelGateway(undefined, [entry as any]);
    gateway.chatWithTools = async (_m, _msgs, _tools, opts) => {
      opts?.onChunk?.("Hello from HTTP server!");
      return {
        ok: true,
        value: { content: "Hello from HTTP server!", tool_calls: [] },
        telemetry: { durationMs: 3, tokensIn: 10, tokensOut: 5 },
      };
    };
    core = createWorkbenchCore({
      dataDir,
      modelsPath,
      schemaPath: path.resolve("core/src/persistence/schema.sql"),
      restoreWorkspace: false,
      gateway,
    });
    return core;
  }

  it("refuses non-loopback host binding", async () => {
    const c = makeCore();
    await expect(startWorkbenchHttpServer(c, { host: "0.0.0.0", port: 0, token: "secret" })).rejects.toThrow(/non-loopback/);
  });

  it("enforces bearer auth and serves chats, runs, and SSE events", async () => {
    const c = makeCore();
    server = await startWorkbenchHttpServer(c, { host: "127.0.0.1", port: 0, token: "test-token" });

    const unauth = await fetch(`${server.url}/v1/health`);
    expect(unauth.status).toBe(401);

    const headers = { Authorization: "Bearer test-token", "Content-Type": "application/json" };
    const health = await fetch(`${server.url}/v1/health`, { headers });
    expect(health.status).toBe(200);

    const chatRes = await fetch(`${server.url}/v1/chats`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title: "HTTP Test" }),
    });
    expect(chatRes.status).toBe(201);
    const { chatId } = (await chatRes.json()) as { chatId: string };

    const msgRes = await fetch(`${server.url}/v1/chats/${chatId}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ role: "user", content: "Hi server" }),
    });
    const { messageId } = (await msgRes.json()) as { messageId: string };

    const runRes = await fetch(`${server.url}/v1/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        chatId,
        selectedModel: "draft-qwen3",
        mode: "chat",
        userMessageId: messageId,
        userText: "Hi server",
      }),
    });
    expect(runRes.status).toBe(201);
    const { runId } = (await runRes.json()) as { runId: string };

    const term = await c.runs.waitForTerminal(runId, 10_000);
    expect((term as any).state).toBe("completed");

    const sseRes = await fetch(`${server.url}/v1/runs/${runId}/events`, { headers });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("connected");
    await reader.cancel();
  });
});
