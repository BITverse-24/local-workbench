import { z } from "zod";
import PptxGenJS from "pptxgenjs";

export const SLIDE_THEMES = {
  clean_light: {
    bg: "FFFFFF",
    surface: "F4F6F9",
    text: "1E293B",
    muted: "64748B",
    accent: "2563EB",
    accentText: "FFFFFF",
    tableHeaderBg: "1E3A8A",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "F8FAFC",
    border: "CBD5E1",
  },
  corporate_navy: {
    bg: "F8FAFC",
    surface: "E2E8F0",
    text: "0F172A",
    muted: "475569",
    accent: "0F3D7A",
    accentText: "FFFFFF",
    tableHeaderBg: "0F3D7A",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "EEF2F6",
    border: "94A3B8",
  },
  modern_dark: {
    bg: "0F172A",
    surface: "1E293B",
    text: "F8FAFC",
    muted: "94A3B8",
    accent: "38BDF8",
    accentText: "0F172A",
    tableHeaderBg: "0284C7",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "1E293B",
    border: "334155",
  },
  warm_editorial: {
    bg: "FAF7F2",
    surface: "F1ECE3",
    text: "292524",
    muted: "78716C",
    accent: "B45309",
    accentText: "FFFFFF",
    tableHeaderBg: "78350F",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "F5F0E6",
    border: "D6D3D1",
  },
} as const;

export type SlideThemeName = keyof typeof SLIDE_THEMES;

const TitleSlideSchema = z.object({
  layout: z.literal("title"),
  title: z.string().min(1).max(160),
  subtitle: z.string().max(260).optional(),
  footer: z.string().max(120).optional(),
  speakerNotes: z.string().max(2000).optional(),
});

const BulletsSlideSchema = z.object({
  layout: z.literal("bullets"),
  title: z.string().min(1).max(140),
  bullets: z.array(z.string().min(1).max(300)).min(1).max(16),
  callout: z.string().max(260).optional(),
  speakerNotes: z.string().max(2000).optional(),
});

const TwoColumnSlideSchema = z.object({
  layout: z.literal("two_column"),
  title: z.string().min(1).max(140),
  leftTitle: z.string().max(100).optional(),
  leftBullets: z.array(z.string().min(1).max(240)).min(1).max(10),
  rightTitle: z.string().max(100).optional(),
  rightBullets: z.array(z.string().min(1).max(240)).min(1).max(10),
  speakerNotes: z.string().max(2000).optional(),
});

const TableSlideSchema = z.object({
  layout: z.literal("table"),
  title: z.string().min(1).max(140),
  headers: z.array(z.string().min(1).max(80)).min(1).max(8),
  rows: z.array(z.array(z.string().max(160))).min(1).max(24),
  caption: z.string().max(220).optional(),
  speakerNotes: z.string().max(2000).optional(),
});

export const SlideSpecSchema = z.discriminatedUnion("layout", [
  TitleSlideSchema,
  BulletsSlideSchema,
  TwoColumnSlideSchema,
  TableSlideSchema,
]);

export const SlideDeckSpecSchema = z.object({
  title: z.string().min(1).max(180).default("Presentation"),
  theme: z.enum(["clean_light", "corporate_navy", "modern_dark", "warm_editorial"]).default("clean_light"),
  aspectRatio: z.enum(["16:9", "4:3"]).default("16:9"),
  slides: z.array(SlideSpecSchema).min(1).max(40),
});

export type SlideSpec = z.infer<typeof SlideSpecSchema>;
export type SlideDeckSpec = z.infer<typeof SlideDeckSpecSchema>;

const MAX_BULLETS_PER_SLIDE = 7;
const MAX_TABLE_ROWS_PER_SLIDE = 10;

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return match ? match[1].trim() : trimmed;
}

function normalizeSlideObject(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  const layoutRaw = String(out.layout ?? out.type ?? "bullets").toLowerCase().trim();
  if (["cover", "hero", "section", "title_slide"].includes(layoutRaw)) {
    out.layout = "title";
  } else if (["two-column", "two_col", "split", "comparison"].includes(layoutRaw)) {
    out.layout = "two_column";
  } else if (["bullet", "list", "content"].includes(layoutRaw)) {
    out.layout = "bullets";
  } else {
    out.layout = layoutRaw;
  }
  if (typeof out.notes === "string" && typeof out.speakerNotes !== "string") {
    out.speakerNotes = out.notes;
    delete out.notes;
  }
  if (out.layout === "bullets" && !Array.isArray(out.bullets)) {
    if (Array.isArray(out.points)) out.bullets = out.points;
    else if (Array.isArray(out.items)) out.bullets = out.items;
  }
  if (out.layout === "two_column") {
    const extractCol = (col: unknown): { title?: string; bullets?: string[] } => {
      if (Array.isArray(col)) return { bullets: col.map(String) };
      if (col && typeof col === "object") {
        const c = col as Record<string, unknown>;
        const b = Array.isArray(c.bullets) ? c.bullets : Array.isArray(c.items) ? c.items : Array.isArray(c.points) ? c.points : undefined;
        return {
          title: typeof c.title === "string" ? c.title : typeof c.heading === "string" ? c.heading : undefined,
          bullets: b?.map(String),
        };
      }
      return {};
    };
    if (!Array.isArray(out.leftBullets)) {
      const l = extractCol(out.left ?? out.leftColumn ?? out.left_column ?? (Array.isArray(out.columns) ? out.columns[0] : undefined));
      if (l.title && !out.leftTitle) out.leftTitle = l.title;
      if (l.bullets) out.leftBullets = l.bullets;
      else if (Array.isArray(out.left_bullets)) out.leftBullets = out.left_bullets;
    }
    if (!Array.isArray(out.rightBullets)) {
      const r = extractCol(out.right ?? out.rightColumn ?? out.right_column ?? (Array.isArray(out.columns) ? out.columns[1] : undefined));
      if (r.title && !out.rightTitle) out.rightTitle = r.title;
      if (r.bullets) out.rightBullets = r.bullets;
      else if (Array.isArray(out.right_bullets)) out.rightBullets = out.right_bullets;
    }
  }
  if (out.layout === "table" && Array.isArray(out.rows)) {
    out.rows = out.rows.map((r) =>
      Array.isArray(r) ? r.map((cell) => String(cell ?? "")) : [String(r ?? "")],
    );
  }
  return out;
}

/**
 * Parse and validate a Semantic Slide Spec JSON string or object into a normalized SlideDeckSpec.
 * Throws an Error with actionable validation details when invalid.
 */
export function parseSlideDeckSpec(rawInput: string | Record<string, unknown>, fallbackTitle = "Presentation"): SlideDeckSpec {
  let obj: unknown = rawInput;
  if (typeof rawInput === "string") {
    const cleaned = stripJsonFences(rawInput);
    try {
      obj = JSON.parse(cleaned);
    } catch (err) {
      throw new Error(
        `Invalid PPTX Slide Spec JSON: ${err instanceof Error ? err.message : String(err)}. ` +
        `Provide valid JSON matching { title, theme, aspectRatio, slides: [...] }.`,
      );
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error("PPTX Slide Spec must be a JSON object with a non-empty 'slides' array.");
  }
  const record = obj as Record<string, unknown>;
  const normalized = {
    title: typeof record.title === "string" && record.title.trim() ? record.title.trim() : fallbackTitle,
    theme: record.theme ?? "clean_light",
    aspectRatio: record.aspectRatio ?? "16:9",
    slides: Array.isArray(record.slides)
      ? record.slides.map((s) => (s && typeof s === "object" ? normalizeSlideObject(s as Record<string, unknown>) : s))
      : [],
  };
  const parsed = SlideDeckSpecSchema.safeParse(normalized);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ");
    throw new Error(`Invalid PPTX Slide Spec: ${issues}`);
  }
  return parsed.data;
}

/** Split dense bullets or oversized tables into continuation slides to avoid visual clipping. */
export function paginateSlideDeck(spec: SlideDeckSpec): { slides: SlideSpec[]; warnings: string[] } {
  const slides: SlideSpec[] = [];
  const warnings: string[] = [];

  for (const slide of spec.slides) {
    if (slide.layout === "bullets" && slide.bullets.length > MAX_BULLETS_PER_SLIDE) {
      warnings.push(`Split "${slide.title}" (${slide.bullets.length} bullets) across continuation slides.`);
      for (let i = 0; i < slide.bullets.length; i += MAX_BULLETS_PER_SLIDE) {
        const chunk = slide.bullets.slice(i, i + MAX_BULLETS_PER_SLIDE);
        slides.push({
          ...slide,
          title: i === 0 ? slide.title : `${slide.title} (cont.)`,
          bullets: chunk,
          callout: i === 0 ? slide.callout : undefined,
          speakerNotes: i === 0 ? slide.speakerNotes : undefined,
        });
      }
      continue;
    }

    if (slide.layout === "table" && slide.rows.length > MAX_TABLE_ROWS_PER_SLIDE) {
      warnings.push(`Split table "${slide.title}" (${slide.rows.length} rows) across continuation slides.`);
      for (let i = 0; i < slide.rows.length; i += MAX_TABLE_ROWS_PER_SLIDE) {
        const chunk = slide.rows.slice(i, i + MAX_TABLE_ROWS_PER_SLIDE);
        slides.push({
          ...slide,
          title: i === 0 ? slide.title : `${slide.title} (cont.)`,
          rows: chunk,
          caption: i === 0 ? slide.caption : undefined,
          speakerNotes: i === 0 ? slide.speakerNotes : undefined,
        });
      }
      continue;
    }

    slides.push(slide);
  }

  return { slides, warnings };
}

/** Compile a validated SlideDeckSpec into a native editable .pptx Buffer via PptxGenJS. */
export async function buildPptxBuffer(
  spec: SlideDeckSpec,
): Promise<{ buffer: Buffer; slideCount: number; warnings: string[] }> {
  const PptxCtor = ((PptxGenJS as unknown as { default?: new () => InstanceType<typeof PptxGenJS.default> }).default ?? PptxGenJS) as unknown as new () => InstanceType<typeof PptxGenJS.default>;
  const pptx = new PptxCtor();
  pptx.title = spec.title;
  pptx.layout = spec.aspectRatio === "4:3" ? "LAYOUT_4x3" : "LAYOUT_WIDE";

  const width = spec.aspectRatio === "4:3" ? 10 : 13.333;
  const height = 7.5;
  const marginX = 0.7;
  const contentW = width - marginX * 2;
  const palette = SLIDE_THEMES[spec.theme];

  const { slides, warnings } = paginateSlideDeck(spec);

  slides.forEach((slideSpec, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: palette.bg };

    if (slideSpec.speakerNotes) {
      slide.addNotes(slideSpec.speakerNotes);
    }

    if (slideSpec.layout === "title") {
      // Accent bar on the left
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 0.35,
        h: height,
        fill: { color: palette.accent },
        line: { color: palette.accent, width: 0 },
      });

      slide.addText(slideSpec.title, {
        x: 0.9,
        y: 2.1,
        w: width - 1.6,
        h: 1.8,
        fontSize: 36,
        bold: true,
        fontFace: "Calibri",
        color: palette.text,
        valign: "middle",
        wrap: true,
      });

      if (slideSpec.subtitle) {
        slide.addText(slideSpec.subtitle, {
          x: 0.9,
          y: 4.0,
          w: width - 1.6,
          h: 1.1,
          fontSize: 18,
          fontFace: "Calibri",
          color: palette.muted,
          valign: "top",
          wrap: true,
        });
      }

      if (slideSpec.footer) {
        slide.addText(slideSpec.footer, {
          x: 0.9,
          y: height - 0.7,
          w: width - 1.6,
          h: 0.4,
          fontSize: 11,
          fontFace: "Calibri",
          color: palette.muted,
        });
      }
      return;
    }

    // Header bar & title for content slides
    slide.addShape(pptx.ShapeType.rect, {
      x: marginX,
      y: 0.45,
      w: 0.12,
      h: 0.55,
      fill: { color: palette.accent },
      line: { color: palette.accent, width: 0 },
    });

    slide.addText(slideSpec.title, {
      x: marginX + 0.24,
      y: 0.4,
      w: contentW - 0.24,
      h: 0.65,
      fontSize: 24,
      bold: true,
      fontFace: "Calibri",
      color: palette.text,
      valign: "middle",
      wrap: true,
    });

    // Subtle divider line
    slide.addShape(pptx.ShapeType.line, {
      x: marginX,
      y: 1.15,
      w: contentW,
      h: 0,
      line: { color: palette.border, width: 1 },
    });

    if (slideSpec.layout === "bullets") {
      const bodyH = slideSpec.callout ? 4.4 : 5.4;
      const bulletRuns = slideSpec.bullets.map((b) => ({
        text: b,
        options: {
          bullet: { indent: 18 },
          fontSize: 16,
          fontFace: "Calibri",
          color: palette.text,
          breakLine: true,
          paraSpaceAfter: 10,
        },
      }));
      slide.addText(bulletRuns, {
        x: marginX,
        y: 1.4,
        w: contentW,
        h: bodyH,
        valign: "top",
        wrap: true,
      });

      if (slideSpec.callout) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: marginX,
          y: 5.95,
          w: contentW,
          h: 0.85,
          fill: { color: palette.surface },
          line: { color: palette.accent, width: 1.5 },
        });
        slide.addText(slideSpec.callout, {
          x: marginX + 0.2,
          y: 6.02,
          w: contentW - 0.4,
          h: 0.72,
          fontSize: 13,
          bold: true,
          fontFace: "Calibri",
          color: palette.accent,
          valign: "middle",
          wrap: true,
        });
      }
    } else if (slideSpec.layout === "two_column") {
      const colGap = 0.45;
      const colW = (contentW - colGap) / 2;

      const renderColumn = (
        x: number,
        colTitle: string | undefined,
        bullets: string[],
      ) => {
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y: 1.4,
          w: colW,
          h: 5.35,
          fill: { color: palette.surface },
          line: { color: palette.border, width: 0.75 },
        });
        let textY = 1.6;
        if (colTitle) {
          slide.addText(colTitle, {
            x: x + 0.25,
            y: textY,
            w: colW - 0.5,
            h: 0.45,
            fontSize: 16,
            bold: true,
            fontFace: "Calibri",
            color: palette.accent,
            wrap: true,
          });
          textY += 0.55;
        }
        const runs = bullets.map((b) => ({
          text: b,
          options: {
            bullet: { indent: 14 },
            fontSize: 14,
            fontFace: "Calibri",
            color: palette.text,
            breakLine: true,
            paraSpaceAfter: 8,
          },
        }));
        slide.addText(runs, {
          x: x + 0.25,
          y: textY,
          w: colW - 0.5,
          h: 6.55 - textY,
          valign: "top",
          wrap: true,
        });
      };

      renderColumn(marginX, slideSpec.leftTitle, slideSpec.leftBullets);
      renderColumn(marginX + colW + colGap, slideSpec.rightTitle, slideSpec.rightBullets);
    } else if (slideSpec.layout === "table") {
      const colCount = slideSpec.headers.length;
      const headerRow = slideSpec.headers.map((h) => ({
        text: h,
        options: {
          bold: true,
          fontSize: 12,
          color: palette.tableHeaderText,
          fill: { color: palette.tableHeaderBg },
          align: "left" as const,
          valign: "middle" as const,
        },
      }));
      const dataRows = slideSpec.rows.map((row, rIdx) => {
        const padded = Array.from({ length: colCount }, (_, cIdx) => row[cIdx] ?? "");
        const rowBg = rIdx % 2 === 1 ? palette.tableRowAlt : palette.bg;
        return padded.map((cell) => ({
          text: cell,
          options: {
            fontSize: 11,
            color: palette.text,
            fill: { color: rowBg },
            align: "left" as const,
            valign: "middle" as const,
          },
        }));
      });

      const tableH = slideSpec.caption ? 4.8 : 5.3;
      slide.addTable([headerRow, ...dataRows], {
        x: marginX,
        y: 1.4,
        w: contentW,
        h: Math.min(tableH, 0.45 * (dataRows.length + 1)),
        border: { type: "solid", pt: 0.75, color: palette.border },
        fontFace: "Calibri",
        margin: [6, 8, 6, 8],
        autoPage: false,
      });

      if (slideSpec.caption) {
        slide.addText(slideSpec.caption, {
          x: marginX,
          y: 6.35,
          w: contentW,
          h: 0.4,
          fontSize: 11,
          italic: true,
          fontFace: "Calibri",
          color: palette.muted,
          wrap: true,
        });
      }
    }

    // Slide number footer
    slide.addText(`${idx + 1} / ${slides.length}`, {
      x: width - marginX - 1.0,
      y: height - 0.45,
      w: 1.0,
      h: 0.3,
      fontSize: 10,
      fontFace: "Calibri",
      color: palette.muted,
      align: "right",
    });
  });

  const out = (await pptx.write({ outputType: "nodebuffer" })) as Buffer | Uint8Array;
  return {
    buffer: Buffer.isBuffer(out) ? out : Buffer.from(out),
    slideCount: slides.length,
    warnings,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Render a SlideDeckSpec into a self-contained CSS-paged HTML document matching
 * the exact theme and layout geometry for Chromium PNG preview / fallback rasterization.
 */
export function renderSlideSpecToHtml(spec: SlideDeckSpec): string {
  const palette = SLIDE_THEMES[spec.theme];
  const { slides } = paginateSlideDeck(spec);
  const wPx = spec.aspectRatio === "4:3" ? 960 : 1280;
  const hPx = 720;

  const sections = slides
    .map((s, idx) => {
      if (s.layout === "title") {
        return `<section class="slide slide-title">
          <div class="accent-bar"></div>
          <div class="title-wrap">
            <h1>${escapeHtml(s.title)}</h1>
            ${s.subtitle ? `<p class="subtitle">${escapeHtml(s.subtitle)}</p>` : ""}
          </div>
          ${s.footer ? `<div class="title-footer">${escapeHtml(s.footer)}</div>` : ""}
        </section>`;
      }
      let body = "";
      if (s.layout === "bullets") {
        body = `<ul class="bullets">${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
          ${s.callout ? `<div class="callout">${escapeHtml(s.callout)}</div>` : ""}`;
      } else if (s.layout === "two_column") {
        body = `<div class="two-col">
          <div class="col-card">${s.leftTitle ? `<h3>${escapeHtml(s.leftTitle)}</h3>` : ""}<ul>${s.leftBullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul></div>
          <div class="col-card">${s.rightTitle ? `<h3>${escapeHtml(s.rightTitle)}</h3>` : ""}<ul>${s.rightBullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul></div>
        </div>`;
      } else if (s.layout === "table") {
        const thead = `<thead><tr>${s.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>`;
        const tbody = `<tbody>${s.rows.map((r) => `<tr>${s.headers.map((_, ci) => `<td>${escapeHtml(r[ci] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>`;
        body = `<table class="data-table">${thead}${tbody}</table>
          ${s.caption ? `<p class="caption">${escapeHtml(s.caption)}</p>` : ""}`;
      }
      return `<section class="slide">
        <header class="slide-header"><span class="hdr-bar"></span><h2>${escapeHtml(s.title)}</h2></header>
        <div class="slide-body">${body}</div>
        <footer class="slide-num">${idx + 1} / ${slides.length}</footer>
      </section>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(spec.title)}</title>
<style>
  @page { size: ${wPx}px ${hPx}px; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Calibri, sans-serif; background: #${palette.bg}; color: #${palette.text}; }
  .slide { position: relative; width: ${wPx}px; height: ${hPx}px; padding: 38px 64px; background: #${palette.bg}; overflow: hidden; page-break-after: always; display: flex; flex-direction: column; }
  .slide-title { justify-content: center; padding-left: 88px; }
  .accent-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 32px; background: #${palette.accent}; }
  .slide-title h1 { font-size: 46px; line-height: 1.18; font-weight: 700; margin-bottom: 18px; }
  .subtitle { font-size: 22px; color: #${palette.muted}; line-height: 1.4; }
  .title-footer { position: absolute; bottom: 28px; left: 88px; font-size: 14px; color: #${palette.muted}; }
  .slide-header { display: flex; align-items: center; gap: 14px; padding-bottom: 14px; border-bottom: 1px solid #${palette.border}; margin-bottom: 24px; }
  .hdr-bar { width: 10px; height: 34px; background: #${palette.accent}; flex-shrink: 0; }
  .slide-header h2 { font-size: 30px; font-weight: 700; }
  .slide-body { flex: 1; display: flex; flex-direction: column; justify-content: flex-start; gap: 18px; }
  .bullets { padding-left: 28px; display: flex; flex-direction: column; gap: 14px; font-size: 20px; line-height: 1.4; }
  .callout { margin-top: auto; padding: 16px 20px; background: #${palette.surface}; border: 2px solid #${palette.accent}; border-radius: 8px; color: #${palette.accent}; font-weight: 700; font-size: 17px; }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; flex: 1; }
  .col-card { background: #${palette.surface}; border: 1px solid #${palette.border}; border-radius: 8px; padding: 20px 24px; }
  .col-card h3 { font-size: 20px; color: #${palette.accent}; margin-bottom: 12px; }
  .col-card ul { padding-left: 22px; display: flex; flex-direction: column; gap: 10px; font-size: 17px; line-height: 1.38; }
  .data-table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .data-table th { background: #${palette.tableHeaderBg}; color: #${palette.tableHeaderText}; text-align: left; padding: 10px 12px; border: 1px solid #${palette.border}; }
  .data-table td { padding: 9px 12px; border: 1px solid #${palette.border}; }
  .data-table tbody tr:nth-child(even) { background: #${palette.tableRowAlt}; }
  .caption { font-size: 14px; font-style: italic; color: #${palette.muted}; margin-top: 8px; }
  .slide-num { position: absolute; right: 64px; bottom: 20px; font-size: 13px; color: #${palette.muted}; }
</style>
</head>
<body>${sections}</body>
</html>`;
}
