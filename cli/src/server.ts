import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { WorkbenchCore } from "../../core/src/core.js";
import type { RunEvent } from "../../core/src/shared/contracts.js";

export interface HttpServerOptions {
  host?: string;
  port?: number;
  token?: string;
}

export interface WorkbenchHttpServer {
  readonly url: string;
  readonly port: number;
  readonly host: string;
  readonly token: string;
  close(): Promise<void>;
}

const TERMINAL_STATES = new Set(["completed", "partial", "failed", "cancelled"]);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function constantTimeTokenEquals(actual: string, expected: string): boolean {
  const a = Buffer.from(actual, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body too large"), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { statusCode: 400 });
  }
}

export async function startWorkbenchHttpServer(
  core: WorkbenchCore,
  options: HttpServerOptions = {},
): Promise<WorkbenchHttpServer> {
  const host = options.host ?? "127.0.0.1";
  if (!isLoopbackHost(host)) {
    throw new Error(`Refusing to bind HTTP server to non-loopback host "${host}". Use 127.0.0.1, localhost, or ::1.`);
  }
  const port = options.port ?? 7890;
  const token = options.token ?? randomBytes(24).toString("hex");

  const sseClients = new Map<string, Set<ServerResponse>>();
  const unsubRun = core.onRunEvent((event: RunEvent) => {
    const clients = sseClients.get(event.runId);
    if (!clients || clients.size === 0) return;
    const frame = `event: run_event\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of clients) {
      try {
        res.write(frame);
      } catch {}
    }
  });

  const server = http.createServer(async (req, res) => {
    try {
      const auth = req.headers.authorization ?? "";
      const expected = `Bearer ${token}`;
      if (!constantTimeTokenEquals(auth, expected)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }

      const url = new URL(req.url ?? "/", `http://${host}`);
      const method = (req.method ?? "GET").toUpperCase();
      const pathname = url.pathname;

      if (method === "GET" && pathname === "/v1/health") {
        sendJson(res, 200, core.runs.health());
        return;
      }
      if (method === "GET" && pathname === "/v1/capabilities") {
        sendJson(res, 200, await core.runs.getCapabilities());
        return;
      }
      if (method === "GET" && pathname === "/v1/models") {
        const models = [...core.models.getGateway().registry.values()];
        sendJson(res, 200, { status: core.models.getStatus(), models });
        return;
      }
      if (method === "GET" && pathname === "/v1/workspace") {
        sendJson(res, 200, { workspace: core.workspace.getCurrent() ?? null });
        return;
      }
      if (method === "POST" && pathname === "/v1/workspace") {
        const body = await readJsonBody(req);
        if (!body?.dirPath || typeof body.dirPath !== "string") {
          sendJson(res, 400, { error: "dirPath is required" });
          return;
        }
        sendJson(res, 200, core.workspace.register(body.dirPath));
        return;
      }
      if (method === "GET" && pathname === "/v1/chats") {
        const limit = Number(url.searchParams.get("limit") ?? "50");
        sendJson(res, 200, core.chats.list(Number.isFinite(limit) ? limit : 50));
        return;
      }
      if (method === "POST" && pathname === "/v1/chats") {
        const body = await readJsonBody(req);
        sendJson(res, 201, core.chats.create(body?.title));
        return;
      }

      const chatMessagesMatch = pathname.match(/^\/v1\/chats\/([^/]+)\/messages$/);
      if (chatMessagesMatch) {
        const chatId = decodeURIComponent(chatMessagesMatch[1]);
        if (method === "GET") {
          sendJson(res, 200, core.chats.getMessages(chatId));
          return;
        }
        if (method === "POST") {
          const body = await readJsonBody(req);
          sendJson(res, 201, core.chats.sendMessage({ ...body, chatId }));
          return;
        }
      }

      if (method === "POST" && pathname === "/v1/attachments") {
        const body = await readJsonBody(req);
        sendJson(res, 201, await core.runs.registerAttachment(body));
        return;
      }

      if (method === "POST" && pathname === "/v1/runs") {
        const body = await readJsonBody(req);
        sendJson(res, 201, await core.runs.start(body));
        return;
      }

      const runEventsMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/events$/);
      if (method === "GET" && runEventsMatch) {
        const runId = decodeURIComponent(runEventsMatch[1]);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(": connected\n\n");

        let set = sseClients.get(runId);
        if (!set) {
          set = new Set();
          sseClients.set(runId, set);
        }
        set.add(res);

        const snap = core.runs.getSnapshot({ runId });
        if (snap && TERMINAL_STATES.has(snap.state)) {
          const terminalEvent: RunEvent = { type: "run_state", runId, state: snap.state as any };
          res.write(`event: run_event\ndata: ${JSON.stringify(terminalEvent)}\n\n`);
        }

        req.on("close", () => {
          set?.delete(res);
          if (set && set.size === 0) sseClients.delete(runId);
        });
        return;
      }

      const runActionMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/(confirm|cancel|verification)$/);
      if (runActionMatch) {
        const runId = decodeURIComponent(runActionMatch[1]);
        const action = runActionMatch[2];
        if (method === "POST" && action === "confirm") {
          const body = await readJsonBody(req);
          core.runs.confirm({ ...body, runId });
          sendJson(res, 200, { ok: true });
          return;
        }
        if (method === "POST" && action === "cancel") {
          core.runs.cancel(runId);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (method === "GET" && action === "verification") {
          const report = core.runs.getVerificationReport(runId);
          if (!report) {
            sendJson(res, 404, { error: "Verification report not found" });
            return;
          }
          sendJson(res, 200, report);
          return;
        }
      }

      const artifactMatch = pathname.match(/^\/v1\/runs\/([^/]+)\/artifacts\/([^/]+)$/);
      if (method === "GET" && artifactMatch) {
        const runId = decodeURIComponent(artifactMatch[1]);
        const artifactId = decodeURIComponent(artifactMatch[2]);
        const artifact = core.runs.getArtifact(runId, artifactId);
        if (!artifact) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }
        sendJson(res, 200, artifact);
        return;
      }

      const runGetMatch = pathname.match(/^\/v1\/runs\/([^/]+)$/);
      if (method === "GET" && runGetMatch) {
        const runId = decodeURIComponent(runGetMatch[1]);
        const snap = core.runs.getSnapshot({ runId });
        if (!snap) {
          sendJson(res, 404, { error: "Run not found" });
          return;
        }
        sendJson(res, 200, snap);
        return;
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    } catch (err: any) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      sendJson(res, status, { error: err?.message ?? String(err) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const formattedHost = host.includes(":") ? `[${host}]` : host;
  const url = `http://${formattedHost}:${actualPort}`;

  return {
    url,
    port: actualPort,
    host,
    token,
    async close() {
      unsubRun();
      for (const clients of sseClients.values()) {
        for (const res of clients) {
          try { res.end(); } catch {}
        }
      }
      sseClients.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
