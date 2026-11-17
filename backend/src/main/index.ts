// Backend main entry — launch wiring (backend/src/main/index.ts).
// Called once by the Electron main process after `app.whenReady()`:
//
//   import { initBackend } from "../../backend/src/main/index.js";
//   app.whenReady().then(() => {
//     initBackend(ipcMain, emit, { dataDir, modelsPath, schemaPath });
//   });
//
// This module never imports `electron` itself: `ipcMain` is passed in and only the
// structural `IpcRegistrar` surface is used, so this file is unit-testable and
// bundler-friendly.

// Polyfill Promise.try for Node.js < 22 environments (Electron 30 is Node 20.16)
if (typeof (Promise as any).try !== "function") {
  (Promise as any).try = function <T>(fn: (...args: any[]) => T, ...args: any[]): Promise<T> {
    return new Promise((resolve) => resolve(fn(...args)));
  };
}

import { setDataDir } from "../../../core/src/run/filesystem.js";
import { configurePersistence, initDb, getDb } from "../../../core/src/persistence/db.js";
import { configureModels } from "../../../core/src/gateway/registry.js";
import {
  registerChatHandlers,
  registerRunHandlers,
  registerWorkspaceHandlers,
  registerOnboardingHandlers,
  restoreSavedModelConfig,
} from "./ipc/handlers.js";
import type { IpcRegistrar } from "./ipc/handlers.js";
import { RunManager } from "../../../core/src/run/manager.js";
import { recoverInterruptedModeRuns } from "../../../core/src/run/recovery.js";
import { reconcileInterruptedExecutions } from "../../../core/src/run/execution-ledger.js";
import type { ModelGateway } from "../../../core/src/gateway/model-gateway.js";
import type { RunEvent, ChatTitleEvent } from "../../../core/src/shared/contracts.js";
import { HarnessManager, type WorkspaceEvent } from "../../../core/src/harness/harness-manager.js";
import { registerKnowledgeBaseHandlers } from "./ipc/handlers.js";
import { RAGService } from "../../../core/src/rag/rag-service.js";
import { RAGGroundingProvider } from "../../../core/src/grounding/rag-grounding-provider.js";

export { CHAT_CHANNELS, IPC_CHAT, type ChatChannel } from "./ipc/channels.js";
export {
  registerChatHandlers,
  registerRunHandlers,
  registerWorkspaceHandlers,
} from "./ipc/handlers.js";
export type { IpcRegistrar, MinimalIpcMain } from "./ipc/handlers.js";
export {
  IPC_WORKSPACE,
  WORKSPACE_CHANNELS,
  type WorkspaceChannel,
  IPC_KB,
  KB_CHANNELS,
  type KBChannel,
  IPC_ONBOARDING,
  ONBOARDING_CHANNELS,
  type OnboardingChannel,
} from "./ipc/channels.js";
export { HarnessManager, type WorkspaceEvent } from "../../../core/src/harness/harness-manager.js";
import { setHtmlRendererHooks, type HtmlPdfOptions } from "../../../core/src/run/html-renderer.js";
export { registerKnowledgeBaseHandlers } from "./ipc/handlers.js";
export { setHtmlRendererHooks, type HtmlPdfOptions } from "../../../core/src/run/html-renderer.js";
export { registerOnboardingHandlers, restoreSavedModelConfig } from "./ipc/handlers.js";
export { RAGService } from "../../../core/src/rag/rag-service.js";
export { RAGGroundingProvider } from "../../../core/src/grounding/rag-grounding-provider.js";

export interface BackendConfig {
  agentV3Preview?: boolean;
  dataDir: string;
  modelsPath: string;
  schemaPath: string;
  embeddingConfig?: {
    baseUrl: string;
    model: string;
    apiKey?: string;
  };
  renderHtmlToPdf?: (html: string, options?: HtmlPdfOptions) => Promise<Buffer>;
}

export type BackendInstance = RunManager & {
  harness: HarnessManager;
  ragService: RAGService;
};

/** Open SQLite (idempotent migrate + seed) and register chat, run, and workspace IPC handlers. */
export function initBackend(
  ipcMain: IpcRegistrar,
  emit?: (event: RunEvent) => void,
  config?: BackendConfig,
  emitWorkspace?: (event: WorkspaceEvent) => void,
  gateway?: ModelGateway,
  emitChat?: (event: ChatTitleEvent) => void,
): BackendInstance {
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
  registerChatHandlers(ipcMain, emitChat);
  const manager = new RunManager(gateway, emit, emitChat, {
    agentV3Preview: config?.agentV3Preview ?? true,
  });
  registerRunHandlers(ipcMain, manager);
  const harness = new HarnessManager(event=>{manager.workspaceChanged();emitWorkspace?.(event);}, emit);
  registerWorkspaceHandlers(ipcMain, harness);
  manager.setHarness(harness);
  try {
    harness.restoreWorkspace();
  } catch (err) {
    console.warn("Failed to restore previous workspace on startup:", err);
  }

  const dataDir = config?.dataDir ?? "./data";
  const ragService = new RAGService(dataDir, config?.embeddingConfig);
  registerKnowledgeBaseHandlers(ipcMain, ragService);
  const grounding = new RAGGroundingProvider(ragService);
  manager.setGrounding(grounding);
  manager.setRAGService(ragService);
  void ragService.init().catch((err) => {
    console.warn("Failed to initialize RAG subsystem on startup:", err);
  });

  registerOnboardingHandlers(ipcMain, manager, ragService, dataDir);
  try {
    const restored = restoreSavedModelConfig(manager, ragService);
    if (restored) {
      console.log("[backend] restored user-configured model endpoints from persistence");
    }
  } catch (err) {
    console.warn("Failed to restore saved model config on startup:", err);
  }

  (manager as any).harness = harness;
  return manager as BackendInstance;
}
