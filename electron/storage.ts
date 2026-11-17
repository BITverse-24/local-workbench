import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveCoreStoragePaths, type CoreRuntimeMode } from "../core/src/storage.js";

export type RuntimeMode = CoreRuntimeMode;

export function resolveRuntimeMode(isPackaged: boolean, env: NodeJS.ProcessEnv): RuntimeMode {
  if (isPackaged) return "production";
  return env.NODE_ENV === "production" || env.WORKBENCH_PROD ? "preview" : "development";
}

export function resolveStoragePaths(options: {
  mode: RuntimeMode;
  appDataPath: string;
  repoRoot: string;
  resourcesPath: string;
  env: NodeJS.ProcessEnv;
}) {
  const { userDataPath, dataDir, modelsPath, schemaPath } = resolveCoreStoragePaths(options);
  return { userDataPath, dataDir, modelsPath, schemaPath };
}

export function initializeModelRegistry(mode: RuntimeMode, modelsPath: string): void {
  if (mode === "development") return;
  mkdirSync(path.dirname(modelsPath), { recursive: true });
  try {
    // A release ships no model profiles. Preserve configuration saved by this
    // environment on subsequent starts, including concurrent starts.
    writeFileSync(modelsPath, JSON.stringify({ models: [] }, null, 2), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
