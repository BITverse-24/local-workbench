// Polyfill Promise.try for Node.js versions that do not provide it.
if (typeof (Promise as any).try !== "function") {
  (Promise as any).try = function <T>(fn: (...args: any[]) => T, ...args: any[]): Promise<T> {
    return new Promise((resolve) => resolve(fn(...args)));
  };
}

import { app, BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, Notification, shell, screen, session } from "electron";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { initBackend } from "../backend/src/main/index.js";
import { IPC_RUN } from "../backend/src/main/ipc/channels.js";
import { initializeModelRegistry, resolveRuntimeMode, resolveStoragePaths } from "./storage.js";

// Electron is the privileged desktop shell. It owns: app lifecycle,
// BrowserWindow, the development Vite child process, packaged frontend
// loading, preload IPC adapters, and safe shell operations. It must not own
// model routing, prompts, persistence queries, run transitions, tool policy,
// Python policy, or any other business rule (those live in /backend).

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function initializeMacEnvironment(): void {
  if (process.platform !== "darwin") return;
  let currentPath = process.env.PATH ?? "";
  try {
    if (existsSync("/usr/libexec/path_helper")) {
      const output = execFileSync("/usr/libexec/path_helper", ["-s"], { encoding: "utf8", timeout: 1000 });
      const match = /PATH="([^"]+)"/.exec(output);
      if (match && match[1]) currentPath = match[1];
    }
  } catch {
    // Ignore path_helper errors
  }
  const standardPaths = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin"].filter(existsSync);
  const elements = currentPath.split(":").filter(Boolean);
  const combined = [...new Set([...standardPaths, ...elements])];
  process.env.PATH = combined.join(":");
}
initializeMacEnvironment();

const runtimeMode = resolveRuntimeMode(app.isPackaged, process.env);
const isDev = runtimeMode === "development";
const storagePaths = resolveStoragePaths({
  mode: runtimeMode,
  appDataPath: app.getPath("appData"),
  repoRoot: REPO_ROOT,
  resourcesPath: process.resourcesPath,
  env: process.env,
});
mkdirSync(storagePaths.userDataPath, { recursive: true });
app.setPath("userData", storagePaths.userDataPath);
app.setPath("sessionData", storagePaths.userDataPath);
const FRONTEND_DEV_URL =
  process.env.WORKBENCH_FRONTEND_URL ||
  process.env.VITE_DEV_SERVER_URL ||
  "http://127.0.0.1:5173/";
const FRONTEND_READY_TIMEOUT_MS = 120000;

let win: BrowserWindow | null = null;
let viteChild: ChildProcess | null = null;

// Minimal .env loader for development only. Reads a single file
// (WORKBENCH_ENV_PATH or <repo>/.env), never overwrites set variables,
// never logs values. No .env file is ever packaged.
function loadDevEnv(): void {
  if (!isDev) return;
  const file = process.env.WORKBENCH_ENV_PATH ?? path.join(REPO_ROOT, ".env");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(body);
    if (!match) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined || process.env[match[1]] === "") {
      process.env[match[1]] = value;
    }
  }
}

async function waitForFrontend(url: string): Promise<void> {
  const deadline = Date.now() + FRONTEND_READY_TIMEOUT_MS;
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) throw new Error(`frontend not ready at ${url}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

function startVite(): void {
  const bin = process.platform === "win32" ? "vite.cmd" : "vite";
  const viteBin = path.join(REPO_ROOT, "node_modules", ".bin", bin);
  if (!existsSync(viteBin)) {
    throw new Error(`vite binary not found at ${viteBin} (run npm install from the repo root)`);
  }
  viteChild = spawn(viteBin, ["--config", "frontend/vite.config.ts"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
  });
  viteChild.on("exit", (code, signal) => {
    viteChild = null;
    if (win && !win.isDestroyed()) {
      console.error(`[electron] vite exited (code=${code} signal=${signal})`);
    }
  });
}

function stopVite(): void {
  if (viteChild && !viteChild.killed) viteChild.kill();
  viteChild = null;
}

function frontendPublicDir(): string {
  if (app.isPackaged) {
    return path.join(app.getAppPath(), "frontend", "dist");
  }
  if (!isDev) {
    return path.join(REPO_ROOT, "frontend", "dist");
  }
  return path.join(REPO_ROOT, "frontend", "public");
}

function createWindow(): void {
  const iconPath = path.join(frontendPublicDir(), "icon.png");
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    title: "Local Workbench",
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    frame: false,
    fullscreen: true,
    width: Math.min(1200, workArea.width),
    height: Math.min(720, workArea.height),
    minWidth: Math.min(720, workArea.width),
    minHeight: Math.min(480, workArea.height),
    show: false,
    backgroundColor: "#181818",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  win.once("ready-to-show", () => {
    if (win && !win.isDestroyed()) {
      win.show();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  if (isDev) {
    console.log(`[electron] dev mode: loading url ${FRONTEND_DEV_URL}`);
    void win.loadURL(FRONTEND_DEV_URL);
  } else {
    const indexPath = app.isPackaged
      ? path.join(app.getAppPath(), "frontend", "dist", "index.html")
      : path.join(REPO_ROOT, "frontend", "dist", "index.html");
    console.log(`[electron] production mode: loading file ${indexPath}`);
    if (!existsSync(indexPath)) {
      throw new Error(`Frontend bundle not found at ${indexPath}. Run 'npm run build' first.`);
    }
    void win.loadFile(indexPath);
  }
}

app.on("window-all-closed", () => {
  stopVite();
  if (process.platform !== "darwin") {
    app.quit();
    win = null;
  }
});

app.on("before-quit", () => {
  stopVite();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.whenReady().then(async () => {
const PDF_RENDER_PARTITION = "ppt-render-isolated";
let pdfSessionHardened = false;

async function renderStaticHtmlToPdf(html: string, options?: { landscape?: boolean }): Promise<Buffer> {
  const isoSession = session.fromPartition(PDF_RENDER_PARTITION, { cache: false });
  if (!pdfSessionHardened) {
    isoSession.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !details.url.startsWith("data:") });
    });
    pdfSessionHardened = true;
  }
  const offscreen = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    webPreferences: {
      partition: PDF_RENDER_PARTITION,
      javascript: false,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  try {
    await offscreen.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdfBuffer = await offscreen.webContents.printToPDF({
      landscape: options?.landscape ?? true,
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    return Buffer.from(pdfBuffer);
  } finally {
    if (!offscreen.isDestroyed()) offscreen.destroy();
  }
}

  loadDevEnv();

  let manager: ReturnType<typeof initBackend> | null = null;
  try {
    // Development .env can set the model path after the profile is selected.
    const backendPaths = resolveStoragePaths({
      mode: runtimeMode,
      appDataPath: app.getPath("appData"),
      repoRoot: REPO_ROOT,
      resourcesPath: process.resourcesPath,
      env: process.env,
    });
    initializeModelRegistry(runtimeMode, backendPaths.modelsPath);
    manager = initBackend(ipcMain, (event) => {
      if (win && !win.isDestroyed()) win.webContents.send("workbench:runEvent", event);
    }, {
      // Positive readiness signal: with this line and no failure line,
      // the main side is fully wired; any remaining local-only fallback
      // is a preload/renderer problem, not backend init.
      dataDir: backendPaths.dataDir,
      agentV3Preview: process.env.WORKBENCH_AGENT_V2 !== "true",
      modelsPath: backendPaths.modelsPath,
      schemaPath: backendPaths.schemaPath,
      renderHtmlToPdf: renderStaticHtmlToPdf,
    }, (wsEvent) => {
      if (win && !win.isDestroyed()) win.webContents.send("workspace:event", wsEvent);
    }, undefined, (chatEvent) => {
      if (win && !win.isDestroyed()) win.webContents.send("workbench:chatEvent", chatEvent);
    });
    console.log("[backend] initialized");

    // Model trace logs — expose full gateway traces to renderer for debugging.
    // Reads per-run logs written by the backend gateway (model-gateway.log JSONL
    // + model-<taskType>-<requestId>.json). Renderer gets structured-clone safe
    // JSON; never leaks absolute paths or keys.
    ipcMain.handle("workbench:getRunLogs", async (_event, input) => {
      const raw = input as { runId?: string; limit?: number };
      const runId = raw?.runId;
      if (!runId || !/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("runId required");
      const limit = Math.min(Math.max(raw.limit ?? 100, 1), 500);
      const { runRoot } = await import("../backend/src/main/run/filesystem.js");
      const logsDir = path.join(runRoot(runId), "logs");
      if (!existsSync(logsDir)) return { runId, entries: [], files: [] as string[] };
      let files: string[] = [];
      try {
        files = readdirSync(logsDir).filter((f) => f.startsWith("model-") && f.endsWith(".json")).slice(0, 50);
      } catch {
        files = [];
      }
      const auditPath = path.join(logsDir, "model-gateway.log");
      let entries: unknown[] = [];
      try {
        if (existsSync(auditPath)) {
          const text = readFileSync(auditPath, "utf8");
          const lines = text.split("\n").filter(Boolean);
          const slice = lines.slice(-limit);
          entries = slice.map((line, idx) => {
            try { return JSON.parse(line); } catch { return { raw: line.slice(0, 4000), parseError: true, idx }; }
          });
        }
      } catch {
        entries = [];
      }
      let recentFull: unknown = null;
      if (files.length) {
        const sorted = [...files].sort().reverse();
        const mostRecent = sorted[0];
        try {
          const fullText = readFileSync(path.join(logsDir, mostRecent), "utf8");
          recentFull = JSON.parse(fullText);
        } catch {
          recentFull = null;
        }
      }
      return { runId, entries, files, recentFull };
    });
    ipcMain.handle("workbench:getRunLogFile", async (_event, input) => {
      const raw = input as { runId?: string; filename?: string };
      if (!raw?.runId || !raw?.filename) throw new Error("runId and filename required");
      if (!/^[0-9a-f-]{36}$/i.test(raw.runId)) throw new Error("invalid runId");
      if (raw.filename.includes("/") || raw.filename.includes("\\") || raw.filename.includes("..")) throw new Error("invalid filename");
      if (!raw.filename.startsWith("model-") || !raw.filename.endsWith(".json")) throw new Error("invalid log filename");
      const { runRoot } = await import("../backend/src/main/run/filesystem.js");
      const target = path.resolve(path.join(runRoot(raw.runId), "logs", raw.filename));
      const root = path.resolve(runRoot(raw.runId));
      if (!target.startsWith(root + path.sep)) throw new Error("path escapes run");
      if (!existsSync(target)) throw new Error("log file not found");
      const text = readFileSync(target, "utf8");
      const capped = text.length > 1024 * 1024 ? text.slice(0, 1024 * 1024) : text;
      return { runId: raw.runId, filename: raw.filename, content: JSON.parse(capped) };
    });
    // Artifact open — main-process shell integration with run-scope guard.
    // The renderer never receives absolute paths; main resolves via the backend
    // run-scope guard and opens with Electron shell.
    ipcMain.handle(IPC_RUN.OPEN_ARTIFACT, async (_event, input) => {
      const raw = input as { runId?: string; artifactId?: string };
      if (!raw?.runId || !raw?.artifactId) throw new Error("runId and artifactId required");
      if (!manager) throw new Error("backend not initialized");
      const ref = manager.artifact(raw.runId, raw.artifactId) as { relativePath: string; filename: string };
      const { absoluteDataPath } = await import("../backend/src/main/run/filesystem.js");
      const abs = absoluteDataPath(ref.relativePath);
      const result = await shell.openPath(abs);
      if (result) throw new Error(result);
      return { opened: true as const, filename: ref.filename };
    });
    ipcMain.handle(IPC_RUN.SAVE_ARTIFACT, async (_event, input) => {
      const raw = input as { runId?: string; artifactId?: string };
      if (!raw?.runId || !raw?.artifactId) throw new Error("runId and artifactId required");
      if (!manager) throw new Error("backend not initialized");
      const ref = manager.artifact(raw.runId, raw.artifactId) as { relativePath: string; filename: string };
      const { absoluteDataPath } = await import("../backend/src/main/run/filesystem.js");
      const source = absoluteDataPath(ref.relativePath);
      const saveOptions = {
        title: "Save workbench artifact",
        defaultPath: ref.filename,
        buttonLabel: "Save",
      };
      const chosen = win ? await dialog.showSaveDialog(win, saveOptions) : await dialog.showSaveDialog(saveOptions);
      if (chosen.canceled || !chosen.filePath) return { saved: false as const };
      copyFileSync(source, chosen.filePath);
      return { saved: true as const, filename: path.basename(chosen.filePath) };
    });
    ipcMain.handle("workbench:copyArtifact", async (_event, input) => {
      const raw = input as { runId?: string; artifactId?: string };
      if (!raw?.runId || !raw?.artifactId) throw new Error("runId and artifactId required");
      if (!manager) throw new Error("backend not initialized");
      const ref = manager.artifact(raw.runId, raw.artifactId) as { relativePath: string; filename: string };
      const { absoluteDataPath } = await import("../backend/src/main/run/filesystem.js");
      const abs = absoluteDataPath(ref.relativePath);
      if (!existsSync(abs)) throw new Error("Artifact file not found");

      const ext = path.extname(ref.filename).toLowerCase();
      const textExtensions = [
        ".txt", ".md", ".py", ".csv", ".json", ".js", ".ts", ".jsx",
        ".tsx", ".html", ".css", ".yaml", ".yml", ".xml", ".sh", ".sql"
      ];

      if (textExtensions.includes(ext)) {
        const text = readFileSync(abs, "utf8");
        await clipboard.writeText(text);
        return { copied: true as const, kind: "text" as const, content: text, filename: ref.filename };
      } else {
        if (process.platform === "darwin") {
          const plist = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array><string>${abs}</string></array></plist>`;
          const format = 'electron application/osclipboard;format="NSFilenamesPboardType"';
          await clipboard.write([
            new ClipboardItem({ [format]: new Blob([new Uint8Array(Buffer.from(plist))]) }),
          ]);
        } else {
          await clipboard.writeText(abs);
        }
        return { copied: true as const, kind: "file" as const, filename: ref.filename };
      }
    });

    // Workspace directory picker — desktop folder selection dialog.
    ipcMain.handle("workspace:pickFolder", async () => {
      const result = win
        ? await dialog.showOpenDialog(win, {
            properties: ["openDirectory", "createDirectory"],
            title: "Select Project Workspace",
            buttonLabel: "Select Folder",
          })
        : await dialog.showOpenDialog({
            properties: ["openDirectory", "createDirectory"],
            title: "Select Project Workspace",
            buttonLabel: "Select Folder",
          });
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    });

    // Inactive window response notification (similar to Codex / Antigravity ping)
    ipcMain.handle("workbench:notifyResponse", async (_event, input) => {
      const raw = input as { title?: string; body?: string } | undefined;
      const isInactive = !win || win.isDestroyed() || !win.isFocused();
      if (isInactive) {
        if (Notification.isSupported()) {
          try {
            const notif = new Notification({
              title: raw?.title || "Local Workbench",
              body: raw?.body || "Response is ready",
              silent: false,
            });
            notif.on("click", () => {
              if (win && !win.isDestroyed()) {
                if (win.isMinimized()) win.restore();
                win.show();
                win.focus();
              }
            });
            notif.show();
          } catch (e) {
            console.warn("[electron] notification failed:", e);
          }
        }
        if (process.platform === "darwin" && app.dock) {
          try {
            app.dock.bounce("informational");
          } catch {}
        }
        return { notified: true };
      }
      return { notified: false };
    });
  } catch (err) {
    // Do not create a renderer with a half-registered IPC surface. It causes
    // misleading follow-up errors such as "No handler registered" while the
    // real startup failure is only visible in the main-process log.
    console.error("[backend] initBackend failed; refusing to start renderer:", err);
    app.quit();
    return;
  }

  if (isDev) {
    try {
      startVite();
      await waitForFrontend(FRONTEND_DEV_URL);
    } catch (err) {
      console.error("[electron] frontend startup failed:", err);
      stopVite();
      app.quit();
      return;
    }
  }
  createWindow();
});

ipcMain.on("window-minimize", () => {
  win?.minimize();
});

ipcMain.on("window-maximize", () => {
  if (win?.isFullScreen()) {
    win.setFullScreen(false);
  } else if (win?.isMaximized()) {
    win.unmaximize();
  } else {
    win?.maximize();
  }
});

ipcMain.on("window-close", () => {
  win?.close();
});
