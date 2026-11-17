import fs from "node:fs";
import path from "node:path";
import type { ExecutionMode } from "../../../core/src/shared/contracts.js";
import type { ExecutionClient } from "../client.js";
import type { ConfirmationPolicy } from "../confirm.js";
import { runExecCommand, type ExecResultSummary } from "./exec.js";

export interface BatchCommandOptions {
  inputDir: string;
  glob: string;
  promptTemplate: string;
  mode: ExecutionMode;
  modelId?: string;
  workspace?: string;
  outputDir?: string;
  concurrency: number;
  continueOnError: boolean;
  json: boolean;
  timeoutMs: number;
  confirmationPolicy: ConfirmationPolicy;
}

export interface BatchResultSummary {
  ok: boolean;
  total: number;
  succeeded: number;
  failed: number;
  results: Array<{ file: string; ok: boolean; status: string; runId?: string; error?: string; artifacts?: ExecResultSummary["artifacts"] }>;
  durationMs: number;
}

export function globToRegExp(glob: string): RegExp {
  // Supports *.ext, *.{a,b}, prefix*, and *
  let escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, (ch) => (ch === "{" || ch === "}" ? ch : `\\${ch}`))
    .replace(/\{([^}]+)\}/g, (_, inner) => `(${inner.split(",").map((s: string) => s.trim()).join("|")})`)
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

export function listMatchingFiles(inputDir: string, glob: string): string[] {
  const absDir = path.resolve(inputDir);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Input directory not found: ${absDir}`);
  }
  const regex = globToRegExp(glob || "*");
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith(".") && regex.test(e.name))
    .map((e) => path.join(absDir, e.name))
    .sort();
}

export function renderPromptTemplate(template: string, filePath: string): string {
  const filename = path.basename(filePath);
  const basename = path.basename(filePath, path.extname(filePath));
  return template
    .replace(/\{\{file\}\}/g, filePath)
    .replace(/\{\{filename\}\}/g, filename)
    .replace(/\{\{basename\}\}/g, basename);
}

export async function runBatchCommand(client: ExecutionClient, opts: BatchCommandOptions): Promise<BatchResultSummary> {
  const started = Date.now();
  const files = listMatchingFiles(opts.inputDir, opts.glob);
  const results: BatchResultSummary["results"] = [];
  let succeeded = 0;
  let failed = 0;
  let cursor = 0;
  let aborted = false;

  const workers = Array.from({ length: Math.max(1, opts.concurrency) }, async () => {
    while (!aborted) {
      const idx = cursor++;
      if (idx >= files.length) break;
      const file = files[idx];
      const basename = path.basename(file, path.extname(file));
      const perFileOut = opts.outputDir ? path.join(path.resolve(opts.outputDir), basename) : undefined;
      try {
        const res = await runExecCommand(client, {
          task: renderPromptTemplate(opts.promptTemplate, file),
          mode: opts.mode,
          modelId: opts.modelId,
          workspace: opts.workspace,
          files: [file],
          json: true, // suppress raw stdout streaming in batch mode
          outputDir: perFileOut,
          timeoutMs: opts.timeoutMs,
          confirmationPolicy: opts.confirmationPolicy,
        });
        if (res.ok) succeeded++;
        else failed++;
        results.push({
          file,
          ok: res.ok,
          status: res.status,
          runId: res.runId,
          ...(res.error ? { error: res.error } : {}),
          artifacts: res.artifacts,
        });
        if (!res.ok && !opts.continueOnError) aborted = true;
      } catch (err: any) {
        failed++;
        results.push({
          file,
          ok: false,
          status: "failed",
          error: err?.message ?? String(err),
        });
        if (!opts.continueOnError) aborted = true;
      }
    }
  });

  await Promise.all(workers);

  return {
    ok: failed === 0,
    total: files.length,
    succeeded,
    failed,
    results,
    durationMs: Date.now() - started,
  };
}
