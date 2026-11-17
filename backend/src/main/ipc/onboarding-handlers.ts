import { IPC_ONBOARDING } from "./channels.js";
import type { IpcRegistrar } from "./handlers.js";
import type { RunManager } from "../../../../core/src/run/manager.js";
import type { RAGService } from "../../../../core/src/rag/rag-service.js";
import {
  getOnboardingStatus,
  resetOnboarding,
  restoreSavedModelConfig,
  saveModelConfig,
  testModelEndpoint,
} from "../../../../core/src/onboarding-service.js";

export { restoreSavedModelConfig };
export const handleGetOnboardingStatus = getOnboardingStatus;
export const handleResetOnboarding = resetOnboarding;
export const handleTestModelEndpoint = testModelEndpoint;
export const handleSaveModelConfig = saveModelConfig;

export function registerOnboardingHandlers(
  ipcMain: IpcRegistrar,
  runManager: RunManager,
  ragService: RAGService,
  dataDir: string = "./data",
): void {
  ipcMain.handle(IPC_ONBOARDING.GET_STATUS, () => getOnboardingStatus());
  ipcMain.handle(IPC_ONBOARDING.SAVE_CONFIG, (_event, input) => saveModelConfig(input, runManager, ragService, dataDir));
  ipcMain.handle(IPC_ONBOARDING.TEST_ENDPOINT, (_event, input) => testModelEndpoint(input));
  ipcMain.handle(IPC_ONBOARDING.RESET, () => resetOnboarding());
}
