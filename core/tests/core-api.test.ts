import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWorkbenchCore, type WorkbenchCore } from "../src/core.js";
import { ModelGateway } from "../src/gateway/model-gateway.js";

describe("WorkbenchCore API (transport-free)", () => {
  const dirs: string[] = [];
  let core: WorkbenchCore | null = null;

  afterEach(() => {
    try {
      core?.close();
    } catch {}
    core = null;
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupCore() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wb-core-test-"));
    dirs.push(tmp);
    const dataDir = path.join(tmp, "data");
    const wsDir = path.join(tmp, "workspace");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(wsDir, { recursive: true });

    const modelEntry = {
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
    fs.writeFileSync(modelsPath, JSON.stringify({ models: [modelEntry] }));

    const gateway = new ModelGateway(undefined, [modelEntry as any]);
    gateway.chatWithTools = async (_modelId, _messages, _tools, opts) => {
      opts?.onChunk?.("Core API chat reply.");
      return {
        ok: true,
        value: { content: "Core API chat reply.", tool_calls: [] },
        telemetry: { durationMs: 5, tokensIn: 10, tokensOut: 5 },
      };
    };

    core = createWorkbenchCore({
      dataDir,
      modelsPath,
      schemaPath: path.resolve("core/src/persistence/schema.sql"),
      restoreWorkspace: false,
      gateway,
    });

    return { core, wsDir, dataDir };
  }

  it("manages chats, messages, settings, workspace, and runs without IPC", async () => {
    const { core: c, wsDir } = setupCore();

    const { chatId } = c.chats.create("Core Test Chat");
    expect(chatId).toBeTruthy();

    c.settings.set("theme", "dark");
    expect(c.settings.get("theme")).toBe("dark");

    const ws = c.workspace.register(wsDir);
    expect(ws.root).toBe(fs.realpathSync(wsDir));

    const events: string[] = [];
    const unsub = c.onRunEvent((ev) => events.push(ev.type));

    const msg = c.chats.sendMessage({ chatId, role: "user", content: "Hello core" });
    const { runId } = await c.runs.start({
      chatId,
      selectedModel: "draft-qwen3",
      mode: "chat",
      userMessageId: msg.messageId,
      userText: "Hello core",
    });

    const terminal = await c.runs.waitForTerminal(runId, 10_000);
    expect(terminal.type).toBe("run_state");
    expect((terminal as any).state).toBe("completed");
    expect(events).toContain("run_state");

    const snap = c.runs.getSnapshot({ runId });
    expect(snap?.state).toBe("completed");
    const messages = c.chats.getMessages(chatId).messages;
    expect(messages.some((m) => m.role === "assistant" && m.content.includes("Core API chat reply."))).toBe(true);

    unsub();
  });
});
