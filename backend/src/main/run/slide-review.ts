import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ArtifactRef } from "../../shared/contracts.js";
import type { ModelGateway } from "../gateway/model-gateway.js";
import { getUsableConfiguredModels } from "../gateway/model-selection.js";
import { parseSlideDeckSpec, renderSlideSpecToHtml } from "../tools/pptx-builder.js";
import { absoluteDataPath, resolveRunPath, writeRunFile } from "./filesystem.js";
import { getHtmlRendererHooks, renderHtmlToPdf } from "./html-renderer.js";

const execFileAsync = promisify(execFile);

export interface ContactSheet {
  sheetIndex: number;
  slideNumbers: number[];
  buffer: Buffer;
}

export interface SlideVisualIssue {
  slideIndex: number;
  issue: string;
}

export interface SlideVisionReviewResult {
  skipped?: boolean;
  reason?: string;
  pass: boolean;
  issues: SlideVisualIssue[];
}

async function loadCanvas(): Promise<any | undefined> {
  try {
    const mod = await import("canvas");
    return (mod as any).createCanvas ? mod : (mod as any).default;
  } catch {
    return undefined;
  }
}

async function loadPdfJs(): Promise<any | undefined> {
  try {
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  } catch {
    try {
      return await import("pdfjs-dist");
    } catch {
      return undefined;
    }
  }
}

/** Rasterize every page of a PDF buffer into PNG buffers using pdfjs-dist + canvas. */
export async function rasterizePdfPagesToPngs(pdfBuffer: Buffer, maxPages = 40): Promise<Buffer[]> {
  const canvasMod = await loadCanvas();
  const pdfjs = await loadPdfJs();
  if (!canvasMod || !pdfjs) return [];

  if (canvasMod.DOMMatrix && !(globalThis as any).DOMMatrix) {
    (globalThis as any).DOMMatrix = canvasMod.DOMMatrix;
  }
  if (canvasMod.ImageData && !(globalThis as any).ImageData) {
    (globalThis as any).ImageData = canvasMod.ImageData;
  }

  const loading = pdfjs.getDocument({
    data: new Uint8Array(pdfBuffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  });
  const doc = await loading.promise;
  const pages: Buffer[] = [];
  try {
    const count = Math.min(doc.numPages ?? 0, maxPages);
    for (let pageNum = 1; pageNum <= count; pageNum++) {
      const page = await doc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetW = 960;
      const scale = Math.min(2, Math.max(0.5, targetW / Math.max(baseViewport.width, 1)));
      const viewport = page.getViewport({ scale });
      const canvas = canvasMod.createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pages.push(canvas.toBuffer("image/png"));
    }
  } finally {
    await loading.destroy();
  }
  return pages;
}

async function tryLibreOfficeConvertToPdf(pptxPath: string): Promise<Buffer | undefined> {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "wb-soffice-"));
  try {
    await execFileAsync(
      "soffice",
      ["--headless", "--norestore", "--convert-to", "pdf", "--outdir", tmpDir, pptxPath],
      { timeout: 15_000 },
    );
    const base = path.basename(pptxPath, path.extname(pptxPath));
    const outPdf = path.join(tmpDir, `${base}.pdf`);
    if (existsSync(outPdf)) {
      return readFileSync(outPdf);
    }
  } catch {
    // LibreOffice unavailable or timed out; caller falls back to Chromium preview HTML.
  } finally {
    try { rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
  return undefined;
}

/**
 * Rasterize a .pdf or .pptx presentation artifact into per-slide PNGs,
 * saving previews under output/.previews/<artifactId>/slide-<n>.png.
 */
export async function rasterizePresentationSlides(
  runId: string,
  artifact: ArtifactRef,
): Promise<{ pngBuffers: Buffer[]; previewSlides: Array<{ index: number; dataUrl: string }> }> {
  const absPath = absoluteDataPath(artifact.relativePath);
  if (!existsSync(absPath)) return { pngBuffers: [], previewSlides: [] };

  let pdfBuffer: Buffer | undefined;
  if (artifact.kind === "pdf") {
    pdfBuffer = readFileSync(absPath);
  } else if (artifact.kind === "pptx") {
    pdfBuffer = await tryLibreOfficeConvertToPdf(absPath);
    if (!pdfBuffer && getHtmlRendererHooks().renderHtmlToPdf) {
      try {
        const specPath = resolveRunPath(runId, `intermediate/${artifact.artifactId}.slides.json`, "intermediate");
        if (existsSync(specPath)) {
          const spec = parseSlideDeckSpec(readFileSync(specPath, "utf8"), artifact.filename);
          const html = renderSlideSpecToHtml(spec);
          pdfBuffer = await renderHtmlToPdf(html, { landscape: true });
        }
      } catch {
        // Fallback preview rendering failed; skip gracefully.
      }
    }
  }

  if (!pdfBuffer) return { pngBuffers: [], previewSlides: [] };
  const pngBuffers = await rasterizePdfPagesToPngs(pdfBuffer);
  if (pngBuffers.length === 0) return { pngBuffers: [], previewSlides: [] };

  const previewDir = resolveRunPath(runId, `output/.previews/${artifact.artifactId}`, "output");
  mkdirSync(previewDir, { recursive: true });

  const previewSlides: Array<{ index: number; dataUrl: string }> = [];
  pngBuffers.forEach((buf, idx) => {
    const slideIndex = idx + 1;
    writeRunFile(runId, "output", `.previews/${artifact.artifactId}/slide-${slideIndex}.png`, buf, true);
    if (previewSlides.length < 24) {
      previewSlides.push({
        index: slideIndex,
        dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
      });
    }
  });

  return { pngBuffers, previewSlides };
}

/** Stitch slide PNG buffers into 2x2 contact sheets (up to 4 slides per image). */
export async function buildContactSheets(slidePngs: Buffer[]): Promise<ContactSheet[]> {
  if (slidePngs.length === 0) return [];
  const canvasMod = await loadCanvas();
  if (!canvasMod) return [];

  const cellW = 640;
  const cellH = 360;
  const sheetW = cellW * 2;
  const sheetH = cellH * 2;
  const sheets: ContactSheet[] = [];

  for (let i = 0; i < slidePngs.length; i += 4) {
    const chunk = slidePngs.slice(i, i + 4);
    const canvas = canvasMod.createCanvas(sheetW, sheetH);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(0, 0, sheetW, sheetH);

    const slideNumbers: number[] = [];
    for (let j = 0; j < chunk.length; j++) {
      const slideNum = i + j + 1;
      slideNumbers.push(slideNum);
      const col = j % 2;
      const row = Math.floor(j / 2);
      const x = col * cellW;
      const y = row * cellH;
      const img = await canvasMod.loadImage(chunk[j]);
      ctx.drawImage(img, x + 4, y + 4, cellW - 8, cellH - 8);

      // Crisp quadrant label so Vision model reports accurate 1-based slideIndex
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(x + 10, y + 10, 92, 26);
      ctx.fillStyle = "#F8FAFC";
      ctx.font = "bold 14px sans-serif";
      ctx.fillText(`Slide ${slideNum}`, x + 18, y + 28);
    }

    sheets.push({
      sheetIndex: sheets.length + 1,
      slideNumbers,
      buffer: canvas.toBuffer("image/png"),
    });
  }

  return sheets;
}

function parseVisionReviewJson(raw: string): { pass: boolean; issues: SlideVisualIssue[] } {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i, "$1").trim();
  const parsed = JSON.parse(cleaned) as { pass?: unknown; issues?: unknown };
  const issues = Array.isArray(parsed.issues)
    ? parsed.issues
        .filter((it): it is { slideIndex: number; issue: string } =>
          Boolean(it && typeof it === "object" && typeof (it as any).slideIndex === "number" && typeof (it as any).issue === "string"),
        )
        .map((it) => ({ slideIndex: it.slideIndex, issue: it.issue.trim() }))
        .filter((it) => it.issue.length > 0)
    : [];
  const pass = typeof parsed.pass === "boolean" ? parsed.pass && issues.length === 0 : issues.length === 0;
  return { pass, issues };
}

/**
 * Inspect 2x2 contact sheets using the configured Vision model.
 * Gracefully skips if no Vision-capable model is configured.
 */
export async function reviewDeckWithVision(
  runId: string,
  gateway: ModelGateway | undefined,
  contactSheets: ContactSheet[],
): Promise<SlideVisionReviewResult> {
  if (contactSheets.length === 0) {
    return { skipped: true, reason: "no_rendered_slides", pass: true, issues: [] };
  }
  if (!gateway) {
    return { skipped: true, reason: "no_gateway", pass: true, issues: [] };
  }

  const visionModel = getUsableConfiguredModels(gateway).find(
    (m) => m.enabled && (m.capabilities.includes("image-input") || m.taskTypes?.includes("vision")),
  );
  if (!visionModel) {
    return { skipped: true, reason: "no_vision_model", pass: true, issues: [] };
  }

  const allIssues: SlideVisualIssue[] = [];
  for (const sheet of contactSheets) {
    const tmpRel = writeRunFile(
      runId,
      "intermediate",
      `vision-sheet-${sheet.sheetIndex}-${randomUUID()}.png`,
      sheet.buffer,
      true,
    );
    const res = await gateway.execute({
      requestId: randomUUID(),
      runId,
      taskType: "vision",
      modelId: visionModel.id,
      responseFormat: "vision-result",
      inputMode: "typed-scan",
      timeoutMs: visionModel.requestTimeoutMs,
      maxTokens: 1024,
      temperature: 0,
      systemPrompt:
        "You are a presentation visual QA reviewer. Inspect the 2x2 slide contact sheet image. Each quadrant is labeled 'Slide N'. Check for: (1) text overflow, clipping, or overlapping elements; (2) illegible contrast or broken tables/charts; (3) severe layout imbalance where >60% of a content slide is dead empty space with tiny huddled text. Do NOT nitpick minor margins or valid title/section divider slides. Respond ONLY with compact JSON: {\"pass\": boolean, \"issues\": [{\"slideIndex\": number, \"issue\": string}]}. If all slides look clean, balanced, and legible, return {\"pass\": true, \"issues\": []}.",
      userPrompt: `Inspect slides ${sheet.slideNumbers.join(", ")} in this 2x2 contact sheet and report any visual layout defects.`,
      attachment: {
        attachmentId: randomUUID(),
        filename: `contact-sheet-${sheet.sheetIndex}.png`,
        mediaType: "image/png",
        sizeBytes: sheet.buffer.length,
        relativePath: tmpRel,
      },
    });

    if (!res.ok) continue;
    try {
      const r = res.value.result as any;
      const text = typeof r?.text === "string"
        ? r.text
        : typeof r?.sourceText === "string"
          ? r.sourceText
          : JSON.stringify(r);
      const parsed = parseVisionReviewJson(text);
      allIssues.push(...parsed.issues);
    } catch {
      // Malformed vision JSON does not fail the run; continue gracefully.
    }
  }

  return {
    pass: allIssues.length === 0,
    issues: allIssues,
  };
}
