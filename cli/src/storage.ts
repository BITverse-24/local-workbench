import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCoreStoragePaths, type CoreRuntimeMode } from "../../core/src/storage.js";

export interface CliStorageOptions {
  dataDir?: string;
  modelsPath?: string;
  schemaPath?: string;
  repoRoot?: string;
  mode?: CoreRuntimeMode;
}

export function findRepoRoot(startDir: string = process.cwd()): string {
  // Walk up from startDir or module location to find package.json + core/src/persistence/schema.sql
  const moduleDir =
    typeof __dirname !== "undefined"
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    startDir,
    path.resolve(moduleDir, "../.."),
  ];
  for (const base of candidates) {
    let dir = path.resolve(base);
    while (true) {
      if (
        existsSync(path.join(dir, "package.json")) &&
        existsSync(path.join(dir, "core", "src", "persistence", "schema.sql"))
      ) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return path.resolve(startDir);
}

/**
 * Resolve CLI storage paths. Reuses the desktop app's configured dataDir & models.json
 * by default (preferring production appData if populated and no local repo data/ exists,
 * or repo development data/ when running inside the repo), while honoring explicit overrides.
 */
export function resolveCliStorage(options: CliStorageOptions = {}) {
  const repoRoot = options.repoRoot ?? findRepoRoot();
  const mode: CoreRuntimeMode =
    options.mode ??
    (process.env.WORKBENCH_PROD ? "preview" : "development");

  const resolved = resolveCoreStoragePaths({
    mode,
    repoRoot,
    env: process.env,
  });

  // If running outside dev repo or if production DB exists and repo data/ doesn't, use production dataDir
  let defaultDataDir = resolved.dataDir;
  let defaultModelsPath = resolved.modelsPath;
  if (!options.dataDir && !existsSync(path.join(repoRoot, "data", "workbench.db"))) {
    const prod = resolveCoreStoragePaths({ mode: "production", repoRoot, env: process.env });
    if (existsSync(path.join(prod.dataDir, "workbench.db"))) {
      defaultDataDir = prod.dataDir;
      if (!options.modelsPath && existsSync(prod.modelsPath)) {
        defaultModelsPath = prod.modelsPath;
      }
    }
  }

  return {
    repoRoot,
    dataDir: path.resolve(options.dataDir ?? process.env.WORKBENCH_DATA_DIR ?? defaultDataDir),
    modelsPath: path.resolve(options.modelsPath ?? process.env.WORKBENCH_MODELS_PATH ?? defaultModelsPath),
    schemaPath: path.resolve(options.schemaPath ?? resolved.schemaPath),
  };
}
