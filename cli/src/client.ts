import fs from "node:fs";
import path from "node:path";
import { createWorkbenchCore, type WorkbenchCore } from "../../core/src/core.js";
import type {
  ExecutionMode,
  ModelRegistryEntry,
  RunEvent,
  RunSnapshot,
  RunVerificationReport,
} from "../../core/src/shared/contracts.js";
import { resolveCliStorage } from "./storage.js";

function inferMediaType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".csv": "text/csv",
    ".json": "application/json",
    ".md": "text/markdown",
    ".txt": "text/plain",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
  };
  return map[ext] ?? "application/octet-stream";
}

export interface ExecutionClient {
  listModels(): Promise<ModelRegistryEntry[]>;
  registerWorkspace(dirPath: string): Promise<unknown>;
  createChat(title?: string): Promise<{ chatId: string }>;
  sendMessage(input: { chatId: string; role: "user"; content: string; attachmentIds?: string[] }): Promise<{ messageId: string }>;
  registerAttachment(input: { chatId: string; sourcePath: string }): Promise<{ attachmentId: string; filename: string; runId: string }>;
  startRun(input: {
    chatId: string;
    selectedModel: string;
    mode: ExecutionMode;
    userMessageId: string;
    userText: string;
    attachmentTokens?: string[];
  }): Promise<{ runId: string }>;
  confirmRun(runId: string, actionId: string, approved: boolean): Promise<void>;
  cancelRun(runId: string): Promise<void>;
  getSnapshot(runId: string): Promise<RunSnapshot | undefined>;
  getVerificationReport(runId: string): Promise<RunVerificationReport | undefined>;
  getArtifact(runId: string, artifactId: string): Promise<ReturnType<WorkbenchCore["runs"]["getArtifact"]>>;
  subscribeRunEvents(runId: string, onEvent: (event: RunEvent) => void): () => void;
  close(): Promise<void>;
}

export class LocalCoreClient implements ExecutionClient {
  readonly core: WorkbenchCore;

  constructor(options: { dataDir?: string; modelsPath?: string; schemaPath?: string; restoreWorkspace?: boolean } = {}) {
    const paths = resolveCliStorage(options);
    this.core = createWorkbenchCore({
      dataDir: paths.dataDir,
      modelsPath: paths.modelsPath,
      schemaPath: paths.schemaPath,
      restoreWorkspace: options.restoreWorkspace ?? false,
    });
  }

  async listModels(): Promise<ModelRegistryEntry[]> {
    return [...this.core.models.getGateway().registry.values()].filter((m) => m.enabled !== false);
  }

  async registerWorkspace(dirPath: string): Promise<unknown> {
    return this.core.workspace.register(dirPath);
  }

  async createChat(title?: string): Promise<{ chatId: string }> {
    return this.core.chats.create(title);
  }

  async sendMessage(input: { chatId: string; role: "user"; content: string; attachmentIds?: string[] }) {
    const res = this.core.chats.sendMessage(input);
    return { messageId: res.messageId };
  }

  async registerAttachment(input: { chatId: string; sourcePath: string }) {
    const buf = fs.readFileSync(input.sourcePath);
    const res = this.core.runs.registerAttachment({
      chatId: input.chatId,
      filename: path.basename(input.sourcePath),
      mediaType: inferMediaType(input.sourcePath),
      sizeBytes: buf.byteLength,
      base64OrBuffer: buf,
    });
    return { attachmentId: res.attachment.attachmentId, filename: res.attachment.filename, runId: res.runId };
  }

  async startRun(input: Parameters<ExecutionClient["startRun"]>[0]) {
    return this.core.runs.start(input);
  }

  async confirmRun(runId: string, actionId: string, approved: boolean) {
    this.core.runs.confirm({ runId, actionId, approved });
  }

  async cancelRun(runId: string) {
    this.core.runs.cancel(runId);
  }

  async getSnapshot(runId: string) {
    return this.core.runs.getSnapshot({ runId });
  }

  async getVerificationReport(runId: string) {
    return this.core.runs.getVerificationReport(runId);
  }

  async getArtifact(runId: string, artifactId: string) {
    return this.core.runs.getArtifact(runId, artifactId);
  }

  subscribeRunEvents(runId: string, onEvent: (event: RunEvent) => void): () => void {
    return this.core.onRunEvent((ev) => {
      if (ev.runId === runId) onEvent(ev);
    });
  }

  async close() {
    this.core.close();
  }
}

export class HttpCoreClient implements ExecutionClient {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(serverUrl: string, token: string = process.env.WORKBENCH_TOKEN ?? "") {
    const parsed = new URL(serverUrl);
    if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsed.hostname)) {
      throw new Error(`Refusing non-loopback server URL "${serverUrl}"`);
    }
    this.baseUrl = serverUrl.replace(/\/+$/, "");
    this.headers = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  private async request<T>(method: string, route: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${route}`, {
      method,
      headers: this.headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      throw new Error(parsed?.error || `HTTP ${res.status} ${res.statusText}`);
    }
    return parsed as T;
  }

  async listModels(): Promise<ModelRegistryEntry[]> {
    const res = await this.request<{ models: ModelRegistryEntry[] }>("GET", "/v1/models");
    return res.models.filter((m) => m.enabled !== false);
  }

  async registerWorkspace(dirPath: string): Promise<unknown> {
    return this.request("POST", "/v1/workspace", { dirPath });
  }

  async createChat(title?: string): Promise<{ chatId: string }> {
    return this.request("POST", "/v1/chats", { title });
  }

  async sendMessage(input: { chatId: string; role: "user"; content: string; attachmentIds?: string[] }) {
    return this.request<{ messageId: string }>("POST", `/v1/chats/${encodeURIComponent(input.chatId)}/messages`, input);
  }

  async registerAttachment(input: { chatId: string; sourcePath: string }) {
    const buf = fs.readFileSync(input.sourcePath);
    const res = await this.request<{ runId: string; attachment: { attachmentId: string; filename: string } }>(
      "POST",
      "/v1/attachments",
      {
        chatId: input.chatId,
        filename: path.basename(input.sourcePath),
        mediaType: inferMediaType(input.sourcePath),
        sizeBytes: buf.byteLength,
        base64OrBuffer: buf.toString("base64"),
      },
    );
    return { attachmentId: res.attachment.attachmentId, filename: res.attachment.filename, runId: res.runId };
  }

  async startRun(input: Parameters<ExecutionClient["startRun"]>[0]) {
    return this.request<{ runId: string }>("POST", "/v1/runs", input);
  }

  async confirmRun(runId: string, actionId: string, approved: boolean) {
    await this.request("POST", `/v1/runs/${encodeURIComponent(runId)}/confirm`, {
      actionId,
      approved,
    });
  }

  async cancelRun(runId: string) {
    await this.request("POST", `/v1/runs/${encodeURIComponent(runId)}/cancel`, {});
  }

  async getSnapshot(runId: string) {
    try {
      return await this.request<RunSnapshot>("GET", `/v1/runs/${encodeURIComponent(runId)}`);
    } catch {
      return undefined;
    }
  }

  async getVerificationReport(runId: string) {
    try {
      return await this.request<RunVerificationReport>("GET", `/v1/runs/${encodeURIComponent(runId)}/verification`);
    } catch {
      return undefined;
    }
  }

  async getArtifact(runId: string, artifactId: string) {
    return this.request<any>("GET", `/v1/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}`);
  }

  subscribeRunEvents(runId: string, onEvent: (event: RunEvent) => void): () => void {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${this.baseUrl}/v1/runs/${encodeURIComponent(runId)}/events`, {
          headers: this.headers,
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLines = frame
              .split("\n")
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trim());
            if (dataLines.length === 0) continue;
            try {
              onEvent(JSON.parse(dataLines.join("\n")) as RunEvent);
            } catch {}
          }
        }
      } catch {}
    })();
    return () => controller.abort();
  }

  async close() {}
}
