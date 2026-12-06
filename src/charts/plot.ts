import { parseHTML } from "linkedom";

/**
 * Renders Observable Plot SVGs on Cloudflare Workers using a shared linkedom DOM.
 */

// deno-lint-ignore no-explicit-any
let cachedDocument: any = null;

// deno-lint-ignore no-explicit-any
export function plotDocument(): any {
  if (!cachedDocument) {
    cachedDocument = parseHTML("<!DOCTYPE html><html><body></body></html>").document;
  }
  return cachedDocument;
}

// deno-lint-ignore no-explicit-any
export function renderPlot(options: Record<string, unknown>, Plot: any): string {
  const plot = Plot.plot({ ...options, document: plotDocument() });
  plot.setAttribute("width", "100%");
  plot.setAttribute("height", "auto");
  plot.setAttribute("role", "img");
  return plot.outerHTML as string;
}
