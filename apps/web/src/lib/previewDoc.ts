/**
 * Wraps AI-written HTML for the preview iframe.
 *
 * The iframe itself is sandboxed without allow-same-origin, so the page runs in an opaque origin and cannot touch
 * this app's storage or cookies. The CSP below additionally blocks all network requests from scripts (no fetch,
 * XHR or WebSocket), so a page can run its own inline JS but cannot send anything anywhere.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https:",
  "img-src data: https:",
  "font-src data: https:",
  "media-src data: https:",
].join("; ");

const META = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;

export function htmlPreviewDoc(html: string): string {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => `${m}${META}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${META}</head>`);
  // Fragment: add a doctype too so it doesn't render in quirks mode.
  return `<!doctype html><html><head>${META}<meta charset="utf-8"></head><body>${html}</body></html>`;
}
