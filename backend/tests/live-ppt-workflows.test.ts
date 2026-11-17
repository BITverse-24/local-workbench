import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { closeDb, initDb, getDb } from "../../core/src/persistence/db.js";
import { createChat } from "../../core/src/persistence/chats.js";
import { setDataDir, dataRoot, absoluteDataPath } from "../../core/src/run/filesystem.js";
import { getState } from "../../core/src/run/store.js";
import { ModelGateway } from "../../core/src/gateway/model-gateway.js";
import { RunManager } from "../../core/src/run/manager.js";
import { parseFileIndependently } from "../../core/src/tools/file-worker.js";
import { setHtmlRendererHooks } from "../../core/src/run/html-renderer.js";
import { buildContactSheets, reviewDeckWithVision } from "../../core/src/run/slide-review.js";
import type { ModelRegistryEntry } from "../../core/src/shared/contracts.js";

const LIVE = process.env.RUN_LIVE_PPT_TESTS === "1";
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY;
const KEEP_PPT_OUT_DIR = process.env.KEEP_PPT_OUT_DIR;

function maybeSaveArtifact(relativePath: string, filename: string): void {
  if (!KEEP_PPT_OUT_DIR) return;
  mkdirSync(KEEP_PPT_OUT_DIR, { recursive: true });
  copyFileSync(absoluteDataPath(relativePath), path.join(KEEP_PPT_OUT_DIR, filename));
}

describe.skipIf(!LIVE)("Live PPT & Presentation Workflows (LM Studio + OpenRouter)", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    setHtmlRendererHooks({});
    closeDb();
    for (const dir of tempDirs.splice(0)) {
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  });

  it("LM Studio (qwen/qwen3.5-9b + qwen/qwen3-vl-4b): generates, verifies, and visually reviews a .pptx deck", async () => {
    const prevDataDir = dataRoot();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "wb-live-lms-"));
    tempDirs.push(tmp);
    setDataDir(tmp);
    initDb(path.join(tmp, "db.sqlite"));

    try {
      const lmDraft: ModelRegistryEntry = {
        id: "lms-qwen9b",
        runtime: "llama-server",
        baseUrl: "http://127.0.0.1:1234/v1",
        model: "qwen/qwen3.5-9b",
        capabilities: ["text", "structured-output", "code-generation"],
        taskTypes: ["draft", "code"],
        requestTimeoutMs: 120_000,
        healthPath: "/models",
        enabled: true,
        contextLength: 16384,
        maxOutputTokens: 4096,
      };
      const lmVision: ModelRegistryEntry = {
        id: "lms-vl4b",
        runtime: "llama-server",
        baseUrl: "http://127.0.0.1:1234/v1",
        model: "qwen/qwen3-vl-4b",
        capabilities: ["image-input"],
        taskTypes: ["vision"],
        requestTimeoutMs: 120_000,
        healthPath: "/models",
        enabled: true,
        contextLength: 8192,
        maxOutputTokens: 1024,
      };

      const events: any[] = [];
      const gateway = new ModelGateway(undefined, [lmDraft, lmVision]);
      const manager = new RunManager(gateway, (ev) => events.push(ev));
      const chatId = createChat("LM Studio PPT Test");

      const { runId } = await manager.start({
        chatId,
        mode: "work",
        userText:
          "Create a 3-slide PowerPoint presentation named q3-summary.pptx with: " +
          "(1) a title slide 'Q3 Local Workbench Review', " +
          "(2) a bullets slide 'Key Milestones' with 3 concise bullets, and " +
          "(3) a table slide 'Regional Revenue' with columns Region, Revenue, YoY and 2 rows (NA $4.2M +18%, EMEA $2.9M +14%). " +
          "Include speakerNotes on slide 1.",
      });

      await vi.waitFor(
        () => expect(["completed", "partial", "failed", "cancelled", "limit_exceeded"]).toContain(getState(runId)),
        { timeout: 300_000, interval: 500 },
      );

      const finalState = getState(runId);
      const rows = getDb()
        .prepare("SELECT artifact_id, kind, filename, relative_path FROM artifacts WHERE run_id = ?")
        .all(runId) as Array<{ artifact_id: string; kind: string; filename: string; relative_path: string }>;

      if (!rows.some((r) => r.filename.endsWith(".pptx"))) {
        console.log("[live-lms-debug]", { finalState, events: events.filter((e) => e.type !== "chunk" && e.type !== "model_progress") });
      }
      expect(rows.some((r) => r.filename.endsWith(".pptx"))).toBe(true);
      const pptxRow = rows.find((r) => r.filename.endsWith(".pptx"))!;
      maybeSaveArtifact(pptxRow.relative_path, pptxRow.filename);
      const parsed = await parseFileIndependently(absoluteDataPath(pptxRow.relative_path), "pptx");
      expect(parsed.pages && parsed.pages.length).toBeGreaterThanOrEqual(3);
      expect(parsed.text).toContain("Q3");

      // Also verify live Vision contact-sheet inspection against qwen/qwen3-vl-4b
      const canvasMod = (await import("canvas")) as any;
      const createCanvas = canvasMod.createCanvas ?? canvasMod.default.createCanvas;
      const c = createCanvas(640, 360);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText("Q3 Local Workbench Review", 40, 180);
      const sheets = await buildContactSheets([c.toBuffer("image/png")]);
      const visionRes = await reviewDeckWithVision(runId, gateway, sheets);
      expect(visionRes.skipped).toBeUndefined();
      expect(typeof visionRes.pass).toBe("boolean");

      console.log("[live-lms]", { finalState, pptx: pptxRow.filename, slides: parsed.pages?.length, visionRes });
    } finally {
      setDataDir(prevDataDir);
    }
  }, 320_000);

  it("OpenRouter (particle-ai/particle-1:free): heavy Work workflow producing a multi-slide .pptx deck", async () => {
    if (!OPENROUTER_KEY) {
      throw new Error("OPENROUTER_API_KEY is required for live OpenRouter test");
    }
    const prevDataDir = dataRoot();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "wb-live-or-"));
    tempDirs.push(tmp);
    setDataDir(tmp);
    initDb(path.join(tmp, "db.sqlite"));

    try {
      const orModel: ModelRegistryEntry = {
        id: "openrouter-particle",
        runtime: "llama-server",
        baseUrl: "https://openrouter.ai/api/v1",
        model: process.env.OPENROUTER_MODEL ?? "particle-ai/particle-1:free",
        apiKeyEnv: "OPENROUTER_API_KEY",
        capabilities: ["text", "structured-output", "code-generation"],
        taskTypes: ["draft", "code"],
        requestTimeoutMs: 120_000,
        healthPath: "/models",
        enabled: true,
        contextLength: 32768,
        maxOutputTokens: 4096,
      };

      const events: any[] = [];
      const gateway = new ModelGateway(undefined, [orModel]);
      const manager = new RunManager(gateway, (ev) => events.push(ev));
      const chatId = createChat("OpenRouter Heavy PPT Workflow");

      const { runId } = await manager.start({
        chatId,
        mode: "work",
        userText:
          "Build a 4-slide executive PowerPoint deck named executive-brief.pptx covering: " +
          "Slide 1 (title): 'FY26 Platform Modernization', subtitle 'Executive Steering Committee'. " +
          "Slide 2 (bullets): 'Strategic Objectives' with 4 bullets on latency, reliability, local-first privacy, and cost. " +
          "Slide 3 (two_column): 'Architecture Tradeoffs' comparing 'Native PPTX Spec' vs 'HTML-to-PDF Decks'. " +
          "Slide 4 (table): 'Rollout Phases' with headers Phase, Scope, Target Quarter and 3 rows.",
      });

      await vi.waitFor(
        () => expect(["completed", "partial", "failed", "cancelled", "limit_exceeded"]).toContain(getState(runId)),
        { timeout: 300_000, interval: 500 },
      );

      const finalState = getState(runId);
      const rows = getDb()
        .prepare("SELECT artifact_id, kind, filename, relative_path FROM artifacts WHERE run_id = ?")
        .all(runId) as Array<{ artifact_id: string; kind: string; filename: string; relative_path: string }>;

      if (!rows.some((r) => r.filename.endsWith(".pptx"))) {
        console.log("[live-lms-debug]", { finalState, events: events.filter((e) => e.type !== "chunk" && e.type !== "model_progress") });
      }
      expect(rows.some((r) => r.filename.endsWith(".pptx"))).toBe(true);
      const pptxRow = rows.find((r) => r.filename.endsWith(".pptx"))!;
      maybeSaveArtifact(pptxRow.relative_path, pptxRow.filename);
      const parsed = await parseFileIndependently(absoluteDataPath(pptxRow.relative_path), "pptx");
      expect(parsed.pages && parsed.pages.length).toBeGreaterThanOrEqual(4);
      expect(parsed.text).toContain("FY26 Platform Modernization");

      console.log("[live-openrouter]", { finalState, pptx: pptxRow.filename, slides: parsed.pages?.length });
    } finally {
      setDataDir(prevDataDir);
    }
  }, 320_000);

  it("OpenRouter (particle-ai/particle-1:free): heavy data-analysis + 5-slide .pptx workflow", async () => {
    if (!OPENROUTER_KEY) {
      throw new Error("OPENROUTER_API_KEY is required for live OpenRouter test");
    }
    const prevDataDir = dataRoot();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "wb-live-or-heavy-"));
    tempDirs.push(tmp);
    setDataDir(tmp);
    initDb(path.join(tmp, "db.sqlite"));

    try {
      const orModel: ModelRegistryEntry = {
        id: "openrouter-particle",
        runtime: "llama-server",
        baseUrl: "https://openrouter.ai/api/v1",
        model: process.env.OPENROUTER_MODEL ?? "particle-ai/particle-1:free",
        apiKeyEnv: "OPENROUTER_API_KEY",
        capabilities: ["text", "structured-output", "code-generation"],
        taskTypes: ["draft", "code"],
        requestTimeoutMs: 120_000,
        healthPath: "/models",
        enabled: true,
        contextLength: 32768,
        maxOutputTokens: 4096,
      };

      const gateway = new ModelGateway(undefined, [orModel]);
      const manager = new RunManager(gateway, () => {});
      const chatId = createChat("OpenRouter Heavy Data+PPT Workflow");

      const { runId } = await manager.start({
        chatId,
        mode: "work",
        userText:
          "Analyze these regional numbers (use work_exec to compute totals and YoY %): " +
          "NA: Q1=120, Q2=135, Q3=148, Q4=165 (prior year total=490); " +
          "EMEA: Q1=85, Q2=92, Q3=98, Q4=112 (prior year total=340); " +
          "APAC: Q1=64, Q2=71, Q3=83, Q4=96 (prior year total=265). " +
          "Then build a 5-slide PowerPoint presentation named regional-revenue.pptx with: " +
          "1) Title slide 'FY26 Regional Revenue Review', " +
          "2) Bullets slide 'Executive Highlights' citing computed totals and growth %, " +
          "3) Table slide 'Regional Breakdown' with columns Region, FY26 Total, Prior Year, YoY Growth %, " +
          "4) Two-column slide 'Growth Drivers vs Risks', " +
          "5) Bullets slide 'Q1 Priorities & Next Steps'.",
      });

      await vi.waitFor(
        () => expect(["completed", "partial", "failed", "cancelled", "limit_exceeded"]).toContain(getState(runId)),
        { timeout: 300_000, interval: 500 },
      );

      const finalState = getState(runId);
      const rows = getDb()
        .prepare("SELECT artifact_id, kind, filename, relative_path FROM artifacts WHERE run_id = ?")
        .all(runId) as Array<{ artifact_id: string; kind: string; filename: string; relative_path: string }>;

      expect(rows.some((r) => r.filename.endsWith(".pptx"))).toBe(true);
      const pptxRow = rows.find((r) => r.filename.endsWith(".pptx"))!;
      maybeSaveArtifact(pptxRow.relative_path, pptxRow.filename);
      const parsed = await parseFileIndependently(absoluteDataPath(pptxRow.relative_path), "pptx");
      expect(parsed.pages && parsed.pages.length).toBeGreaterThanOrEqual(5);
      expect(parsed.text).toContain("FY26 Regional Revenue Review");

      console.log("[live-openrouter-heavy]", { finalState, pptx: pptxRow.filename, slides: parsed.pages?.length });
    } finally {
      setDataDir(prevDataDir);
    }
  }, 320_000);
});
