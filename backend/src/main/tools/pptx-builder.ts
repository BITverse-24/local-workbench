import { z } from "zod";
import PptxGenJS from "pptxgenjs";

export interface SlideThemePalette {
  titleBg: string;
  titleText: string;
  titleMuted: string;
  titleAccent: string;
  titleAccentAlt: string;
  bg: string;
  cardBg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  tableRowAlt: string;
  border: string;
  positive: string;
  negative: string;
  chartColors: readonly string[];
  headingFont: string;
  bodyFont: string;
}

export const SLIDE_THEMES: Record<
  "clean_light" | "corporate_navy" | "modern_dark" | "warm_editorial" | "executive_slate" | "emerald_modern",
  SlideThemePalette
> = {
  clean_light: {
    titleBg: "0F172A",
    titleText: "F8FAFC",
    titleMuted: "94A3B8",
    titleAccent: "38BDF8",
    titleAccentAlt: "2563EB",
    bg: "F8FAFC",
    cardBg: "FFFFFF",
    surface: "EFF6FF",
    text: "0F172A",
    muted: "64748B",
    accent: "2563EB",
    accentSoft: "DBEAFE",
    accentText: "FFFFFF",
    tableHeaderBg: "1E3A8A",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "F1F5F9",
    border: "CBD5E1",
    positive: "059669",
    negative: "DC2626",
    chartColors: ["2563EB", "0EA5E9", "10B981", "F59E0B", "6366F1"],
    headingFont: "Segoe UI",
    bodyFont: "Calibri",
  },
  corporate_navy: {
    titleBg: "0A2540",
    titleText: "FFFFFF",
    titleMuted: "93C5FD",
    titleAccent: "38BDF8",
    titleAccentAlt: "1D4ED8",
    bg: "F4F7FB",
    cardBg: "FFFFFF",
    surface: "E2E8F0",
    text: "0F172A",
    muted: "475569",
    accent: "0F3D7A",
    accentSoft: "DBEAFE",
    accentText: "FFFFFF",
    tableHeaderBg: "0F3D7A",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "EEF2F7",
    border: "CBD5E1",
    positive: "047857",
    negative: "B91C1C",
    chartColors: ["0F3D7A", "0284C7", "0D9488", "D97706", "4F46E5"],
    headingFont: "Segoe UI",
    bodyFont: "Calibri",
  },
  modern_dark: {
    titleBg: "090D16",
    titleText: "F8FAFC",
    titleMuted: "94A3B8",
    titleAccent: "38BDF8",
    titleAccentAlt: "818CF8",
    bg: "0F172A",
    cardBg: "1E293B",
    surface: "172554",
    text: "F8FAFC",
    muted: "94A3B8",
    accent: "38BDF8",
    accentSoft: "1E3A5F",
    accentText: "0F172A",
    tableHeaderBg: "0284C7",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "162032",
    border: "334155",
    positive: "34D399",
    negative: "F87171",
    chartColors: ["38BDF8", "818CF8", "34D399", "FBBF24", "F472B6"],
    headingFont: "Segoe UI",
    bodyFont: "Calibri",
  },
  warm_editorial: {
    titleBg: "29201B",
    titleText: "FAF7F2",
    titleMuted: "D6CFC7",
    titleAccent: "D97706",
    titleAccentAlt: "B45309",
    bg: "FAF7F2",
    cardBg: "FFFFFF",
    surface: "F3ECE1",
    text: "292524",
    muted: "78716C",
    accent: "B45309",
    accentSoft: "FEF3C7",
    accentText: "FFFFFF",
    tableHeaderBg: "78350F",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "F5EFE6",
    border: "E2D9CE",
    positive: "15803D",
    negative: "B91C1C",
    chartColors: ["B45309", "0F766E", "D97706", "57534E", "9A3412"],
    headingFont: "Georgia",
    bodyFont: "Calibri",
  },
  executive_slate: {
    titleBg: "111827",
    titleText: "F9FAFB",
    titleMuted: "9CA3AF",
    titleAccent: "6366F1",
    titleAccentAlt: "4F46E5",
    bg: "F9FAFB",
    cardBg: "FFFFFF",
    surface: "EEF2FF",
    text: "111827",
    muted: "4B5563",
    accent: "4F46E5",
    accentSoft: "E0E7FF",
    accentText: "FFFFFF",
    tableHeaderBg: "1F2937",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "F3F4F6",
    border: "D1D5DB",
    positive: "059669",
    negative: "DC2626",
    chartColors: ["4F46E5", "0EA5E9", "10B981", "F59E0B", "EC4899"],
    headingFont: "Segoe UI",
    bodyFont: "Calibri",
  },
  emerald_modern: {
    titleBg: "06281E",
    titleText: "F8FAFC",
    titleMuted: "A7F3D0",
    titleAccent: "10B981",
    titleAccentAlt: "059669",
    bg: "F4FBF8",
    cardBg: "FFFFFF",
    surface: "ECFDF5",
    text: "064E3B",
    muted: "475569",
    accent: "059669",
    accentSoft: "D1FAE5",
    accentText: "FFFFFF",
    tableHeaderBg: "065F46",
    tableHeaderText: "FFFFFF",
    tableRowAlt: "ECFDF5",
    border: "A7F3D0",
    positive: "059669",
    negative: "DC2626",
    chartColors: ["059669", "0284C7", "D97706", "0D9488", "6366F1"],
    headingFont: "Segoe UI",
    bodyFont: "Calibri",
  },
};

export type SlideThemeName = keyof typeof SLIDE_THEMES;

const TitleSlideSchema = z.object({
  layout: z.literal("title"),
  kicker: z.string().max(60).optional(),
  title: z.string().min(1).max(160),
  subtitle: z.string().max(260).optional(),
  footer: z.string().max(120).optional(),
  speakerNotes: z.string().max(2000).optional(),
});

const BulletsSlideSchema = z.object({
  layout: z.literal("bullets"),
  kicker: z.string().max(60).optional(),
  title: z.string().min(1).max(140),
  bullets: z.array(z.string().min(1).max(300)).min(1).max(16),
  callout: z.string().max(260).optional(),
  speakerNotes: z.string().max(2000).optional(),
});

const TwoColumnSlideSchema = z.object({
  layout: z.literal("two_column"),
  kicker: z.string().max(60).optional(),
  title: z.string().min(1).max(140),
  leftTitle: z.string().max(100).optional(),
  leftBullets: z.array(z.string().min(1).max(240)).min(1).max(10),
  rightTitle: z.string().max(100).optional(),
  rightBullets: z.array(z.string().min(1).max(240)).min(1).max(10),
  speakerNotes: z.string().max(2000).optional(),
});

const TableSlideSchema = z.object({
  layout: z.literal("table"),
  kicker: z.string().max(60).optional(),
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
  theme: z
    .enum([
      "clean_light",
      "corporate_navy",
      "modern_dark",
      "warm_editorial",
      "executive_slate",
      "emerald_modern",
    ])
    .default("clean_light"),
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

function normalizeThemeName(raw: unknown): SlideThemeName {
  const s = String(raw ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (s in SLIDE_THEMES) return s as SlideThemeName;
  if (s.includes("dark") || s.includes("night") || s.includes("midnight")) return "modern_dark";
  if (s.includes("navy") || s.includes("corp") || s.includes("blue")) return "corporate_navy";
  if (s.includes("warm") || s.includes("editorial") || s.includes("cream") || s.includes("amber")) return "warm_editorial";
  if (s.includes("slate") || s.includes("indigo") || s.includes("exec")) return "executive_slate";
  if (s.includes("emerald") || s.includes("green") || s.includes("forest")) return "emerald_modern";
  return "clean_light";
}

/** Split `"Lead-in: detail"` or `"**Lead-in** — detail"` into a bold lead-in phrase and body. */
export function splitLeadIn(raw: string): { leadIn?: string; body: string } {
  const cleaned = raw.trim();
  const mdMatch = cleaned.match(/^\*\*([^*]{2,60})\*\*\s*(?:[:\-–—]\s*)?([\s\S]+)$/);
  if (mdMatch) {
    return { leadIn: mdMatch[1].trim(), body: mdMatch[2].trim() };
  }
  const plainMatch = cleaned.match(/^([^:–—\n]{2,55})(?::| — | – )\s+([\s\S]+)$/);
  if (plainMatch) {
    const candidate = plainMatch[1].trim();
    const rest = plainMatch[2].trim();
    // Avoid splitting URLs like https://...
    if (!/^https?$/i.test(candidate) && rest.length > 0) {
      return { leadIn: candidate, body: rest };
    }
  }
  return { body: cleaned };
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
    theme: normalizeThemeName(record.theme),
    aspectRatio: record.aspectRatio === "4:3" ? "4:3" : "16:9",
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

function buildBulletTextItems(
  bullets: string[],
  palette: SlideThemePalette,
  fontSize: number,
  paraSpaceAfter: number,
  indent: number,
  useBullet: boolean,
): Array<{ text: string; options: Record<string, unknown> }> {
  const runs: Array<{ text: string; options: Record<string, unknown> }> = [];
  for (const raw of bullets) {
    const { leadIn, body } = splitLeadIn(raw);
    if (leadIn) {
      runs.push({
        text: `${leadIn}: `,
        options: {
          ...(useBullet ? { bullet: { indent } } : {}),
          bold: true,
          fontSize,
          fontFace: palette.bodyFont,
          color: palette.accent,
        },
      });
      runs.push({
        text: body,
        options: {
          bold: false,
          fontSize,
          fontFace: palette.bodyFont,
          color: palette.text,
          breakLine: true,
          paraSpaceAfter,
        },
      });
    } else {
      runs.push({
        text: body,
        options: {
          ...(useBullet ? { bullet: { indent } } : {}),
          fontSize,
          fontFace: palette.bodyFont,
          color: palette.text,
          breakLine: true,
          paraSpaceAfter,
        },
      });
    }
  }
  return runs;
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

    if (slideSpec.speakerNotes) {
      slide.addNotes(slideSpec.speakerNotes);
    }

    if (slideSpec.layout === "title") {
      slide.background = { color: palette.titleBg };

      // Left vertical accent stripe
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 0.38,
        h: height,
        fill: { color: palette.titleAccent },
        line: { color: palette.titleAccent, width: 0 },
      });

      // Right-edge geometric accent blocks for balanced hero composition
      slide.addShape(pptx.ShapeType.rect, {
        x: width - 1.35,
        y: 0,
        w: 1.35,
        h: height,
        fill: { color: palette.titleAccentAlt, transparency: 82 },
        line: { width: 0 },
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: width - 0.55,
        y: 1.2,
        w: 0.55,
        h: 5.1,
        fill: { color: palette.titleAccent, transparency: 65 },
        line: { width: 0 },
      });

      let titleY = 2.05;
      if (slideSpec.kicker) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.95,
          y: 1.55,
          w: Math.min(4.6, Math.max(1.8, slideSpec.kicker.length * 0.13 + 0.55)),
          h: 0.36,
          fill: { color: palette.titleAccent, transparency: 80 },
          line: { color: palette.titleAccent, width: 1 },
        });
        slide.addText(slideSpec.kicker.toUpperCase(), {
          x: 1.05,
          y: 1.55,
          w: Math.min(4.4, Math.max(1.6, slideSpec.kicker.length * 0.13 + 0.35)),
          h: 0.36,
          fontSize: 10,
          bold: true,
          charSpacing: 1.5,
          fontFace: palette.headingFont,
          color: palette.titleAccent,
          valign: "middle",
        });
        titleY = 2.15;
      }

      slide.addText(slideSpec.title, {
        x: 0.95,
        y: titleY,
        w: width - 2.6,
        h: 1.9,
        fontSize: 40,
        bold: true,
        fontFace: palette.headingFont,
        color: palette.titleText,
        valign: "middle",
        wrap: true,
      });

      // Subtle accent rule below title
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.95,
        y: titleY + 1.98,
        w: 1.4,
        h: 0.06,
        fill: { color: palette.titleAccent },
        line: { width: 0 },
      });

      if (slideSpec.subtitle) {
        slide.addText(slideSpec.subtitle, {
          x: 0.95,
          y: titleY + 2.22,
          w: width - 2.7,
          h: 1.15,
          fontSize: 19,
          fontFace: palette.bodyFont,
          color: palette.titleMuted,
          valign: "top",
          wrap: true,
        });
      }

      if (slideSpec.footer) {
        slide.addText(slideSpec.footer, {
          x: 0.95,
          y: height - 0.72,
          w: width - 2.5,
          h: 0.4,
          fontSize: 11,
          fontFace: palette.bodyFont,
          color: palette.titleMuted,
        });
      }
      return;
    }

    slide.background = { color: palette.bg };

    // Top thin accent bar across the canvas
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: width,
      h: 0.06,
      fill: { color: palette.accent },
      line: { width: 0 },
    });

    // Header chrome
    if (slideSpec.kicker) {
      slide.addText(slideSpec.kicker.toUpperCase(), {
        x: marginX + 0.24,
        y: 0.22,
        w: contentW - 0.24,
        h: 0.24,
        fontSize: 9.5,
        bold: true,
        charSpacing: 1.4,
        fontFace: palette.headingFont,
        color: palette.accent,
        valign: "middle",
      });
    }

    slide.addShape(pptx.ShapeType.rect, {
      x: marginX,
      y: slideSpec.kicker ? 0.3 : 0.36,
      w: 0.1,
      h: slideSpec.kicker ? 0.68 : 0.56,
      fill: { color: palette.accent },
      line: { width: 0 },
    });

    slide.addText(slideSpec.title, {
      x: marginX + 0.24,
      y: slideSpec.kicker ? 0.42 : 0.32,
      w: contentW - 0.24,
      h: 0.62,
      fontSize: 24,
      bold: true,
      fontFace: palette.headingFont,
      color: palette.text,
      valign: "middle",
      wrap: true,
    });

    // Subtle divider line
    slide.addShape(pptx.ShapeType.line, {
      x: marginX,
      y: 1.12,
      w: contentW,
      h: 0,
      line: { color: palette.border, width: 1 },
    });

    if (slideSpec.layout === "bullets") {
      const count = slideSpec.bullets.length;
      const avgLen = slideSpec.bullets.reduce((sum, b) => sum + b.length, 0) / Math.max(count, 1);
      const bottomLimit = slideSpec.callout ? 5.78 : 6.72;
      const availH = bottomLimit - 1.32;

      if (count <= 4 && avgLen <= 145) {
        // Render balanced horizontal insight cards so short decks fill the widescreen canvas
        const gap = 0.18;
        const cardH = Math.min(1.38, (availH - gap * (count - 1)) / count);
        const totalBlockH = cardH * count + gap * (count - 1);
        const startY = 1.32 + Math.max(0, (availH - totalBlockH) / 2) * 0.45;
        const fontSize = count <= 3 ? 17.5 : 16;

        slideSpec.bullets.forEach((bullet, bIdx) => {
          const y = startY + bIdx * (cardH + gap);
          slide.addShape(pptx.ShapeType.roundRect, {
            x: marginX,
            y,
            w: contentW,
            h: cardH,
            fill: { color: palette.cardBg },
            line: { color: palette.border, width: 0.75 },
          });
          slide.addShape(pptx.ShapeType.rect, {
            x: marginX,
            y,
            w: 0.1,
            h: cardH,
            fill: { color: palette.accent },
            line: { width: 0 },
          });
          const runs = buildBulletTextItems([bullet], palette, fontSize, 0, 0, false);
          slide.addText(runs as any, {
            x: marginX + 0.3,
            y: y + 0.06,
            w: contentW - 0.52,
            h: cardH - 0.12,
            valign: "middle",
            wrap: true,
          });
        });
      } else {
        const fontSize = count <= 4 ? 17 : count === 5 ? 16 : 14.5;
        const paraSpaceAfter = count <= 4 ? 14 : count === 5 ? 11 : 8;
        slide.addShape(pptx.ShapeType.roundRect, {
          x: marginX,
          y: 1.32,
          w: contentW,
          h: availH,
          fill: { color: palette.cardBg },
          line: { color: palette.border, width: 0.75 },
        });
        const bulletRuns = buildBulletTextItems(slideSpec.bullets, palette, fontSize, paraSpaceAfter, 16, true);
        slide.addText(bulletRuns as any, {
          x: marginX + 0.32,
          y: 1.5,
          w: contentW - 0.64,
          h: availH - 0.34,
          valign: "top",
          wrap: true,
        });
      }

      if (slideSpec.callout) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: marginX,
          y: 5.96,
          w: contentW,
          h: 0.76,
          fill: { color: palette.accentSoft },
          line: { color: palette.accent, width: 1.25 },
        });
        slide.addText(slideSpec.callout, {
          x: marginX + 0.24,
          y: 6.0,
          w: contentW - 0.48,
          h: 0.68,
          fontSize: 13.5,
          bold: true,
          fontFace: palette.bodyFont,
          color: palette.accent,
          valign: "middle",
          wrap: true,
        });
      }
    } else if (slideSpec.layout === "two_column") {
      const colGap = 0.42;
      const colW = (contentW - colGap) / 2;

      const renderColumn = (
        x: number,
        colTitle: string | undefined,
        bullets: string[],
        accentColor: string,
      ) => {
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y: 1.34,
          w: colW,
          h: 5.38,
          fill: { color: palette.cardBg },
          line: { color: palette.border, width: 0.75 },
        });
        // Top accent stripe on card
        slide.addShape(pptx.ShapeType.rect, {
          x,
          y: 1.34,
          w: colW,
          h: 0.08,
          fill: { color: accentColor },
          line: { width: 0 },
        });
        let textY = 1.6;
        if (colTitle) {
          slide.addText(colTitle, {
            x: x + 0.28,
            y: textY,
            w: colW - 0.56,
            h: 0.44,
            fontSize: 17,
            bold: true,
            fontFace: palette.headingFont,
            color: accentColor,
            wrap: true,
          });
          textY += 0.56;
        }
        const colFontSize = bullets.length <= 4 ? 15 : 13.5;
        const colSpace = bullets.length <= 4 ? 12 : 8;
        const runs = buildBulletTextItems(bullets, palette, colFontSize, colSpace, 14, true);
        slide.addText(runs as any, {
          x: x + 0.28,
          y: textY,
          w: colW - 0.56,
          h: 6.5 - textY,
          valign: "top",
          wrap: true,
        });
      };

      renderColumn(marginX, slideSpec.leftTitle, slideSpec.leftBullets, palette.accent);
      renderColumn(marginX + colW + colGap, slideSpec.rightTitle, slideSpec.rightBullets, palette.tableHeaderBg);
    } else if (slideSpec.layout === "table") {
      const colCount = slideSpec.headers.length;
      const rowCount = slideSpec.rows.length;
      const headerFontSize = colCount >= 6 ? 12 : 13.5;
      const cellFontSize = colCount >= 6 || rowCount >= 8 ? 11.5 : 12.5;
      const headerRow = slideSpec.headers.map((h) => ({
        text: h,
        options: {
          bold: true,
          fontSize: headerFontSize,
          color: palette.tableHeaderText,
          fill: { color: palette.tableHeaderBg },
          align: "left" as const,
          valign: "middle" as const,
        },
      }));
      const dataRows = slideSpec.rows.map((row, rIdx) => {
        const padded = Array.from({ length: colCount }, (_, cIdx) => row[cIdx] ?? "");
        const rowBg = rIdx % 2 === 1 ? palette.tableRowAlt : palette.cardBg;
        return padded.map((cell) => ({
          text: cell,
          options: {
            fontSize: cellFontSize,
            color: palette.text,
            fill: { color: rowBg },
            align: "left" as const,
            valign: "middle" as const,
          },
        }));
      });

      const maxTableH = slideSpec.caption ? 4.75 : 5.3;
      const rowStep = rowCount <= 5 ? 0.62 : 0.5;
      slide.addTable([headerRow, ...dataRows], {
        x: marginX,
        y: 1.36,
        w: contentW,
        h: Math.min(maxTableH, rowStep * (dataRows.length + 1)),
        border: { type: "solid", pt: 0.75, color: palette.border },
        fontFace: palette.bodyFont,
        margin: [7, 10, 7, 10],
        autoPage: false,
      });

      if (slideSpec.caption) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: marginX,
          y: 6.26,
          w: contentW,
          h: 0.46,
          fill: { color: palette.surface },
          line: { color: palette.border, width: 0.5 },
        });
        slide.addText(slideSpec.caption, {
          x: marginX + 0.18,
          y: 6.28,
          w: contentW - 0.36,
          h: 0.42,
          fontSize: 11.5,
          italic: true,
          fontFace: palette.bodyFont,
          color: palette.muted,
          valign: "middle",
          wrap: true,
        });
      }
    }

    // Subtle footer rule + deck title + slide number
    slide.addShape(pptx.ShapeType.line, {
      x: marginX,
      y: height - 0.5,
      w: contentW,
      h: 0,
      line: { color: palette.border, width: 0.5 },
    });
    slide.addText(spec.title, {
      x: marginX,
      y: height - 0.44,
      w: contentW - 1.4,
      h: 0.3,
      fontSize: 9.5,
      fontFace: palette.bodyFont,
      color: palette.muted,
      align: "left",
    });
    slide.addText(`${idx + 1} / ${slides.length}`, {
      x: width - marginX - 1.1,
      y: height - 0.44,
      w: 1.1,
      h: 0.3,
      fontSize: 10,
      bold: true,
      fontFace: palette.bodyFont,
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

function renderLeadInHtml(raw: string): string {
  const { leadIn, body } = splitLeadIn(raw);
  if (leadIn) {
    return `<strong class="lead-in">${escapeHtml(leadIn)}:</strong> ${escapeHtml(body)}`;
  }
  return escapeHtml(body);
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
          <div class="hero-geo-outer"></div>
          <div class="hero-geo-inner"></div>
          <div class="title-wrap">
            ${s.kicker ? `<div class="title-kicker">${escapeHtml(s.kicker.toUpperCase())}</div>` : ""}
            <h1>${escapeHtml(s.title)}</h1>
            <div class="title-rule"></div>
            ${s.subtitle ? `<p class="subtitle">${escapeHtml(s.subtitle)}</p>` : ""}
          </div>
          ${s.footer ? `<div class="title-footer">${escapeHtml(s.footer)}</div>` : ""}
        </section>`;
      }
      let body = "";
      if (s.layout === "bullets") {
        const avgLen = s.bullets.reduce((sum, b) => sum + b.length, 0) / Math.max(s.bullets.length, 1);
        if (s.bullets.length <= 4 && avgLen <= 145) {
          body = `<div class="bullet-cards">${s.bullets
            .map((b) => `<div class="bullet-card"><p>${renderLeadInHtml(b)}</p></div>`)
            .join("")}</div>
            ${s.callout ? `<div class="callout">${escapeHtml(s.callout)}</div>` : ""}`;
        } else {
          body = `<div class="bullet-panel"><ul class="bullets">${s.bullets
            .map((b) => `<li>${renderLeadInHtml(b)}</li>`)
            .join("")}</ul></div>
            ${s.callout ? `<div class="callout">${escapeHtml(s.callout)}</div>` : ""}`;
        }
      } else if (s.layout === "two_column") {
        body = `<div class="two-col">
          <div class="col-card col-left">${s.leftTitle ? `<h3>${escapeHtml(s.leftTitle)}</h3>` : ""}<ul>${s.leftBullets
            .map((b) => `<li>${renderLeadInHtml(b)}</li>`)
            .join("")}</ul></div>
          <div class="col-card col-right">${s.rightTitle ? `<h3>${escapeHtml(s.rightTitle)}</h3>` : ""}<ul>${s.rightBullets
            .map((b) => `<li>${renderLeadInHtml(b)}</li>`)
            .join("")}</ul></div>
        </div>`;
      } else if (s.layout === "table") {
        const thead = `<thead><tr>${s.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>`;
        const tbody = `<tbody>${s.rows
          .map((r) => `<tr>${s.headers.map((_, ci) => `<td>${escapeHtml(r[ci] ?? "")}</td>`).join("")}</tr>`)
          .join("")}</tbody>`;
        body = `<table class="data-table">${thead}${tbody}</table>
          ${s.caption ? `<div class="caption-pill">${escapeHtml(s.caption)}</div>` : ""}`;
      }
      return `<section class="slide">
        <div class="top-bar"></div>
        <header class="slide-header">
          <span class="hdr-bar"></span>
          <div class="hdr-text">
            ${s.kicker ? `<div class="hdr-kicker">${escapeHtml(s.kicker.toUpperCase())}</div>` : ""}
            <h2>${escapeHtml(s.title)}</h2>
          </div>
        </header>
        <div class="slide-body">${body}</div>
        <footer class="slide-footer">
          <span class="deck-name">${escapeHtml(spec.title)}</span>
          <span class="slide-num">${idx + 1} / ${slides.length}</span>
        </footer>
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
  body { font-family: -apple-system, BlinkMacSystemFont, "${palette.bodyFont}", sans-serif; background: #${palette.bg}; color: #${palette.text}; }
  .slide { position: relative; width: ${wPx}px; height: ${hPx}px; padding: 34px 66px 52px; background: #${palette.bg}; overflow: hidden; page-break-after: always; display: flex; flex-direction: column; }
  .top-bar { position: absolute; top: 0; left: 0; right: 0; height: 6px; background: #${palette.accent}; }
  .slide-title { justify-content: center; padding-left: 92px; padding-right: 180px; background: #${palette.titleBg}; color: #${palette.titleText}; }
  .accent-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 36px; background: #${palette.titleAccent}; }
  .hero-geo-outer { position: absolute; right: 0; top: 0; bottom: 0; width: 130px; background: #${palette.titleAccentAlt}; opacity: 0.18; }
  .hero-geo-inner { position: absolute; right: 0; top: 115px; bottom: 115px; width: 52px; background: #${palette.titleAccent}; opacity: 0.35; }
  .title-kicker { display: inline-block; padding: 6px 14px; border-radius: 6px; border: 1px solid #${palette.titleAccent}; background: rgba(56, 189, 248, 0.14); color: #${palette.titleAccent}; font-size: 13px; font-weight: 700; letter-spacing: 1.5px; margin-bottom: 18px; }
  .slide-title h1 { font-family: "${palette.headingFont}", -apple-system, sans-serif; font-size: 50px; line-height: 1.14; font-weight: 700; color: #${palette.titleText}; }
  .title-rule { width: 130px; height: 5px; background: #${palette.titleAccent}; margin: 20px 0 18px; border-radius: 3px; }
  .subtitle { font-size: 24px; color: #${palette.titleMuted}; line-height: 1.38; }
  .title-footer { position: absolute; bottom: 32px; left: 92px; font-size: 14px; color: #${palette.titleMuted}; }
  .slide-header { display: flex; align-items: center; gap: 14px; padding-bottom: 12px; border-bottom: 1px solid #${palette.border}; margin-bottom: 20px; }
  .hdr-bar { width: 10px; height: 42px; background: #${palette.accent}; flex-shrink: 0; border-radius: 2px; }
  .hdr-kicker { font-size: 12px; font-weight: 700; letter-spacing: 1.4px; color: #${palette.accent}; margin-bottom: 2px; }
  .slide-header h2 { font-family: "${palette.headingFont}", -apple-system, sans-serif; font-size: 30px; font-weight: 700; color: #${palette.text}; }
  .slide-body { flex: 1; display: flex; flex-direction: column; justify-content: flex-start; gap: 16px; min-height: 0; }
  .bullet-cards { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 16px; }
  .bullet-card { background: #${palette.cardBg}; border: 1px solid #${palette.border}; border-left: 9px solid #${palette.accent}; border-radius: 8px; padding: 18px 24px; font-size: 22px; line-height: 1.38; }
  .bullet-panel { flex: 1; background: #${palette.cardBg}; border: 1px solid #${palette.border}; border-radius: 8px; padding: 22px 28px; }
  .bullets { padding-left: 26px; display: flex; flex-direction: column; gap: 14px; font-size: 20px; line-height: 1.4; }
  .lead-in { color: #${palette.accent}; font-weight: 700; }
  .callout { margin-top: auto; padding: 14px 20px; background: #${palette.accentSoft}; border: 1.5px solid #${palette.accent}; border-radius: 8px; color: #${palette.accent}; font-weight: 700; font-size: 17px; }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; flex: 1; }
  .col-card { background: #${palette.cardBg}; border: 1px solid #${palette.border}; border-radius: 8px; padding: 22px 26px; position: relative; overflow: hidden; }
  .col-left { border-top: 7px solid #${palette.accent}; }
  .col-right { border-top: 7px solid #${palette.tableHeaderBg}; }
  .col-card h3 { font-family: "${palette.headingFont}", -apple-system, sans-serif; font-size: 21px; color: #${palette.accent}; margin-bottom: 14px; }
  .col-right h3 { color: #${palette.tableHeaderBg}; }
  .col-card ul { padding-left: 22px; display: flex; flex-direction: column; gap: 11px; font-size: 18px; line-height: 1.38; }
  .data-table { width: 100%; border-collapse: collapse; font-size: 16px; background: #${palette.cardBg}; }
  .data-table th { background: #${palette.tableHeaderBg}; color: #${palette.tableHeaderText}; text-align: left; padding: 11px 14px; border: 1px solid #${palette.border}; font-size: 16.5px; }
  .data-table td { padding: 10px 14px; border: 1px solid #${palette.border}; }
  .data-table tbody tr:nth-child(even) { background: #${palette.tableRowAlt}; }
  .caption-pill { margin-top: auto; padding: 10px 16px; background: #${palette.surface}; border: 1px solid #${palette.border}; border-radius: 6px; font-size: 14.5px; font-style: italic; color: #${palette.muted}; }
  .slide-footer { position: absolute; left: 66px; right: 66px; bottom: 16px; padding-top: 8px; border-top: 1px solid #${palette.border}; display: flex; justify-content: space-between; font-size: 12.5px; color: #${palette.muted}; }
  .slide-num { font-weight: 700; }
</style>
</head>
<body>${sections}</body>
</html>`;
}
