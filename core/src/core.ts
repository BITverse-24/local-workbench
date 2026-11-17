// Framework-agnostic WorkbenchCore runtime (core/src/core.ts).
// Zero Electron or IPC dependencies; shared by the Electron IPC adapter,
// the `workbench` CLI, and the loopback HTTP+SSE server.

if (typeof (Promise as any).try !== "function") {
  (Promise as any).try = function <T>(fn: (...args: any[]) => T, ...args: any[]): Promise<T> {
    return new Promise((resolve) => resolve(fn(...args)));
  };
}

import type {
  ChatTitleEvent,
  ExecutionCapabilities,
  ModelEndpointTestResult,
  OnboardingStatus,
  RunEvent,
  RunSnapshot,
  RunVerificationReport,
} from "./shared/contracts.js";
import { setDataDir } from "./run/filesystem.js";
import { closeDb, configurePersistence, getDb, initDb } from "./persistence/db.js";
import { configureModels } from "./gateway/registry.js";
import type { ModelGateway } from "./gateway/model-gateway.js";
import { RunManager, type StartRunInput } from "./run/manager.js";
import { recoverInterruptedModeRuns } from "./run/recovery.js";
import { reconcileInterruptedExecutions } from "./run/execution-ledger.js";
import { selectSourcePages } from "./run/source-page-selection.js";
import { createMessageAttempt } from "./run/message-attempt.js";
import { HarnessManager, type WorkspaceEvent } from "./harness/harness-manager.js";
import { suggestWorkspacePaths } from "./harness/workspace-references.js";
import { RAGService } from "./rag/rag-service.js";
import { RAGGroundingProvider } from "./grounding/rag-grounding-provider.js";
import { RAGDatabase } from "../../ai/rag/db.js";
import { setHtmlRendererHooks, type HtmlPdfOptions } from "./run/html-renderer.js";
import { archiveChat, createChat, listChats, renameChat, initializeChatTitle } from "./persistence/chats.js";
import { addMessage, editMessage, listMessages, type Message } from "./persistence/messages.js";
import { getSetting, setSetting } from "./persistence/settings-store.js";
import { getExecutionCapabilities } from "./tools/execution-capabilities.js";
import {
  getOnboardingStatus,
  resetOnboarding,
  restoreSavedModelConfig,
  saveModelConfig,
  testModelEndpoint,
} from "./onboarding-service.js";

export interface CoreConfig {
  agentV3Preview?: boolean;
  dataDir: string;
  modelsPath: string;
  schemaPath: string;
  restoreWorkspace?: boolean;
  embeddingConfig?: {
    baseUrl: string;
    model: string;
    apiKey?: string;
  };
  renderHtmlToPdf?: (html: string, options?: HtmlPdfOptions) => Promise<Buffer>;
  gateway?: ModelGateway;
}

export interface SendMessageInput {
  chatId: string;
  role: "user" | "assistant" | "system";
  content: string;
  attachmentIds?: string[];
}

export interface WorkbenchCore {
  readonly dataDir: string;
  readonly manager: RunManager;
  readonly harness: HarnessManager;
  readonly ragService: RAGService;

  onRunEvent(listener: (event: RunEvent) => void): () => void;
  onWorkspaceEvent(listener: (event: WorkspaceEvent) => void): () => void;
  onChatTitleEvent(listener: (event: ChatTitleEvent) => void): () => void;

  runs: {
    start(input: StartRunInput): Promise<{ runId: string }>;
    resume(runId: string, largerGenerationAllowance?: boolean): Promise<{ runId: string }>;
    confirm(input: Parameters<RunManager["confirm"]>[0]): ReturnType<RunManager["confirm"]>;
    cancel(runId: string): ReturnType<RunManager["cancel"]>;
    getSnapshot(input: { chatId?: string; runId?: string }): RunSnapshot | undefined;
    getArtifact(runId: string, artifactId: string): ReturnType<RunManager["artifact"]>;
    getVerificationReport(runId: string): RunVerificationReport | undefined;
    history(limit?: number): ReturnType<RunManager["history"]>;
    registerAttachment(input: Parameters<RunManager["registerAttachment"]>[0]): ReturnType<RunManager["registerAttachment"]>;
    selectSourcePages(input: Parameters<typeof selectSourcePages>[0]): void;
    getCapabilities(): Promise<ExecutionCapabilities>;
    health(): ReturnType<RunManager["health"]>;
    waitForTerminal(runId: string, timeoutMs?: number): Promise<RunEvent>;
  };

  chats: {
    create(title?: string): { chatId: string };
    list(limit?: number): { chats: ReturnType<typeof listChats> };
    archive(chatId: string): void;
    rename(chatId: string, title: string): void;
    getMessages(chatId: string): { messages: Message[] };
    sendMessage(input: SendMessageInput): { messageId: string; seq: number; chatTitle?: ChatTitleEvent };
    editMessage(messageId: string, content: string): void;
    createAttempt(messageId: string, content: string): ReturnType<typeof createMessageAttempt>;
  };

  settings: {
    get<T = unknown>(key: string): T | null;
    set(key: string, value: unknown): void;
  };

  workspace: {
    register(dirPath: string): ReturnType<HarnessManager["registerWorkspace"]>;
    deregister(): void;
    getCurrent(): ReturnType<HarnessManager["currentWorkspace"]>;
    suggestPaths(query: string, signal?: AbortSignal): ReturnType<typeof suggestWorkspacePaths>;
    listDir(args?: { path?: string }): ReturnType<HarnessManager["executeTool"]>;
    readFile(args: { path: string }): ReturnType<HarnessManager["executeTool"]>;
    search(args: { query: string; path?: string }): ReturnType<HarnessManager["executeTool"]>;
    writeFile(args: { path: string; content: string }): ReturnType<HarnessManager["executeTool"]>;
    runCommand(args: { command: string }): ReturnType<HarnessManager["executeTool"]>;
  };

  kb: {
    ingestDoc(
      doc: Parameters<RAGService["ingestDocument"]>[0],
      filePath: string,
    ): ReturnType<RAGService["ingestDocument"]>;
    listDocs(): ReturnType<RAGService["listDocuments"]>;
    deleteDoc(docId: string): ReturnType<RAGService["deleteDocument"]>;
    query(text: string, topK?: number): ReturnType<RAGService["query"]>;
    reindex(docId?: string): ReturnType<RAGService["reindex"]>;
    getStats(): ReturnType<RAGService["getStats"]>;
  };

  models: {
    getStatus(): OnboardingStatus;
    saveConfig(input: unknown): { ok: boolean };
    testEndpoint(input: unknown): Promise<ModelEndpointTestResult>;
    reset(): { ok: boolean };
    getGateway(): ModelGateway;
  };

  close(): void;
}

const TERMINAL_STATES = new Set(["completed", "partial", "failed", "cancelled"]);

export function createWorkbenchCore(config?: CoreConfig): WorkbenchCore {
  if (config) {
    setDataDir(config.dataDir);
    configureModels({ modelsPath: config.modelsPath });
    configurePersistence({ dataDir: config.dataDir, schemaPath: config.schemaPath });
    if (config.renderHtmlToPdf) {
      setHtmlRendererHooks({ renderHtmlToPdf: config.renderHtmlToPdf });
    }
  }

  initDb();
  reconcileInterruptedExecutions();
  recoverInterruptedModeRuns();

  const runListeners = new Set<(event: RunEvent) => void>();
  const workspaceListeners = new Set<(event: WorkspaceEvent) => void>();
  const chatListeners = new Set<(event: ChatTitleEvent) => void>();

  const emitRun = (event: RunEvent) => {
    for (const listener of runListeners) {
      try { listener(event); } catch (err) { console.warn("[core] run listener error:", err); }
    }
  };
  const emitWorkspace = (event: WorkspaceEvent) => {
    for (const listener of workspaceListeners) {
      try { listener(event); } catch (err) { console.warn("[core] workspace listener error:", err); }
    }
  };
  const emitChat = (event: ChatTitleEvent) => {
    for (const listener of chatListeners) {
      try { listener(event); } catch (err) { console.warn("[core] chat listener error:", err); }
    }
  };

  const manager = new RunManager(config?.gateway, emitRun, emitChat, {
    agentV3Preview: config?.agentV3Preview ?? true,
  });

  const harness = new HarnessManager(
    (event) => {
      manager.workspaceChanged();
      emitWorkspace(event);
    },
    emitRun,
  );
  manager.setHarness(harness);

  if (config?.restoreWorkspace !== false) {
    try {
      harness.restoreWorkspace();
    } catch (err) {
      console.warn("Failed to restore previous workspace on startup:", err);
    }
  }

  const dataDir = config?.dataDir ?? "./data";
  const ragService = new RAGService(dataDir, config?.embeddingConfig);
  const grounding = new RAGGroundingProvider(ragService);
  manager.setGrounding(grounding);
  manager.setRAGService(ragService);
  void ragService.init().catch((err) => {
    console.warn("Failed to initialize RAG subsystem on startup:", err);
  });

  try {
    const restored = restoreSavedModelConfig(manager, ragService);
    if (restored) {
      console.log("[core] restored user-configured model endpoints from persistence");
    }
  } catch (err) {
    console.warn("Failed to restore saved model config on startup:", err);
  }

  const subscribe = <T>(set: Set<(event: T) => void>, listener: (event: T) => void): (() => void) => {
    set.add(listener);
    return () => { set.delete(listener); };
  };

  return {
    dataDir,
    manager,
    harness,
    ragService,

    onRunEvent: (listener) => subscribe(runListeners, listener),
    onWorkspaceEvent: (listener) => subscribe(workspaceListeners, listener),
    onChatTitleEvent: (listener) => subscribe(chatListeners, listener),

    runs: {
      start: (input) => manager.start(input),
      resume: (runId, largerGenerationAllowance) => manager.resume(runId, largerGenerationAllowance),
      confirm: (input) => manager.confirm(input),
      cancel: (runId) => manager.cancel(runId),
      getSnapshot: (input) => manager.getRunSnapshot(input),
      getArtifact: (runId, artifactId) => manager.artifact(runId, artifactId),
      getVerificationReport: (runId) => manager.getVerificationReport(runId),
      history: (limit) => manager.history(limit),
      registerAttachment: (input) => manager.registerAttachment(input),
      selectSourcePages: (input) => selectSourcePages(input),
      getCapabilities: () => getExecutionCapabilities(),
      health: () => manager.health(),
      waitForTerminal(runId: string, timeoutMs = 600_000): Promise<RunEvent> {
        const snap = manager.getRunSnapshot({ runId });
        if (snap && TERMINAL_STATES.has(snap.state)) {
          return Promise.resolve({
            type: "run_state",
            runId,
            state: snap.state as any,
          });
        }
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            unsub();
            reject(new Error(`Timed out waiting for run ${runId} after ${timeoutMs}ms`));
          }, timeoutMs);
          const unsub = subscribe(runListeners, (event) => {
            if (event.runId !== runId) return;
            if (event.type === "run_state" && TERMINAL_STATES.has(event.state)) {
              clearTimeout(timer);
              unsub();
              resolve(event);
            }
          });
        });
      },
    },

    chats: {
      create: (title) => ({ chatId: createChat(title) }),
      list: (limit = 50) => ({ chats: listChats(limit) }),
      archive: (chatId) => archiveChat(chatId),
      rename: (chatId, title) => renameChat(chatId, title),
      getMessages: (chatId) => ({ messages: listMessages(chatId) }),
      sendMessage(input) {
        const { id, seq } = addMessage({
          chat_id: input.chatId,
          role: input.role,
          content: input.content || " ",
          attachment_ids: input.attachmentIds,
        });
        const first =
          input.role === "user" &&
          !getDb().prepare("SELECT id FROM messages WHERE chat_id=? AND role='user' AND id<>? LIMIT 1").get(input.chatId, id);
        const names = (input.attachmentIds ?? []).flatMap((attachmentId) => {
          const row = getDb()
            .prepare("SELECT filename FROM attachments WHERE attachment_id=? AND chat_id=?")
            .get(attachmentId, input.chatId) as { filename: string } | undefined;
          return row ? [row.filename] : [];
        });
        const chatTitle = first ? initializeChatTitle(input.chatId, input.content, names) : undefined;
        return { messageId: id, seq, ...(chatTitle ? { chatTitle } : {}) };
      },
      editMessage: (messageId, content) => editMessage(messageId, content),
      createAttempt: (messageId, content) => createMessageAttempt(messageId, content),
    },

    settings: {
      get: <T = unknown>(key: string) => (getSetting<T>(key) ?? null) as T | null,
      set: (key, value) => setSetting(key, value),
    },

    workspace: {
      register: (dirPath) => harness.registerWorkspace(dirPath),
      deregister: () => harness.deregisterWorkspace(),
      getCurrent: () => harness.currentWorkspace(),
      suggestPaths: (query, signal) => suggestWorkspacePaths(harness.requireActiveWorkspace().root, query, signal),
      listDir: (args = {}) => harness.executeTool({ tool: "list_dir", args }),
      readFile: (args) => harness.executeTool({ tool: "read_file", args }),
      search: (args) => harness.executeTool({ tool: "search", args }),
      writeFile: (args) => harness.executeTool({ tool: "write_file", args }),
      runCommand: (args) => harness.executeTool({ tool: "run_command", args }),
    },

    kb: {
      ingestDoc: (doc, filePath) => ragService.ingestDocument(doc, filePath),
      listDocs: () => ragService.listDocuments(),
      deleteDoc: (docId) => ragService.deleteDocument(docId),
      query: (text, topK) => ragService.query(text, topK),
      reindex: (docId) => ragService.reindex(docId),
      getStats: () => ragService.getStats(),
    },

    models: {
      getStatus: () => getOnboardingStatus(),
      saveConfig: (input) => saveModelConfig(input, manager, ragService, dataDir),
      testEndpoint: (input) => testModelEndpoint(input),
      reset: () => resetOnboarding(),
      getGateway: () => manager.getGateway(),
    },

    close() {
      for (const run of manager.history()) {
        try { manager.cancel(run.runId); } catch {}
      }
      try { RAGDatabase.close(); } catch {}
      try { closeDb(); } catch {}
    },
  };
}
