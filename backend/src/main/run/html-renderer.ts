export interface HtmlPdfOptions {
  landscape?: boolean;
  pageSize?: "A4" | "Letter" | { width: number; height: number };
}

export interface HtmlRendererHooks {
  renderHtmlToPdf?: (html: string, options?: HtmlPdfOptions) => Promise<Buffer>;
}

let activeHooks: HtmlRendererHooks = {};

/** Register host HTML-to-PDF renderer hooks (called from initBackend or tests). */
export function setHtmlRendererHooks(hooks: HtmlRendererHooks): void {
  activeHooks = { ...hooks };
}

export function getHtmlRendererHooks(): HtmlRendererHooks {
  return activeHooks;
}

/**
 * Inject a strict no-network, no-script CSP into untrusted HTML before loading
 * in an offscreen Electron BrowserWindow.
 */
export function enforceStaticHtmlCsp(html: string): string {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;">`;
  const withoutScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  if (/<head\b[^>]*>/i.test(withoutScripts)) {
    return withoutScripts.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${cspMeta}</head><body>${withoutScripts}</body></html>`;
}

export async function renderHtmlToPdf(html: string, options?: HtmlPdfOptions): Promise<Buffer> {
  if (!activeHooks.renderHtmlToPdf) {
    throw new Error(
      "HTML-to-PDF rendering is unavailable in this runtime (no Chromium printToPDF hook registered).",
    );
  }
  return activeHooks.renderHtmlToPdf(enforceStaticHtmlCsp(html), options);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Wrap plain Markdown into a clean landscape slide-friendly HTML document when needed. */
export function wrapMarkdownAsHtmlDocument(title: string, markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const htmlBlocks: string[] = [];
  let inList = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) { htmlBlocks.push("</ul>"); inList = false; }
      continue;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      if (inList) { htmlBlocks.push("</ul>"); inList = false; }
      const level = trimmed.match(/^(#{1,3})/)![1].length;
      const text = trimmed.replace(/^#{1,3}\s+/, "");
      htmlBlocks.push(`<h${level}>${escapeHtml(text)}</h${level}>`);
    } else if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) { htmlBlocks.push("<ul>"); inList = true; }
      htmlBlocks.push(`<li>${escapeHtml(trimmed.replace(/^[-*•]\s+/, ""))}</li>`);
    } else {
      if (inList) { htmlBlocks.push("</ul>"); inList = false; }
      htmlBlocks.push(`<p>${escapeHtml(trimmed)}</p>`);
    }
  }
  if (inList) htmlBlocks.push("</ul>");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: 13.333in 7.5in; margin: 0.6in 0.75in; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; line-height: 1.5; }
  h1 { font-size: 28px; border-bottom: 2px solid #2563eb; padding-bottom: 8px; margin-bottom: 16px; }
  h2 { font-size: 21px; color: #1e3a8a; margin: 18px 0 8px; page-break-before: auto; }
  h3 { font-size: 17px; color: #334155; margin: 12px 0 6px; }
  p, li { font-size: 14px; margin-bottom: 6px; }
  ul { padding-left: 22px; margin-bottom: 10px; }
</style>
</head>
<body>${htmlBlocks.join("\n")}</body>
</html>`;
}
