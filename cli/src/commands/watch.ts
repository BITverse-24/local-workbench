import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ExecutionMode } from "../../../core/src/shared/contracts.js";
import type { ExecutionClient } from "../client.js";
import type { ConfirmationPolicy } from "../confirm.js";
import { listMatchingFiles, renderPromptTemplate } from "./batch.js";
import { runExecCommand } from "./exec.js";

export interface WatchCommandOptions {
  dir: string;
  glob: string;
  promptTemplate: string;
  mode: ExecutionMode;
  modelId?: string;
  workspace?: string;
  outputDir?: string;
  stateFile?: string;
  intervalMs: number;
  once: boolean;
  json: boolean;
  timeoutMs: number;
  confirmationPolicy: ConfirmationPolicy;
}

interface WatchStateRecord {
  sha256: string;
  size: number;
  mtimeMs: number;
  processedAt: string;
  status: string;
  runId?: string;
}

function fileSha256(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function loadState(stateFile: string): Record<string, WatchStateRecord> {
  if (!fs.existsSync(stateFile)) return {};
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8")) as Record<string, WatchStateRecord>;
  } catch {
    return {};
  }
}

function saveState(stateFile: string, state: Record<string, WatchStateRecord>): void {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

export async function runWatchPass(client: ExecutionClient, opts: WatchCommandOptions): Promise<{
  processed: number;
  skipped: number;
  failed: number;
  results: Array<{ file: string; ok: boolean; status: string; runId?: string }>;
}> {
  const watchDir = path.resolve(opts.dir);
  const stateFile = path.resolve(opts.stateFile ?? path.join(watchDir, ".workbench-watch-state.json"));
  const state = loadState(stateFile);
  const files = listMatchingFiles(watchDir, opts.glob);

  let processed = 0;
  let skipped = 0;
  let failed = 0;
  const results: Array<{ file: string; ok: boolean; status: string; runId?: string }> = [];

  for (const file of files) {
    if (path.resolve(file) === stateFile) continue;
    const stat = fs.statSync(file);
    const sha256 = fileSha256(file);
    const key = path.relative(watchDir, file);
    const prev = state[key];

    if (prev && prev.sha256 === sha256 && prev.status === "completed") {
      skipped++;
      continue;
    }

    const basename = path.basename(file, path.extname(file));
    const perFileOut = opts.outputDir ? path.join(path.resolve(opts.outputDir), basename) : undefined;

    try {
      const res = await runExecCommand(client, {
        task: renderPromptTemplate(opts.promptTemplate, file),
        mode: opts.mode,
        modelId: opts.modelId,
        workspace: opts.workspace,
        files: [file],
        json: true,
        outputDir: perFileOut,
        timeoutMs: opts.timeoutMs,
        confirmationPolicy: opts.confirmationPolicy,
      });

      processed++;
      if (!res.ok) failed++;

      state[key] = {
        sha256,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        processedAt: new Date().toISOString(),
        status: res.status,
        runId: res.runId,
      };
      saveState(stateFile, state);
      results.push({ file, ok: res.ok, status: res.status, runId: res.runId });
    } catch (err: any) {
      processed++;
      failed++;
      state[key] = {
        sha256,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        processedAt: new Date().toISOString(),
        status: "failed",
      };
      saveState(stateFile, state);
      results.push({ file, ok: false, status: "failed" });
      if (!opts.json) {
        process.stderr.write(`[watch] error processing ${file}: ${err?.message ?? String(err)}\n`);
      }
    }
  }

  return { processed, skipped, failed, results };
}

export async function runWatchCommand(client: ExecutionClient, opts: WatchCommandOptions): Promise<{
  processed: number;
  skipped: number;
  failed: number;
  results: Array<{ file: string; ok: boolean; status: string; runId?: string }>;
}> {
  if (opts.once) {
    return runWatchPass(client, opts);
  }

  let running = true;
  const stop = () => { running = false; };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  try {
    while (running) {
      const summary = await runWatchPass(client, opts);
      if (summary.processed > 0 || opts.json) {
        process.stdout.write(`${JSON.stringify(summary)}\n`);
      }
      if (!running) break;
      await new Promise((r) => setTimeout(r, opts.intervalMs));
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }

  return { processed: 0, skipped: 0, failed: 0, results: [] };
}
