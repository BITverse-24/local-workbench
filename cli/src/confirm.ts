import { createInterface } from "node:readline/promises";

export type ApproveScope = "none" | "read" | "workspace" | "all";

export interface ConfirmationPolicy {
  autoApprove: boolean;
  approveScope: ApproveScope;
  json: boolean;
  interactiveTty: boolean;
}

const READ_ACTIONS = new Set([
  "inspect_source",
  "read_file",
  "list_dir",
  "search",
]);

const WORKSPACE_ACTIONS = new Set([
  "write_file",
  "edit_file",
  "replace_symbol",
  "delete_file",
  "run_command",
  "execute_python",
]);

export async function decideConfirmation(
  policy: ConfirmationPolicy,
  request: { action: string; summary: string; scope?: string },
): Promise<{ approved: boolean; reason?: string }> {
  if (policy.autoApprove || policy.approveScope === "all") {
    return { approved: true };
  }
  if (policy.approveScope === "workspace" && (WORKSPACE_ACTIONS.has(request.action) || READ_ACTIONS.has(request.action))) {
    return { approved: true };
  }
  if (policy.approveScope === "read" && READ_ACTIONS.has(request.action)) {
    return { approved: true };
  }

  // Non-interactive / JSON mode fails safe (denies) unless explicitly approved above.
  if (!policy.interactiveTty || policy.json) {
    return {
      approved: false,
      reason: "Confirmation denied in non-interactive mode (pass --auto-approve to allow).",
    };
  }

  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    process.stderr.write(`\n[Confirmation required] ${request.action}\n${request.summary}\n`);
    const answer = await rl.question("Approve? [y/N]: ");
    const approved = /^(y|yes)$/i.test(answer.trim());
    return { approved, ...(approved ? {} : { reason: "Denied by user at prompt." }) };
  } finally {
    rl.close();
  }
}
