// Backend main entry — Electron IPC adapter over WorkbenchCore (backend/src/main/index.ts).
// Called once by the Electron main process after `app.whenReady()`.
//
// This module never imports `electron` itself: `ipcMain` is passed in and only the
// structural `IpcRegistrar` surface is used, so this file is unit-testable and
// bundler-friendly.

import {
  createWorkbenchCore,
  type CoreConfig,
  type WorkbenchCore,
} from "../../../core/src/core.js";
import {
  registerChatHandlers,
  registerRunHandlers,
  registerWorkspaceHandlers,
  registerOnboardingHandlers,
  restoreSavedModelConfig,
  registerKnowledgeBaseHandlers,
} from "./ipc/handlers.js";
import type { IpcRegistrar } from "./ipc/handlers.js";
import type { RunManager } from "../../../core/src/run/manager.js";
import type { ModelGateway } from "../../../core/src/gateway/model-gateway.js";
import type { RunEvent, ChatTitleEvent } from "../../../core/src/shared/contracts.js";
import type { HarnessManager, WorkspaceEvent } from "../../../core/src/harness/harness-manager.js";
import type { RAGService } from "../../../core/src/rag/rag-service.js";
import type { HtmlPdfOptions } from "../../../core/src/run/html-renderer.js";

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
  core: WorkbenchCore;
  harness: HarnessManager;
  ragService: RAGService;
};

/** Boot WorkbenchCore and bind all Chat, Run, Workspace, KB, and Onboarding IPC handlers. */
export function initBackend(
  ipcMain: IpcRegistrar,
  emit?: (event: RunEvent) => void,
  config?: BackendConfig,
  emitWorkspace?: (event: WorkspaceEvent) => void,
  gateway?: ModelGateway,
  emitChat?: (event: ChatTitleEvent) => void,
): BackendInstance {
  const coreConfig: CoreConfig | undefined = config
    ? {
        ...config,
        gateway,
      }
    : gateway
      ? {
          dataDir: "./data",
          modelsPath: "./config/models.json",
          schemaPath: "./core/src/persistence/schema.sql",
          gateway,
        }
      : undefined;

  const core = createWorkbenchCore(coreConfig);
  if (emit) core.onRunEvent(emit);
  if (emitWorkspace) core.onWorkspaceEvent(emitWorkspace);
  if (emitChat) core.onChatTitleEvent(emitChat);

  registerChatHandlers(ipcMain, emitChat);
  registerRunHandlers(ipcMain, core.manager);
  registerWorkspaceHandlers(ipcMain, core.harness);
  registerKnowledgeBaseHandlers(ipcMain, core.ragService);
  registerOnboardingHandlers(ipcMain, core.manager, core.ragService, core.dataDir);

  return Object.assign(core.manager, {
    core,
    harness: core.harness,
    ragService: core.ragService,
  });
}
