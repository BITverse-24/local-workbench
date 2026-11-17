import { createWorkbenchCore } from "../../../core/src/core.js";
import { startWorkbenchHttpServer } from "../server.js";
import { resolveCliStorage } from "../storage.js";

export interface ServeCommandOptions {
  host?: string;
  port: number;
  token?: string;
  workspace?: string;
  dataDir?: string;
  modelsPath?: string;
  schemaPath?: string;
}

export async function runServeCommand(opts: ServeCommandOptions): Promise<void> {
  const paths = resolveCliStorage({
    dataDir: opts.dataDir,
    modelsPath: opts.modelsPath,
    schemaPath: opts.schemaPath,
  });

  const core = createWorkbenchCore({
    dataDir: paths.dataDir,
    modelsPath: paths.modelsPath,
    schemaPath: paths.schemaPath,
    restoreWorkspace: !opts.workspace,
  });

  if (opts.workspace) {
    core.workspace.register(opts.workspace);
  }

  const server = await startWorkbenchHttpServer(core, {
    host: opts.host ?? "127.0.0.1",
    port: opts.port,
    token: opts.token,
  });

  process.stdout.write(
    `${JSON.stringify({
      status: "listening",
      url: server.url,
      token: server.token,
      dataDir: paths.dataDir,
    })}\n`,
  );

  await new Promise<void>((resolve) => {
    const shutdown = async () => {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
      await server.close();
      core.close();
      resolve();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
