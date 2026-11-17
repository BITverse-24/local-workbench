import os from "node:os";
import path from "node:path";

export type CoreRuntimeMode = "development" | "preview" | "production";

export interface CoreStoragePaths {
  mode: CoreRuntimeMode;
  userDataPath: string;
  dataDir: string;
  modelsPath: string;
  schemaPath: string;
}

/**
 * Resolve default platform appData directory without importing Electron.
 * Matches Electron's `app.getPath("appData")` on macOS, Windows, and Linux.
 */
export function resolveDefaultAppDataPath(env: NodeJS.ProcessEnv = process.env): string {
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support");
  }
  if (process.platform === "win32") {
    return env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  }
  return env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

export function resolveCoreStoragePaths(options: {
  mode: CoreRuntimeMode;
  appDataPath?: string;
  repoRoot: string;
  resourcesPath?: string;
  env?: NodeJS.ProcessEnv;
}): CoreStoragePaths {
  const env = options.env ?? process.env;
  const appDataPath = options.appDataPath ?? resolveDefaultAppDataPath(env);
  const { mode, repoRoot, resourcesPath = "" } = options;

  const userDataPath = path.join(appDataPath, "local-workbench", mode);
  const dataDir =
    mode === "development"
      ? path.join(repoRoot, "data")
      : path.join(userDataPath, "data");
  const modelsPath =
    mode === "development"
      ? env.WORKBENCH_MODELS_PATH ?? path.join(repoRoot, "config", "models.json")
      : path.join(dataDir, "models.json");
  const schemaPath =
    mode === "production"
      ? path.join(resourcesPath, "backend", "schema.sql")
      : path.join(repoRoot, "core", "src", "persistence", "schema.sql");

  return { mode, userDataPath, dataDir, modelsPath, schemaPath };
}
