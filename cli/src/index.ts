#!/usr/bin/env node
import { parseArgs } from "node:util";
import type { ExecutionMode } from "../../core/src/shared/contracts.js";
import { HttpCoreClient, LocalCoreClient, type ExecutionClient } from "./client.js";
import type { ApproveScope, ConfirmationPolicy } from "./confirm.js";
import { runExecCommand } from "./commands/exec.js";
import { runBatchCommand } from "./commands/batch.js";
import { runWatchCommand } from "./commands/watch.js";
import { runServeCommand } from "./commands/serve.js";

const HELP_TEXT = `Local Workbench CLI

Usage:
  workbench exec "<task>" [options]
  workbench batch --input-dir <dir> --prompt "<template>" [options]
  workbench watch --dir <dir> --prompt "<template>" [options]
  workbench serve [options]

Common Options:
  --mode <chat|work|agent>     Execution mode (default: work)
  --model <id>                 Model ID from models.json (default: preferred draft/primary model)
  --workspace <dir>            Bind workspace directory
  --file <path>                Attach input file (repeatable)
  --output-dir <dir>           Copy generated deliverables to directory
  --json                       Emit structured JSON summary to stdout
  --ndjson                     Stream raw RunEvent NDJSON frames to stdout
  --auto-approve               Auto-approve confirmation gates
  --approve-scope <scope>      none | read | workspace | all (default: none)
  --server <url>               Connect to running \`workbench serve\` loopback HTTP server
  --token <secret>             Bearer token for --server (or WORKBENCH_TOKEN)
  --data-dir <dir>             Override persistence data directory
  --models <path>              Override models.json path
  --timeout-ms <ms>            Run timeout in milliseconds (default: 600000)
  -h, --help                   Show this help

Batch Options:
  --input-dir <dir>            Directory containing input files
  --glob <pattern>             Filename pattern (default: *)
  --prompt <template>          Prompt template (supports {{file}}, {{filename}}, {{basename}})
  --concurrency <n>            Concurrent files (default: 1)
  --continue-on-error          Continue batch even if one file fails

Watch Options:
  --dir <dir>                  Inbox directory to watch
  --glob <pattern>             Filename pattern (default: *)
  --prompt <template>          Prompt template
  --interval-ms <ms>           Poll interval in ms (default: 5000)
  --state-file <path>          Manifest JSON path (default: <dir>/.workbench-watch-state.json)
  --once                       Run one poll pass and exit

Serve Options:
  --port <port>                Loopback port on 127.0.0.1 (default: 7890, 0 for ephemeral)
  --token <secret>             Bearer token (auto-generated if omitted)
`;

function parseMode(raw: string | undefined): ExecutionMode {
  const mode = (raw ?? "work").toLowerCase();
  if (mode === "chat" || mode === "work" || mode === "agent") return mode;
  throw new Error(`Invalid --mode "${raw}". Expected chat, work, or agent.`);
}

function parseApproveScope(raw: string | undefined): ApproveScope {
  const scope = (raw ?? "none").toLowerCase();
  if (scope === "none" || scope === "read" || scope === "workspace" || scope === "all") return scope;
  throw new Error(`Invalid --approve-scope "${raw}". Expected none, read, workspace, or all.`);
}

function makeClient(values: Record<string, any>): ExecutionClient {
  if (values.server) {
    return new HttpCoreClient(String(values.server), values.token ? String(values.token) : undefined);
  }
  return new LocalCoreClient({
    dataDir: values["data-dir"] ? String(values["data-dir"]) : undefined,
    modelsPath: values.models ? String(values.models) : undefined,
  });
}

function makeConfirmationPolicy(values: Record<string, any>): ConfirmationPolicy {
  return {
    autoApprove: Boolean(values["auto-approve"]),
    approveScope: parseApproveScope(values["approve-scope"] ? String(values["approve-scope"]) : undefined),
    json: Boolean(values.json || values.ndjson),
    interactiveTty: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  };
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "-h" || subcommand === "--help" || subcommand === "help") {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      mode: { type: "string" },
      model: { type: "string" },
      workspace: { type: "string" },
      file: { type: "string", multiple: true },
      "output-dir": { type: "string" },
      json: { type: "boolean", default: false },
      ndjson: { type: "boolean", default: false },
      "auto-approve": { type: "boolean", default: false },
      "approve-scope": { type: "string" },
      server: { type: "string" },
      token: { type: "string" },
      "data-dir": { type: "string" },
      models: { type: "string" },
      "timeout-ms": { type: "string" },
      "input-dir": { type: "string" },
      dir: { type: "string" },
      glob: { type: "string" },
      prompt: { type: "string" },
      concurrency: { type: "string" },
      "continue-on-error": { type: "boolean", default: false },
      "interval-ms": { type: "string" },
      "state-file": { type: "string" },
      once: { type: "boolean", default: false },
      port: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  const timeoutMs = values["timeout-ms"] ? Number(values["timeout-ms"]) : 600_000;

  if (subcommand === "serve") {
    await runServeCommand({
      port: values.port !== undefined ? Number(values.port) : 7890,
      token: values.token ? String(values.token) : undefined,
      workspace: values.workspace ? String(values.workspace) : undefined,
      dataDir: values["data-dir"] ? String(values["data-dir"]) : undefined,
      modelsPath: values.models ? String(values.models) : undefined,
    });
    return 0;
  }

  const client = makeClient(values);
  try {
    if (subcommand === "exec") {
      const task = positionals.join(" ").trim();
      if (!task) {
        throw new Error('Missing task prompt. Usage: workbench exec "<task>" [options]');
      }
      const res = await runExecCommand(client, {
        task,
        mode: parseMode(values.mode ? String(values.mode) : undefined),
        modelId: values.model ? String(values.model) : undefined,
        workspace: values.workspace ? String(values.workspace) : undefined,
        files: (values.file ?? []).map(String),
        json: Boolean(values.json),
        ndjson: Boolean(values.ndjson),
        outputDir: values["output-dir"] ? String(values["output-dir"]) : undefined,
        timeoutMs,
        confirmationPolicy: makeConfirmationPolicy(values),
      });
      if (values.json) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
      }
      return res.ok ? 0 : 1;
    }

    if (subcommand === "batch") {
      const inputDir = values["input-dir"] ? String(values["input-dir"]) : "";
      const prompt = values.prompt ? String(values.prompt) : "";
      if (!inputDir || !prompt) {
        throw new Error('Missing required flags. Usage: workbench batch --input-dir <dir> --prompt "<template>"');
      }
      const res = await runBatchCommand(client, {
        inputDir,
        glob: values.glob ? String(values.glob) : "*",
        promptTemplate: prompt,
        mode: parseMode(values.mode ? String(values.mode) : undefined),
        modelId: values.model ? String(values.model) : undefined,
        workspace: values.workspace ? String(values.workspace) : undefined,
        outputDir: values["output-dir"] ? String(values["output-dir"]) : undefined,
        concurrency: values.concurrency ? Number(values.concurrency) : 1,
        continueOnError: Boolean(values["continue-on-error"]),
        json: Boolean(values.json),
        timeoutMs,
        confirmationPolicy: makeConfirmationPolicy(values),
      });
      process.stdout.write(`${JSON.stringify(res, null, values.json ? undefined : 2)}\n`);
      return res.ok ? 0 : 1;
    }

    if (subcommand === "watch") {
      const dir = values.dir ? String(values.dir) : "";
      const prompt = values.prompt ? String(values.prompt) : "";
      if (!dir || !prompt) {
        throw new Error('Missing required flags. Usage: workbench watch --dir <dir> --prompt "<template>"');
      }
      const res = await runWatchCommand(client, {
        dir,
        glob: values.glob ? String(values.glob) : "*",
        promptTemplate: prompt,
        mode: parseMode(values.mode ? String(values.mode) : undefined),
        modelId: values.model ? String(values.model) : undefined,
        workspace: values.workspace ? String(values.workspace) : undefined,
        outputDir: values["output-dir"] ? String(values["output-dir"]) : undefined,
        stateFile: values["state-file"] ? String(values["state-file"]) : undefined,
        intervalMs: values["interval-ms"] ? Number(values["interval-ms"]) : 5000,
        once: Boolean(values.once),
        json: Boolean(values.json),
        timeoutMs,
        confirmationPolicy: makeConfirmationPolicy(values),
      });
      if (values.once || values.json) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
      }
      return res.failed === 0 ? 0 : 1;
    }

    throw new Error(`Unknown subcommand "${subcommand}". Run "workbench --help" for usage.`);
  } finally {
    await client.close();
  }
}

const isMain = process.argv[1] && (process.argv[1].endsWith("workbench.cjs") || process.argv[1].endsWith("index.js") || process.argv[1].endsWith("index.ts"));
if (isMain) {
  runCli().then(
    (code) => { process.exitCode = code; },
    (err) => {
      process.stderr.write(`Error: ${err?.message ?? String(err)}\n`);
      process.exitCode = 1;
    },
  );
}
