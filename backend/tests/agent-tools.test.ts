import { describe, expect, it } from "vitest";
import { workspaceTools, listDirTool, readFileTool, searchTool, writeFileTool } from "../../core/src/tools/workspace-tools.js";
import { specialistTools, generateDeliverableTool, extractDocumentTool, retrieveKnowledgeTool } from "../../core/src/tools/specialist-tools.js";
import type { ToolExecutionContext } from "../../core/src/tools/types.js";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";

describe("Agent Tools Suite", () => {
  const testWorkspace = path.join(process.cwd(), "data", "test-tools-ws");

  it("retains retrieved knowledge as source evidence with its citations", async () => {
    const chunk = { chunkId: "clause-1", docId: "standard.pdf", sectionLabel: "2", page: 3, text: "Inspect the valve.", score: 0.9 };
    const context = { runId: "knowledge-test", workspaceRoot: testWorkspace, gateway: {} as any,
      grounding: { prepare: async () => ({ runId: "knowledge-test", notes: [], chunks: [chunk] }) } } as unknown as ToolExecutionContext;
    const result = await retrieveKnowledgeTool.execute({ query: "valve" }, context);
    expect(result.intermediate).toMatchObject({ origin: "source_extracted", payload: { query: "valve", chunks: [chunk] },
      sources: [{ filename: "standard.pdf", page: 3, locator: "clause-1", relation: "source" }] });
    const empty = await retrieveKnowledgeTool.execute({ query: "other" }, { ...context, grounding: { prepare: async () => ({ runId: "knowledge-test", notes: [], chunks: [] }) } as any });
    expect(empty.intermediate).toBeUndefined();
  });

  it("exports all 6 workspace tools with valid schemas", () => {
    expect(workspaceTools).toHaveLength(6);
    const names = workspaceTools.map((t) => t.name);
    expect(names).toEqual(["list_dir", "read_file", "search", "write_file", "delete_file", "run_command"]);
    for (const tool of workspaceTools) {
      expect(tool.definition.type).toBe("function");
      expect(tool.definition.function.name).toBe(tool.name);
      expect(tool.definition.function.parameters.type).toBe("object");
    }
  });

  it("exports all specialist tools with valid schemas", () => {
    expect(specialistTools).toHaveLength(7);
    const names = specialistTools.map((t) => t.name);
    expect(names).toEqual([
      "extract_document",
      "generate_code",
      "generate_text",
      "retrieve_knowledge",
      "execute_python",
      "generate_deliverable",
      "work_exec",
    ]);
    for (const tool of specialistTools) {
      expect(tool.definition.type).toBe("function");
      expect(tool.definition.function.name).toBe(tool.name);
      expect(tool.definition.function.parameters.type).toBe("object");
    }
  });

  it("executes workspace tools (write, read, search, list)", async () => {
    if (existsSync(testWorkspace)) rmSync(testWorkspace, { recursive: true, force: true });
    mkdirSync(testWorkspace, { recursive: true });

    const mockContext: ToolExecutionContext = {
      runId: "test-run",
      workspaceRoot: testWorkspace,
      gateway: {} as any,
    };

    // 1. write_file
    const writeRes = await writeFileTool.execute({ path: "test.txt", content: "Hello Local Workbench v2\nLine 2" }, mockContext);
    expect(writeRes.summary).toContain('Wrote "test.txt"');
    expect(writeRes.sideEffects).toEqual(["modified:test.txt"]);

    // 2. read_file
    const readRes = await readFileTool.execute({ path: "test.txt" }, mockContext);
    expect(readRes.output).toContain("Hello Local Workbench v2");

    // 3. search
    const searchRes = await searchTool.execute({ query: "Local" }, mockContext);
    expect(searchRes.output).toContain("test.txt");

    // 4. list_dir
    const listRes = await listDirTool.execute({ path: "." }, mockContext);
    expect(listRes.output).toContain("test.txt");

    rmSync(testWorkspace, { recursive: true, force: true });
  });

  it("generates markdown deliverable via generate_deliverable", async () => {
    const runId = "11111111-2222-3333-4444-555555555555";
    const runDir = path.join(process.cwd(), "data", "runs", runId, "output");
    mkdirSync(runDir, { recursive: true });

    const mockContext: ToolExecutionContext = {
      runId,
      workspaceRoot: process.cwd(),
      gateway: {} as any,
    };

    const res = await generateDeliverableTool.execute(
      { type: "md", title: "Test Doc", content: "# Title\nDeliverable body", filename: "test.md" },
      mockContext,
    );

    expect(res.artifacts).toBeDefined();
    expect(res.artifacts?.[0].filename).toBe("test.md");
    expect(res.summary).toBe("Created deliverable: test.md");

    rmSync(path.join(process.cwd(), "data", "runs", runId), { recursive: true, force: true });
  });

  it("reads generated files from run output directory via read_file", async () => {
    const runId = "22222222-3333-4444-5555-666666666666";
    const runOutputDir = path.join(process.cwd(), "data", "runs", runId, "output");
    mkdirSync(runOutputDir, { recursive: true });
    writeFileSync(path.join(runOutputDir, "deliverable.txt"), "Official inspection deliverable content on disk.", "utf8");

    const mockContext: ToolExecutionContext = {
      runId,
      workspaceRoot: "",
      gateway: {} as any,
    };

    const res = await readFileTool.execute({ path: "deliverable.txt" }, mockContext);
    expect(res.output).toContain("Official inspection deliverable content on disk.");

    rmSync(path.join(process.cwd(), "data", "runs", runId), { recursive: true, force: true });
  });

  it("preserves SVG text but reports incomplete inspection without Vision", async () => {
    const runId = "33333333-4444-5555-6666-777777777777";
    const runInputDir = path.join(process.cwd(), "data", "runs", runId, "input");
    mkdirSync(runInputDir, { recursive: true });
    const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="200">
      <text x="20" y="30">PUMP SKID P-101</text>
      <text x="20" y="60">Rating: Class 300</text>
      <text x="20" y="90">Note: Inspector observed slight cavitation</text>
    </svg>`;
    writeFileSync(path.join(runInputDir, "drawing.svg"), svgContent, "utf8");

    const mockContext: ToolExecutionContext = {
      runId,
      workspaceRoot: "",
      gateway: {} as any,
    };

    const res = await extractDocumentTool.execute({ filename: "drawing.svg" }, mockContext);
    expect(res.summary).toContain('partial');
    expect(res.output).toContain('PUMP SKID P-101');
    expect(res.output).toContain('Rating: Class 300');
    expect(res.output).toContain('Inspector observed slight cavitation');
    expect(res.output).toContain('requires an enabled image-input model');
    expect(res.intermediate?.status).toBe('partial');

    rmSync(path.join(process.cwd(), "data", "runs", runId), { recursive: true, force: true });
  });
});
