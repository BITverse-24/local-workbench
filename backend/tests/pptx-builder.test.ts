import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import {
  parseSlideDeckSpec,
  paginateSlideDeck,
  buildPptxBuffer,
  renderSlideSpecToHtml,
} from "../src/main/tools/pptx-builder.js";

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
});
