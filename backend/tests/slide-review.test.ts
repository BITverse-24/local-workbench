import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, it, expect, afterEach } from "vitest";
import { buildContactSheets, reviewDeckWithVision } from "../../core/src/run/slide-review.js";
import { setDataDir, dataRoot } from "../../core/src/run/filesystem.js";

async function makeDummySlidePng(label: string): Promise<Buffer> {
  const canvasMod = (await import("canvas")) as any;
  const createCanvas = canvasMod.createCanvas ?? canvasMod.default.createCanvas;
  const c = createCanvas(320, 180);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText(label, 24, 90);
  return c.toBuffer("image/png");
}

describe("slide-review", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      try { rmSync(d, { recursive: true, force: true }); } catch {}
    }
  });

  it("stitches 6 slide PNGs into two 2x2 contact sheets", async () => {
    const slides = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => makeDummySlidePng(`S${n}`)));
    const sheets = await buildContactSheets(slides);
    expect(sheets).toHaveLength(2);
    expect(sheets[0].slideNumbers).toEqual([1, 2, 3, 4]);
    expect(sheets[1].slideNumbers).toEqual([5, 6]);
    expect(sheets[0].buffer.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  });

  it("skips Vision review gracefully when no gateway or Vision model is configured", async () => {
    const slides = await Promise.all([1, 2].map((n) => makeDummySlidePng(`S${n}`)));
    const sheets = await buildContactSheets(slides);
    const res = await reviewDeckWithVision(randomUUID(), undefined, sheets);
    expect(res.skipped).toBe(true);
    expect(res.pass).toBe(true);
    expect(res.issues).toEqual([]);
  });

  it("parses structured visual issues from a configured Vision model", async () => {
    const prevDir = dataRoot();
    const tmp = mkdtempSync(path.join(os.tmpdir(), "wb-slide-rev-"));
    tempDirs.push(tmp);
    setDataDir(tmp);
    try {
      const slides = await Promise.all([1, 2].map((n) => makeDummySlidePng(`S${n}`)));
      const sheets = await buildContactSheets(slides);

      const mockGateway = {
        registry: new Map([
          [
            "local-vision",
            {
              id: "local-vision",
              runtime: "lm-studio",
              baseUrl: "http://127.0.0.1:1234/v1",
              model: "qwen-vl",
              capabilities: ["image-input"],
              taskTypes: ["vision"],
              requestTimeoutMs: 10000,
              healthPath: "/models",
              enabled: true,
            },
          ],
        ]),
        execute: async () => ({
          ok: true,
          value: {
            result: {
              text: JSON.stringify({
                pass: false,
                issues: [{ slideIndex: 2, issue: "Bullet text overlaps footer" }],
              }),
            },
          },
        }),
      } as any;

      const res = await reviewDeckWithVision(randomUUID(), mockGateway, sheets);
      expect(res.skipped).toBeUndefined();
      expect(res.pass).toBe(false);
      expect(res.issues).toEqual([{ slideIndex: 2, issue: "Bullet text overlaps footer" }]);
    } finally {
      setDataDir(prevDir);
    }
  });
});
