import { type Context, Hono } from "hono";
import type { Child } from "hono/jsx";

import privacyMarkdown from "../../legal/ballin_boba_privacy_policy.md?raw";
import termsMarkdown from "../../legal/ballin_boba_terms_of_use.md?raw";
import { getViewer } from "../auth/session.ts";
import { Layout } from "../components/Layout.tsx";
import { getActiveCity, getCities } from "../lib/city-context.ts";
import {
  type InlineNode,
  type LegalBlock,
  type ParsedLegalDocument,
  parseLegalMarkdown,
} from "../lib/legal-markdown.ts";
import type { AppEnv } from "../types.ts";

export const legalRoutes = new Hono<AppEnv>();

const TERMS_DOC = parseLegalMarkdown(termsMarkdown, "Website Terms of Use");
const PRIVACY_DOC = parseLegalMarkdown(privacyMarkdown, "Privacy Policy");

function renderInlines(nodes: InlineNode[]): Child[] {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case "text":
        return node.text;
      case "strong":
        return (
          <strong key={index} class="font-semibold text-neutral-900">
            {renderInlines(node.children)}
          </strong>
        );
      case "em":
        return <em key={index}>{renderInlines(node.children)}</em>;
      case "link":
        return (
          <a
            key={index}
            href={node.href}
            class="break-words text-neutral-900 underline hover:text-neutral-600"
            target={node.external ? "_blank" : undefined}
            rel={node.external ? "noopener noreferrer" : undefined}
          >
            {renderInlines(node.children)}
          </a>
        );
    }
  });
}

function renderBlock(block: LegalBlock, index: number): Child {
  switch (block.kind) {
    case "heading": {
      if (block.level === 3) {
        return (
          <h3
            key={index}
            id={block.id}
            class="scroll-mt-6 pt-2 text-base font-semibold text-neutral-900"
          >
            {renderInlines(block.inlines)}
          </h3>
        );
      }
      return (
        <h2
          key={index}
          id={block.id}
          class="scroll-mt-6 mt-8 border-t border-neutral-100 pt-6 text-lg font-bold tracking-tight text-neutral-900"
        >
          {renderInlines(block.inlines)}
        </h2>
      );
    }
    case "notice":
      return (
        <div
          key={index}
          class="my-5 space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-xs font-semibold leading-relaxed text-neutral-900 sm:p-5 sm:text-sm"
        >
          {block.paragraphs.map((inlines, pIndex) => (
            <p key={pIndex}>{renderInlines(inlines)}</p>
          ))}
        </div>
      );
    case "list":
      return block.ordered
        ? (
          <ol
            key={index}
            start={block.start !== 1 ? block.start : undefined}
            class="list-decimal space-y-2 pl-6"
          >
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInlines(item)}</li>
            ))}
          </ol>
        )
        : (
          <ul key={index} class="list-disc space-y-2 pl-6">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInlines(item)}</li>
            ))}
          </ul>
        );
    case "paragraph":
      return <p key={index}>{renderInlines(block.inlines)}</p>;
  }
}

function renderLegalPage(
  c: Context<AppEnv>,
  {
    doc,
    title,
    currentPath,
    navLabel,
  }: {
    doc: ParsedLegalDocument;
    title: string;
    currentPath: string;
    navLabel: string;
  },
) {
  return c.html(
    <Layout
      title={title}
      viewer={getViewer(c)}
      currentPath={currentPath}
      activeCity={getActiveCity(c)}
      cities={getCities(c)}
    >
      <article class="mx-auto max-w-3xl rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-10">
        <header class="border-b border-neutral-200 pb-6">
          <h1 class="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
            {doc.title}
          </h1>
          {doc.metadata.length > 0 && (
            <p class="mt-2 text-sm text-neutral-500">
              {doc.metadata.join(" · ")}
            </p>
          )}
          {doc.sections.length > 0 && (
            <nav aria-label={navLabel} class="mt-5">
              <p class="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Contents
              </p>
              <ol class="mt-2 flex flex-wrap gap-2">
                {doc.sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      class="inline-block rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-400 hover:text-neutral-900"
                    >
                      {section.label}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
        </header>

        <div class="mt-6 space-y-4 text-sm leading-relaxed text-neutral-700 sm:text-[15px]">
          {doc.blocks.map((block, index) => renderBlock(block, index))}
        </div>
      </article>
    </Layout>,
  );
}

legalRoutes.get("/terms-of-use", (c) => c.redirect("/terms", 301));

legalRoutes.get("/terms", (c) =>
  renderLegalPage(c, {
    doc: TERMS_DOC,
    title: "Terms of Use",
    currentPath: "/terms",
    navLabel: "Terms of Use sections",
  })
);

legalRoutes.get("/privacy-policy", (c) => c.redirect("/privacy", 301));

legalRoutes.get("/privacy", (c) =>
  renderLegalPage(c, {
    doc: PRIVACY_DOC,
    title: "Privacy Policy",
    currentPath: "/privacy",
    navLabel: "Privacy Policy sections",
  })
);
