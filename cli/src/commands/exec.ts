import fs from "node:fs";
import path from "node:path";
import type { ExecutionMode, RunEvent } from "../../../core/src/shared/contracts.js";
import type { ExecutionClient } from "../client.js";
import { decideConfirmation, type ConfirmationPolicy } from "../confirm.js";

export interface ExecCommandOptions {
  task: string;
  mode: ExecutionMode;
  modelId?: string;
  workspace?: string;
  files: string[];
  json: boolean;
  ndjson?: boolean;
  outputDir?: string;
  timeoutMs: number;
  confirmationPolicy: ConfirmationPolicy;
}

export interface ExecResultSummary {
  ok: boolean;
  status: string;
  runId: string;
  chatId: string;
  modelId: string;
  mode: ExecutionMode;
  finalText: string;
  artifacts: Array<{ artifactId: string; filename: string; kind: string; copiedTo?: string }>;
  verification?: unknown;
  error?: string;
  durationMs: number;
}

const TERMINAL_STATES = new Set(["completed", "partial", "failed", "cancelled"]);

export function pickDefaultModelId(models: Awaited<ReturnType<ExecutionClient["listModels"]>>, explicit?: string): string {
  if (explicit) {
    const found = models.find((m) => m.id === explicit || m.model === explicit);
    if (!found) {
      throw new Error(`Model "${explicit}" not found in registry. Available: ${models.map((m) => m.id).join(", ") || "none"}`);
    }
    return found.id;
  }
  const textModels = models.filter((m) => m.capabilities.includes("text"));
  const preferred =
    textModels.find((m) => m.id.includes("draft")) ??
    textModels.find((m) => !m.fallbackOnly) ??
    textModels[0] ??
    models[0];
  if (!preferred) {
    throw new Error("No enabled models found. Configure a model in models.json or pass --models <path>.");
  }
  return preferred.id;
}

export async function runExecCommand(client: ExecutionClient, opts: ExecCommandOptions): Promise<ExecResultSummary> {
  const started = Date.now();
  const models = await client.listModels();
  const modelId = pickDefaultModelId(models, opts.modelId);

  if (opts.workspace) {
    await client.registerWorkspace(path.resolve(opts.workspace));
  }

  const { chatId } = await client.createChat(`CLI: ${opts.task.slice(0, 60)}`);

  const attachmentIds: string[] = [];
  const attachmentTokens: string[] = [];
  for (const file of opts.files) {
    const abs = path.resolve(file);
    if (!fs.existsSync(abs)) {
      throw new Error(`Input file not found: ${abs}`);
    }
    const att = await client.registerAttachment({ chatId, sourcePath: abs });
    attachmentIds.push(att.attachmentId);
    attachmentTokens.push(att.attachmentId);
  }

  const msg = await client.sendMessage({
    chatId,
    role: "user",
    content: opts.task,
    ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
  });

  const { runId } = await client.startRun({
    chatId,
    selectedModel: modelId,
    mode: opts.mode,
    userMessageId: msg.messageId,
    userText: opts.task,
    ...(attachmentTokens.length > 0 ? { attachmentTokens } : {}),
  });

  let finalText = "";
  const seenArtifacts = new Map<string, { artifactId: string; filename: string; kind: string }>();
  let terminalState = "unknown";
  let runError: string | undefined;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(async () => {
      unsub();
      try { await client.cancelRun(runId); } catch {}
      reject(new Error(`Run ${runId} timed out after ${opts.timeoutMs}ms`));
    }, opts.timeoutMs);

    const finish = (state: string) => {
      clearTimeout(timer);
      unsub();
      terminalState = state;
      resolve();
    };

    const unsub = client.subscribeRunEvents(runId, (ev: RunEvent) => {
      if (opts.ndjson) {
        process.stdout.write(`${JSON.stringify(ev)}\n`);
      }

      if (ev.type === "assistant_message_chunk") {
        finalText += ev.delta;
        if (!opts.json && !opts.ndjson) {
          process.stdout.write(ev.delta);
        }
      } else if (ev.type === "assistant_message_reset") {
        finalText = "";
      } else if (ev.type === "assistant_message") {
        if (ev.text) finalText = ev.text;
      } else if (ev.type === "artifact_ready") {
        seenArtifacts.set(ev.artifact.artifactId, {
          artifactId: ev.artifact.artifactId,
          filename: ev.artifact.filename,
          kind: ev.artifact.kind,
        });
      } else if (ev.type === "confirmation_required") {
        void (async () => {
          const decision = await decideConfirmation(opts.confirmationPolicy, {
            action: ev.action.kind,
            summary: ev.action.preview ? `${ev.action.prompt}\n${ev.action.preview}` : ev.action.prompt,
          });
          await client.confirmRun(runId, ev.action.actionId, decision.approved);
        })().catch((err) => {
          if (!opts.json) process.stderr.write(`[confirm error] ${String(err)}\n`);
        });
      } else if (ev.type === "error") {
        runError = ev.message;
      } else if (ev.type === "run_state") {
        if (!opts.json && !opts.ndjson && ev.state !== "completed") {
          process.stderr.write(`\n[state] ${ev.state}\n`);
        }
        if (TERMINAL_STATES.has(ev.state)) {
          finish(ev.state);
        }
      }
    });

    // Check in case the run already hit terminal state synchronously before subscribe attached
    void client.getSnapshot(runId).then((snap) => {
      if (snap && TERMINAL_STATES.has(snap.state)) {
        finish(snap.state);
      }
    }).catch(() => {});
  });

  if (!opts.json && !opts.ndjson && finalText && !finalText.endsWith("\n")) {
    process.stdout.write("\n");
  }

  const verification = await client.getVerificationReport(runId);

  const artifactsOut: ExecResultSummary["artifacts"] = [];
  if (opts.outputDir) {
    fs.mkdirSync(opts.outputDir, { recursive: true });
  }
  for (const art of seenArtifacts.values()) {
    let copiedTo: string | undefined;
    if (opts.outputDir) {
      const data = await client.getArtifact(runId, art.artifactId);
      if (data?.content !== undefined) {
        const buf = Buffer.from(data.content, data.isBinary ? "base64" : "utf8");
        const dest = path.join(path.resolve(opts.outputDir), art.filename);
        fs.writeFileSync(dest, buf);
        copiedTo = dest;
      }
    }
    artifactsOut.push({ ...art, ...(copiedTo ? { copiedTo } : {}) });
  }

  return {
    ok: terminalState === "completed",
    status: terminalState,
    runId,
    chatId,
    modelId,
    mode: opts.mode,
    finalText,
    artifacts: artifactsOut,
    ...(verification ? { verification } : {}),
    ...(runError ? { error: runError } : {}),
    durationMs: Date.now() - started,
  };
}
