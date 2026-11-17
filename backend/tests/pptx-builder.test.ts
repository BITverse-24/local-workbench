import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, it, expect, afterEach } from "vitest";
import JSZip from "jszip";
import {
  parseSlideDeckSpec,
  paginateSlideDeck,
  buildPptxBuffer,
  renderSlideSpecToHtml,
  splitLeadIn,
} from "../../core/src/tools/pptx-builder.js";
import { generatePptx, verifyArtifactFile } from "../../core/src/tools/artifacts.js";
import { parseFileIndependently } from "../../core/src/tools/file-worker.js";
import { enforceStaticHtmlCsp } from "../../core/src/run/html-renderer.js";
import { setDataDir, dataRoot, absoluteDataPath } from "../../core/src/run/filesystem.js";

describe("pptx-builder", () => {
  it("parses fenced JSON slide spec and normalizes layout aliases", () => {
    const raw = [
      "```json",
      JSON.stringify({
        title: "Q3 Review",
        theme: "corporate_navy",
        slides: [
          { layout: "cover", title: "Q3 Business Review", subtitle: "Highlights", notes: "Welcome slide" },
          { layout: "bullets", title: "Key Wins", bullets: ["Revenue +18%", "NPS 64"] },
          {
            layout: "two-column",
            title: "Pros & Cons",
            leftTitle: "Pros",
            leftBullets: ["Fast local inference"],
            rightTitle: "Risks",
            rightBullets: ["Memory pressure"],
          },
          {
            layout: "table",
            title: "Regional Breakdown",
            headers: ["Region", "Revenue", "YoY"],
            rows: [
              ["NA", "$4.2M", "+19%"],
              ["EMEA", "$2.8M", "+15%"],
            ],
            caption: "Unaudited figures",
          },
        ],
      }),
      "```",
    ].join("\n");

    const spec = parseSlideDeckSpec(raw);
    expect(spec.theme).toBe("corporate_navy");
    expect(spec.aspectRatio).toBe("16:9");
    expect(spec.slides).toHaveLength(4);
    expect(spec.slides[0].layout).toBe("title");
    expect(spec.slides[0].speakerNotes).toBe("Welcome slide");
    expect(spec.slides[2].layout).toBe("two_column");
  });

  it("paginates dense bullet and table slides cleanly", () => {
    const spec = parseSlideDeckSpec({
      title: "Dense Deck",
      slides: [
        {
          layout: "bullets",
          title: "Many Points",
          bullets: Array.from({ length: 10 }, (_, i) => `Point ${i + 1}`),
        },
        {
          layout: "table",
          title: "Large Table",
          headers: ["Col A", "Col B"],
          rows: Array.from({ length: 13 }, (_, i) => [`R${i + 1}`, `${i * 10}`]),
        },
      ],
    });

    const { slides, warnings } = paginateSlideDeck(spec);
    expect(slides.length).toBe(4);
    expect(slides[1].title).toBe("Many Points (cont.)");
    expect(slides[3].title).toBe("Large Table (cont.)");
    expect(warnings.length).toBe(2);
  });

  it("compiles a valid OOXML .pptx zip archive with expected slides and notes", async () => {
    const spec = parseSlideDeckSpec({
      title: "Architecture Deck",
      theme: "modern_dark",
      slides: [
        { layout: "title", title: "Local Workbench", subtitle: "Architecture", speakerNotes: "Intro notes" },
        { layout: "bullets", title: "Core Layers", bullets: ["Electron Shell", "Backend Orchestrator"] },
        {
          layout: "table",
          title: "Metrics",
          headers: ["Metric", "Value"],
          rows: [["Latency", "120ms"]],
        },
      ],
    });

    const { buffer, slideCount } = await buildPptxBuffer(spec);
    expect(slideCount).toBe(3);
    expect(buffer.length).toBeGreaterThan(5000);

    const zip = await JSZip.loadAsync(buffer);
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("ppt/presentation.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/slide1.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/slide2.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/slide3.xml")).toBeTruthy();

    const slide2Xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(slide2Xml).toContain("Core Layers");
    expect(slide2Xml).toContain("Electron Shell");

    const notes1Xml = await zip.file("ppt/notesSlides/notesSlide1.xml")?.async("string");
    expect(notes1Xml).toContain("Intro notes");
  });

  it("renders matching CSS-paged HTML preview for a SlideDeckSpec", () => {
    const spec = parseSlideDeckSpec({
      title: "Preview Test",
      theme: "warm_editorial",
      slides: [
        { layout: "title", title: "Hello <World>" },
        { layout: "bullets", title: "Summary", bullets: ["Item A", "Item B"] },
      ],
    });
    const html = renderSlideSpecToHtml(spec);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Hello &lt;World&gt;");
    expect(html).toContain("<section class=\"slide\">");
  });

  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  });

  it("generates, verifies, and independently parses a .pptx deliverable in run storage", async () => {
    const prevDataDir = dataRoot();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "wb-pptx-"));
    tempDirs.push(tmp);
    setDataDir(tmp);
    try {
      const runId = randomUUID();
      const { artifact, spec } = await generatePptx(
        runId,
        JSON.stringify({
          title: "Board Update",
          theme: "clean_light",
          slides: [
            { layout: "title", title: "Board Update", subtitle: "FY26 Q3" },
            { layout: "bullets", title: "Highlights", bullets: ["ARR grew 34%", "Churn dropped to 1.2%"] },
          ],
        }),
        "board-update.pptx",
      );

      expect(artifact.kind).toBe("pptx");
      expect(artifact.filename).toBe("board-update.pptx");
      expect(artifact.verified).toBe(true);
      expect(spec.slides).toHaveLength(2);

      const absPath = absoluteDataPath(artifact.relativePath);
      const verified = await verifyArtifactFile(absPath, { runId, expectedKind: "pptx" });
      expect(verified.valid).toBe(true);
      expect(verified.details.sheetCount).toBe(2);

      const parsed = await parseFileIndependently(absPath, "pptx");
      expect(parsed.pages).toHaveLength(2);
      expect(parsed.text).toContain("Board Update");
      expect(parsed.text).toContain("ARR grew 34%");
    } finally {
      setDataDir(prevDataDir);
    }
  });

  it("strips scripts and injects strict CSP in enforceStaticHtmlCsp", () => {
    const dirty = "<html><head><title>Deck</title></head><body><script>alert(1)</script><section>Hi</section></body></html>";
    const safe = enforceStaticHtmlCsp(dirty);
    expect(safe).not.toContain("<script>");
    expect(safe).toContain("Content-Security-Policy");
    expect(safe).toContain("default-src 'none'");
  });

  it("splits bold lead-in phrases cleanly without breaking URLs", () => {
    expect(splitLeadIn("Revenue Growth: Up 19% YoY")).toEqual({
      leadIn: "Revenue Growth",
      body: "Up 19% YoY",
    });
    expect(splitLeadIn("**Zero Downtime** — Seamless blue-green deploy")).toEqual({
      leadIn: "Zero Downtime",
      body: "Seamless blue-green deploy",
    });
    expect(splitLeadIn("https://example.com/docs is live")).toEqual({
      body: "https://example.com/docs is live",
    });
  });

  it("compiles section, metrics, cards, timeline, and native chart layouts into OOXML and HTML/SVG", async () => {
    const spec = parseSlideDeckSpec({
      title: "Executive Growth Plan",
      theme: "slate",
      slides: [
        { layout: "title", kicker: "FY26 Strategy", title: "Executive Growth Plan", subtitle: "Q3 Performance & Roadmap" },
        { layout: "section", number: "01", title: "Financial Momentum", subtitle: "Record ARR & margin expansion" },
        {
          layout: "kpi",
          title: "Key Metrics",
          metrics: [
            { value: "$14.2M", label: "Annual Recurring Revenue", delta: "+24% YoY" },
            { value: "94%", label: "Gross Retention", delta: "+2 pts" },
            { value: "1.4x", label: "LTV / CAC Improvement" },
          ],
          takeaway: "Expansion outpaced plan across all enterprise segments.",
        },
        {
          layout: "pillars",
          title: "Strategic Pillars",
          cards: [
            { badge: "01", title: "Self-Serve Funnel", body: "Cut onboarding time under 5 minutes." },
            { badge: "02", title: "Enterprise Security", body: "SOC 2 Type II + SSO rollout." },
            { badge: "03", title: "AI Copilot", body: "Automated workflow templates." },
          ],
        },
        {
          layout: "roadmap",
          title: "Launch Timeline",
          steps: [
            { step: "Q1", title: "Foundation", detail: "Schema & core APIs" },
            { step: "Q2", title: "Beta", detail: "Design partner rollout" },
            { step: "Q3", title: "GA", detail: "General availability" },
          ],
        },
        {
          layout: "bar_chart",
          title: "Quarterly Revenue ($M)",
          categories: ["Q1", "Q2", "Q3", "Q4"],
          series: [{ name: "Revenue", values: [2.8, 3.4, 4.1, 4.9] }],
          takeaway: "Consistent 20%+ QoQ acceleration.",
        },
      ],
    });

    expect(spec.theme).toBe("executive_slate");
    expect(spec.slides.map((s) => s.layout)).toEqual([
      "title",
      "section",
      "metrics",
      "cards",
      "timeline",
      "chart",
    ]);

    const { buffer, slideCount } = await buildPptxBuffer(spec);
    expect(slideCount).toBe(6);

    const zip = await JSZip.loadAsync(buffer);
    expect(zip.file("ppt/slides/slide6.xml")).toBeTruthy();
    expect(zip.file("ppt/charts/chart1.xml")).toBeTruthy();

    const html = renderSlideSpecToHtml(spec);
    expect(html).toContain("slide-section");
    expect(html).toContain("metrics-grid");
    expect(html).toContain("cards-grid");
    expect(html).toContain("timeline-grid");
    expect(html).toContain("<svg");
    expect(html).toContain("Quarterly Revenue ($M)");
  });
});
