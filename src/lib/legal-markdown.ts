/**
 * Lightweight, zero-dependency parser for legal markdown documents stored under
 * `legal/`. Produces a typed AST that `src/routes/legal.tsx` renders natively
 * via Hono JSX (preserving automatic HTML escaping and full theme styling).
 */

export type InlineNode =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: InlineNode[] }
  | { kind: "em"; children: InlineNode[] }
  | { kind: "link"; href: string; external: boolean; children: InlineNode[] };

export interface LegalSectionRef {
  id: string;
  label: string;
}

export type LegalBlock =
  | { kind: "heading"; level: 1 | 2 | 3; id?: string; inlines: InlineNode[] }
  | { kind: "paragraph"; inlines: InlineNode[] }
  | { kind: "notice"; paragraphs: InlineNode[][] }
  | { kind: "list"; ordered: boolean; start: number; items: InlineNode[][] };

export interface ParsedLegalDocument {
  title: string;
  metadata: string[];
  sections: LegalSectionRef[];
  blocks: LegalBlock[];
}

const SAME_ORIGIN_HOSTS = new Set(["ballinboba.com", "www.ballinboba.com"]);

const ESCAPABLE_RE = /^[\\`*_{}[\]()#+\-.!$<>]/;
const AUTOLINK_RE = /^<(https?:\/\/[^\s<>]+)>/i;
const ATX_HEADING_RE = /^(#{1,3})\s+(.+)$/;
const STANDALONE_BOLD_LINE_RE = /^\*\*([^*]+)\*\*$/;
const METADATA_LINE_RE = /^(?:Version\b|Last\s+(?:revised|updated)\b|Effective\b)/i;
const STANDALONE_NUMBERED_SECTION_RE = /^(\d+)\\\.\s+\*\*(.+?)\*\*\s*$/;
const INLINE_NUMBERED_SECTION_RE = /^(\d+)\\\.\s+\*\*([^*]+?)\*\*\s+([\s\S]+)$/;
const PLAIN_STANDALONE_NUMBERED_SECTION_RE = /^(\d+)\\?\.\s+(.+)$/;
const STANDALONE_SUBSECTION_RE = /^(\d+\.\d+)\s+(.+)$/;
const ORDERED_LIST_ITEM_RE = /^\s*(\d+)\.\s+(.+)$/;
const UNORDERED_LIST_ITEM_RE = /^\s*[-*]\s+(.+)$/;

function normalizeHref(rawUrl: string): { href: string; external: boolean } | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return { href: trimmed, external: false };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "mailto:") {
      return { href: trimmed, external: false };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (SAME_ORIGIN_HOSTS.has(parsed.hostname.toLowerCase())) {
      const relative = `${parsed.pathname || "/"}${parsed.search}${parsed.hash}`;
      return { href: relative, external: false };
    }
    return { href: parsed.toString(), external: true };
  } catch {
    return null;
  }
}

function unescapePlainText(raw: string): string {
  return raw.replace(/\\([\\`*_{}[\]()#+\-.!$<>])/g, "$1");
}

function pushText(nodes: InlineNode[], chunk: string): void {
  if (!chunk) return;
  const last = nodes[nodes.length - 1];
  if (last?.kind === "text") {
    last.text += chunk;
  } else {
    nodes.push({ kind: "text", text: chunk });
  }
}

function findClosingDelimiter(text: string, start: number, delimiter: string): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text.startsWith(delimiter, i)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

function findMatchingBracket(text: string, openIndex: number): number {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === "[") depth += 1;
    else if (text[i] === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

/** Parses inline markdown (escapes, links, autolinks, bold, italic) into AST nodes. */
export function parseInlines(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < text.length) {
    // 1. Backslash escape
    if (text[i] === "\\" && i + 1 < text.length && ESCAPABLE_RE.test(text[i + 1])) {
      pushText(nodes, text[i + 1]);
      i += 2;
      continue;
    }

    // 2. Angle-bracket autolink: <http://...> / <https://...>
    if (text[i] === "<") {
      const autolink = text.slice(i).match(AUTOLINK_RE);
      if (autolink) {
        const normalized = normalizeHref(autolink[1]);
        if (normalized) {
          nodes.push({
            kind: "link",
            href: normalized.href,
            external: normalized.external,
            children: [{ kind: "text", text: autolink[1] }],
          });
          i += autolink[0].length;
          continue;
        }
      }
    }

    // 3. Markdown link: [label](url)
    if (text[i] === "[") {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = findClosingDelimiter(text, closeBracket + 2, ")");
        if (closeParen !== -1) {
          const rawLabel = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, closeParen);
          const normalized = normalizeHref(rawUrl);
          if (normalized) {
            nodes.push({
              kind: "link",
              href: normalized.href,
              external: normalized.external,
              children: parseInlines(rawLabel),
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // 4. Bold: **...**
    if (text.startsWith("**", i)) {
      const close = findClosingDelimiter(text, i + 2, "**");
      if (close > i + 2) {
        nodes.push({
          kind: "strong",
          children: parseInlines(text.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // 5. Italic: *...* or word-bounded _..._
    if ((text[i] === "*" || text[i] === "_") && text[i + 1] !== text[i]) {
      const marker = text[i];
      const nextChar = text[i + 1];
      const prevChar = i > 0 ? text[i - 1] : undefined;
      const validOpen =
        nextChar !== undefined &&
        !/\s/.test(nextChar) &&
        (marker === "*" || !isWordChar(prevChar));

      if (validOpen) {
        const close = findClosingDelimiter(text, i + 1, marker);
        const afterClose = close !== -1 ? text[close + 1] : undefined;
        const validClose =
          close > i + 1 &&
          !/\s/.test(text[close - 1]) &&
          (marker === "*" || !isWordChar(afterClose));

        if (validClose) {
          nodes.push({
            kind: "em",
            children: parseInlines(text.slice(i + 1, close)),
          });
          i = close + 1;
          continue;
        }
      }
    }

    pushText(nodes, text[i]);
    i += 1;
  }

  return nodes;
}

function isNoticeBlock(block: string): boolean {
  const match = block.match(STANDALONE_BOLD_LINE_RE);
  if (!match) return false;
  const inner = unescapePlainText(match[1]).trim();
  // Conspicuous legal notice blocks are long, all-caps bold paragraphs.
  return inner.length >= 80 && inner === inner.toUpperCase() && /[A-Z]{4,}/.test(inner);
}

function cleanSectionTitle(rawTitle: string): string {
  return unescapePlainText(rawTitle).trim().replace(/\.$/, "");
}

function extractStandaloneHeadingTitle(rawTitle: string): string | null {
  const trimmed = rawTitle.trim();
  const wrapped = trimmed.match(STANDALONE_BOLD_LINE_RE);
  const inner = wrapped ? wrapped[1] : trimmed;
  if (inner.includes("**") || inner.includes("](")) return null;
  const plain = cleanSectionTitle(inner);
  if (
    plain.length === 0 ||
    plain.length > 100 ||
    /\.\s/.test(plain) ||
    /[:;!?]$/.test(plain)
  ) {
    return null;
  }
  return plain;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Parses a legal markdown file into title, metadata lines, section anchors for
 * quick navigation, and structured content blocks.
 */
export function parseLegalMarkdown(
  markdown: string,
  fallbackTitle = "Legal Notice",
): ParsedLegalDocument {
  const normalized = markdown.replace(/\r\n?/g, "\n").trim();
  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  let cursor = 0;
  let title = fallbackTitle;
  const metadata: string[] = [];

  // Extract optional leading title (ATX `# Title` or standalone `**Title**`)
  if (cursor < rawBlocks.length && !rawBlocks[cursor].includes("\n")) {
    const first = rawBlocks[cursor];
    const atxTitle = first.match(/^#\s+(.+)$/);
    const boldTitle = first.match(STANDALONE_BOLD_LINE_RE);
    if (atxTitle) {
      title = unescapePlainText(atxTitle[1]).trim();
      cursor += 1;
    } else if (boldTitle) {
      title = unescapePlainText(boldTitle[1]).trim();
      cursor += 1;
    }
  }

  // Extract optional leading metadata lines (e.g. Version, Last revised on)
  while (cursor < rawBlocks.length && !rawBlocks[cursor].includes("\n")) {
    const candidate = rawBlocks[cursor];
    const boldMeta = candidate.match(STANDALONE_BOLD_LINE_RE);
    const plain = boldMeta ? unescapePlainText(boldMeta[1]).trim() : candidate;
    if (METADATA_LINE_RE.test(plain) && plain.length <= 120) {
      metadata.push(plain);
      cursor += 1;
    } else {
      break;
    }
  }

  const sections: LegalSectionRef[] = [];
  const blocks: LegalBlock[] = [];
  const seenIds = new Set<string>();

  const registerSection = (preferredId: string, label: string): string => {
    let id = preferredId || "section";
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${preferredId}-${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);
    sections.push({ id, label });
    return id;
  };

  for (let i = cursor; i < rawBlocks.length; i += 1) {
    const block = rawBlocks[i];
    const lines = block.split("\n");

    // 1. ATX heading (#, ##, ###)
    if (lines.length === 1) {
      const atx = block.match(ATX_HEADING_RE);
      if (atx) {
        const level = atx[1].length as 1 | 2 | 3;
        const text = atx[2].trim();
        const plain = unescapePlainText(text).replace(/\*\*/g, "").trim();
        const id = level <= 2 ? registerSection(slugifyHeading(plain), plain) : undefined;
        blocks.push({ kind: "heading", level, id, inlines: parseInlines(text) });
        continue;
      }

      // 2. Standalone numbered top-level section: e.g. `1\. **Accounts**`
      const standaloneSection = block.match(STANDALONE_NUMBERED_SECTION_RE);
      if (standaloneSection) {
        const num = standaloneSection[1];
        const headingTitle = cleanSectionTitle(standaloneSection[2]);
        const label = `${num}. ${headingTitle}`;
        const id = registerSection(`section-${num}`, label);
        blocks.push({
          kind: "heading",
          level: 2,
          id,
          inlines: [{ kind: "text", text: label }],
        });
        continue;
      }

      // 3. Inline numbered top-level section: e.g. `4\. **Indemnification.** You agree...`
      const inlineSection = block.match(INLINE_NUMBERED_SECTION_RE);
      if (inlineSection) {
        const num = inlineSection[1];
        const headingTitle = cleanSectionTitle(inlineSection[2]);
        const label = `${num}. ${headingTitle}`;
        const id = registerSection(`section-${num}`, label);
        blocks.push({
          kind: "heading",
          level: 2,
          id,
          inlines: [{ kind: "text", text: label }],
        });
        blocks.push({
          kind: "paragraph",
          inlines: parseInlines(inlineSection[3].trim()),
        });
        continue;
      }

      // 4. Plain standalone numbered top-level section: e.g. `1. Information We Collect`
      const plainSection = block.match(PLAIN_STANDALONE_NUMBERED_SECTION_RE);
      if (plainSection) {
        const plainTitle = extractStandaloneHeadingTitle(plainSection[2]);
        if (plainTitle) {
          const num = plainSection[1];
          const label = `${num}. ${plainTitle}`;
          const id = registerSection(`section-${num}`, label);
          blocks.push({
            kind: "heading",
            level: 2,
            id,
            inlines: [{ kind: "text", text: label }],
          });
          continue;
        }
      }

      // 5. Standalone numbered subsection heading: e.g. `1.3 **Communications and Legal Notices.**`
      const standaloneSubsection = block.match(STANDALONE_SUBSECTION_RE);
      if (standaloneSubsection) {
        const plainTitle = extractStandaloneHeadingTitle(standaloneSubsection[2]);
        if (plainTitle) {
          const num = standaloneSubsection[1];
          blocks.push({
            kind: "heading",
            level: 3,
            inlines: [{ kind: "text", text: `${num} ${plainTitle}` }],
          });
          continue;
        }
      }
    }

    // 6. Ordered list
    if (lines.every((line) => ORDERED_LIST_ITEM_RE.test(line))) {
      const firstMatch = lines[0].match(ORDERED_LIST_ITEM_RE);
      const start = firstMatch ? Number(firstMatch[1]) || 1 : 1;
      const items = lines.map((line) => {
        const match = line.match(ORDERED_LIST_ITEM_RE)!;
        return parseInlines(match[2].trim());
      });
      blocks.push({ kind: "list", ordered: true, start, items });
      continue;
    }

    // 7. Unordered list
    if (lines.every((line) => UNORDERED_LIST_ITEM_RE.test(line))) {
      const items = lines.map((line) => {
        const match = line.match(UNORDERED_LIST_ITEM_RE)!;
        return parseInlines(match[1].trim());
      });
      blocks.push({ kind: "list", ordered: false, start: 1, items });
      continue;
    }

    // 8. Conspicuous all-caps bold notice callout (group consecutive notice blocks)
    if (lines.length === 1 && isNoticeBlock(block)) {
      const noticeMatch = block.match(STANDALONE_BOLD_LINE_RE)!;
      const noticeInlines = parseInlines(noticeMatch[1].trim());
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "notice") {
        prev.paragraphs.push(noticeInlines);
      } else {
        blocks.push({ kind: "notice", paragraphs: [noticeInlines] });
      }
      continue;
    }

    // 9. Standard paragraph (join soft-wrapped lines with spaces)
    blocks.push({
      kind: "paragraph",
      inlines: parseInlines(lines.map((line) => line.trim()).join(" ")),
    });
  }

  return { title, metadata, sections, blocks };
}
