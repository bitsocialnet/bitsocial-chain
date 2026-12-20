#!/usr/bin/env node

/*
  Builds public/llms.txt and public/llms-full.txt, the plain-text indexes the FAQ's Ask row points
  assistants at, from the English copy and the section structure the page renders.

  Usage (from site/):
    corepack yarn llms             Regenerate both files, fetching the official docs corpus.
    corepack yarn llms --offline   Regenerate, reusing the docs already inlined in llms-full.txt.
    corepack yarn llms:check       Exit 1 if either file is stale. Offline, so CI and tests can run it.

  Inputs:
    - index.html, src/App.tsx, src/sections/*.tsx, src/lib/faq.ts and the English translations, for
      the hero, every section's question and answer, and page order.
    - The repository's README.md, the proof of concept this site points to.
    - Two official docs (the Bitsocial Chain overview and the BSO token history), taken from the docs
      site's published llms-full.txt rather than its source tree, so this script only depends on what
      docs.bitsocial.net serves.

  Ported from bitsocial-web's monorepo-wide generator when the sites were split into their own
  repositories; the output format is unchanged.
*/

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(siteRoot, "..");

const siteOrigin = "https://bitsocial.net";
const chainOrigin = "https://chain.bitsocial.net";
const docsOrigin = "https://docs.bitsocial.net";
const proofOfConceptRepo = "bitsocialnet/bitsocial-chain";

const docsCorpusUrl = `${docsOrigin}/llms-full.txt`;
const fetchTimeoutMs = 30_000;
/** The official docs inlined into llms-full.txt, in output order. */
const chainDocUrls = [`${docsOrigin}/bitsocial-network/`, `${docsOrigin}/token-history/`];

const paths = {
  app: path.join(siteRoot, "src", "App.tsx"),
  faq: path.join(siteRoot, "src", "lib", "faq.ts"),
  indexHtml: path.join(siteRoot, "index.html"),
  llms: path.join(siteRoot, "public", "llms.txt"),
  llmsFull: path.join(siteRoot, "public", "llms-full.txt"),
  readme: path.join(repoRoot, "README.md"),
  sections: path.join(siteRoot, "src", "sections"),
  translations: path.join(siteRoot, "public", "translations", "en", "default.json"),
};

/** Patterns that must never reach the published files, whatever the source. */
const forbiddenPatterns = [
  ["legacy Chain route", /https:\/\/bitsocial\.net\/chain\//u],
  ["raw Docusaurus directive", /^:::/mu],
  [
    "private-network URL",
    /(?:https?|wss?):\/\/(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})/u,
  ],
  ["RPC auth segment", /:9138\/[A-Za-z0-9_-]{16,}/u],
];

function log(message) {
  console.log(`[llms] ${message}`);
}

function normalizeLineEndings(value) {
  return value.replace(/\r\n/g, "\n");
}

function collapseBlankLines(value) {
  return value.replace(/\n{3,}/g, "\n\n").trim();
}

function isAbsoluteOrLocalAnchor(value) {
  return /^(?:[A-Za-z][A-Za-z0-9+.-]*:|#)/u.test(value);
}

function rewriteMarkdownLinks(value, resolveTarget) {
  return value.replace(/(!?\[[^\]]*\]\()([^)]+)(\))/gu, (match, prefix, rawTarget, suffix) => {
    const targetMatch = rawTarget.match(/^(\S+)([\s\S]*)$/u);
    if (!targetMatch) return match;
    const [, target, title] = targetMatch;
    // CommonMark allows a destination wrapped in angle brackets; resolve what is inside them.
    const destination = target.replace(/^<(.*)>$/u, "$1");
    return `${prefix}${resolveTarget(destination)}${title}${suffix}`;
  });
}

function resolveRepoLink(target, repo) {
  // A bare fragment points into the README itself, which this corpus does not anchor.
  if (target.startsWith("#")) return `https://github.com/${repo}${target}`;
  if (isAbsoluteOrLocalAnchor(target)) return target;

  const match = target.match(/^([^?#]*)([?#].*)?$/u);
  if (!match) return target;
  const [, targetPath, suffix = ""] = match;
  const resolvedPath = path.posix.normalize(targetPath.replace(/^\.\//u, ""));
  if (!resolvedPath || resolvedPath === "." || resolvedPath.startsWith("../")) {
    return `https://github.com/${repo}${suffix}`;
  }

  return `https://github.com/${repo}/blob/HEAD/${resolvedPath}${suffix}`;
}

function stripMarkdownSection(value, heading) {
  const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return value.replace(
    new RegExp(`^##\\s+${escapedHeading}\\s*$[\\s\\S]*?(?=^##\\s+|$(?![\\s\\S]))`, "gmu"),
    "",
  );
}

function markdownToSingleLine(value) {
  // Code span contents are set aside so the cleanup below cannot alter them.
  const spans = [];
  const text = collapseBlankLines(value)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, (_match, code) => `\uE000${spans.push(code) - 1}\uE000`)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/[*_>#-]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:!?])/g, "$1")
    .trim();
  return text.replace(/\uE000(\d+)\uE000/g, (_match, index) => spans[Number(index)]);
}

function translationToSingleLine(value) {
  if (typeof value !== "string") return "";

  return collapseBlankLines(value.replace(/<br\s*\/?>/giu, " ").replace(/<[^>]+>/g, ""))
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/[*_>#]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:!?])/g, "$1")
    .replace(/\s+\.(\s|$)/g, ".$1")
    .trim();
}

function extractFirstHeading(content) {
  return content.match(/^#\s+(.+)$/m)?.[1]?.trim();
}

function extractSummary(content) {
  for (const rawLine of collapseBlankLines(content).split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("import ") || line.startsWith("export ")) continue;
    return markdownToSingleLine(line);
  }

  return "";
}

function sanitizeReadme(raw, repo) {
  const normalized = normalizeLineEndings(raw);
  const firstHeadingIndex = normalized.search(/^#\s+/m);
  const trimmed = firstHeadingIndex >= 0 ? normalized.slice(firstHeadingIndex) : normalized;
  const cleaned = stripMarkdownSection(trimmed, "What is Bitsocial?")
    .replace(/^<img\b[^>]*>\s*$/gm, "")
    .replace(/^!\[[^\]]*]\([^)]+\)\s*$/gm, "")
    .replace(/^\[!\[[^\]]*]\([^)]+\)\]\([^)]+\)\s*$/gm, "")
    .replace(/^\s*<[^>]+>\s*$/gm, "");

  return collapseBlankLines(
    rewriteMarkdownLinks(cleaned, (target) => resolveRepoLink(target, repo)),
  );
}

async function readProofOfConceptReadme() {
  const content = sanitizeReadme(await readFile(paths.readme, "utf8"), proofOfConceptRepo);

  return {
    content,
    description: extractSummary(content),
    repo: proofOfConceptRepo,
    title: extractFirstHeading(content) || proofOfConceptRepo,
    url: `https://github.com/${proofOfConceptRepo}#readme`,
  };
}

/**
 * Every Bitsocial llms-full.txt renders a doc as `### Title`, a blank line, then `Source: <url>`,
 * `Path: ...` and an optional `Description: ...`, then the doc itself. The docs' own `##` headings
 * mean a block can only end where the next block starts or where its corpus section ends, so this
 * reads the blocks between two top-level headings and keeps them verbatim.
 */
function extractDocBlocks(corpus, startHeading, endHeading, sourceLabel) {
  const normalized = normalizeLineEndings(corpus);
  const start = normalized.indexOf(`\n## ${startHeading}\n`);
  const end = normalized.indexOf(`\n## ${endHeading}\n`, start + 1);
  if (start === -1 || end === -1) {
    throw new Error(
      `could not find "## ${startHeading}" followed by "## ${endHeading}" in ${sourceLabel}`,
    );
  }

  const body = normalized.slice(start + startHeading.length + 5, end);
  const blocks = new Map();
  for (const block of `\n\n${body.trim()}`.split(
    /\n\n(?=### [^\n]+\n\nSource: https:\/\/docs\.bitsocial\.net\/)/u,
  )) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const header = trimmed.split("\n\n")[1] ?? "";
    const url = header.match(/^Source: (\S+)$/mu)?.[1];
    if (!url) continue;
    blocks.set(url, {
      block: trimmed,
      description: header.match(/^Description: (.+)$/mu)?.[1] ?? "",
      title: trimmed.match(/^### (.+)$/mu)[1],
      url,
    });
  }

  const docs = chainDocUrls.map((url) => blocks.get(url));
  const missing = chainDocUrls.filter((url, index) => !docs[index]);
  if (missing.length > 0) {
    throw new Error(`${sourceLabel} has no inline doc for ${missing.join(", ")}`);
  }

  return docs;
}

async function fetchChainDocs() {
  log(`fetching ${docsCorpusUrl}`);
  const offlineHint = "rerun with --offline to keep the docs already in public/llms-full.txt";
  // The signal stays attached to the response, so the deadline also covers reading the body.
  const signal = AbortSignal.timeout(fetchTimeoutMs);
  let corpus;
  try {
    const response = await fetch(docsCorpusUrl, { signal });
    if (!response.ok) {
      throw new Error(`${docsCorpusUrl} answered ${response.status}; ${offlineHint}`);
    }
    corpus = await response.text();
  } catch (error) {
    if (signal.aborted) {
      throw new Error(
        `${docsCorpusUrl} did not answer within ${fetchTimeoutMs / 1000} seconds; ${offlineHint}`,
      );
    }
    throw error;
  }

  return extractDocBlocks(corpus, "Full docs corpus", "Companion project READMEs", docsCorpusUrl);
}

async function readInlinedChainDocs() {
  let current;
  try {
    current = await readFile(paths.llmsFull, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error("public/llms-full.txt does not exist yet; run without --offline once");
    }
    throw error;
  }

  return extractDocBlocks(
    current,
    "Inline docs corpus",
    "Proof of concept README",
    "public/llms-full.txt",
  );
}

/**
 * Components reference copy through literal keys, either `prop={t("key")}` or
 * `prop={<Trans i18nKey="key" ... />}`. These helpers read the key a component uses and resolve it
 * in the English translations, so the llms files always carry the English copy the page renders.
 */
function readCopy(translations, key) {
  const value = key.split(".").reduce((node, part) => node?.[part], translations);
  if (typeof value !== "string") {
    throw new Error(`missing English copy for ${key} in public/translations/en/default.json`);
  }

  // Trans tags such as <l2Link> only style or link a phrase; a space keeps words apart where the
  // markup sat between them, and `translationToSingleLine` then collapses the whitespace.
  return translationToSingleLine(value.replace(/<[^>]+>/gu, " "));
}

function extractJsxStringProp(source, prop) {
  return source.match(new RegExp(`\\b${prop}="([^"]+)"`, "u"))?.[1] ?? "";
}

function extractJsxPropTranslationKey(source, prop) {
  const match = source.match(
    new RegExp(`\\b${prop}=\\{\\s*(?:t\\(\\s*"([^"]+)"\\s*[,)]|<Trans\\s+i18nKey="([^"]+)")`, "u"),
  );
  return match?.[1] ?? match?.[2] ?? "";
}

function extractJsxElementTranslationKey(source, tag, className) {
  return (
    source.match(
      new RegExp(`<${tag}\\s+className="${className}">\\s*<Trans\\s+i18nKey="([^"]+)"`, "u"),
    )?.[1] ?? ""
  );
}

async function readLandingData() {
  const indexHtml = await readFile(paths.indexHtml, "utf8");
  const appSource = await readFile(paths.app, "utf8");
  const sectionsIndexSource = await readFile(path.join(paths.sections, "index.tsx"), "utf8");
  const translations = JSON.parse(await readFile(paths.translations, "utf8"));

  const description = indexHtml.match(
    /<meta\s+name="description"\s+content="([^"]+)"\s*\/?>/u,
  )?.[1];
  if (!description) {
    throw new Error("could not find the landing description in index.html");
  }
  // index.html is static and cannot read translations, so the document head keeps its own English
  // copy; the runtime swaps it per language from `meta.*`. Keep the two from drifting apart.
  if (readCopy(translations, "meta.description") !== translationToSingleLine(description)) {
    throw new Error("index.html description differs from meta.description in the English copy");
  }
  const htmlTitle = indexHtml.match(/<title>([^<]+)<\/title>/u)?.[1];
  if (!htmlTitle || readCopy(translations, "meta.title") !== translationToSingleLine(htmlTitle)) {
    throw new Error("index.html <title> differs from meta.title in the English copy");
  }

  const heroTitleKey = extractJsxElementTranslationKey(appSource, "h1", "title");
  const heroSupportingKey = extractJsxElementTranslationKey(appSource, "p", "sub");
  if (!heroTitleKey || !heroSupportingKey) {
    throw new Error("could not parse the hero from src/App.tsx");
  }

  const sectionFiles = [
    ...sectionsIndexSource.matchAll(/^import\s+\w+\s+from\s+"(?:\.\/|@\/sections\/)([^"]+)";$/gmu),
  ].map((match) => `${match[1]}.tsx`);
  if (sectionFiles.length === 0) {
    throw new Error("could not parse the sections from src/sections/index.tsx");
  }

  // Each section's headline is the answer to one reader question; the question and the eyebrow live
  // in the FAQ list, which also fixes page order.
  const faqSource = await readFile(paths.faq, "utf8");
  const declaredFaqIds = [
    ...(faqSource
      .match(/export const SECTION_IDS = \[([\s\S]*?)\] as const;/u)?.[1]
      .matchAll(/"([^"]+)"/gu) ?? []),
  ].map((match) => match[1]);
  const faqKeysById = new Map(
    [
      ...faqSource.matchAll(
        /(?:"([^"]+)"|([A-Za-z]\w*)):\s*\{\s*eyebrow:\s*t\("([^"]+)"\),\s*question:\s*t\("([^"]+)"\),?\s*\}/gu,
      ),
    ].map(([, quotedId, bareId, eyebrowKey, questionKey]) => [
      quotedId ?? bareId,
      { eyebrowKey, questionKey },
    ]),
  );
  const missingFaqIds = declaredFaqIds.filter((id) => !faqKeysById.has(id));
  if (declaredFaqIds.length === 0 || missingFaqIds.length > 0) {
    throw new Error(
      `could not parse every FAQ entry in src/lib/faq.ts (${declaredFaqIds.length - missingFaqIds.length} of ${declaredFaqIds.length}); keep SECTION_IDS as double-quoted ids and each useSectionCopy entry as { eyebrow: t("key"), question: t("key") }`,
    );
  }

  const answersById = new Map();
  for (const filename of sectionFiles) {
    const source = await readFile(path.join(paths.sections, filename), "utf8");
    const id = extractJsxStringProp(source, "id");
    const titleKey = extractJsxPropTranslationKey(source, "title");
    const supportingKey = extractJsxPropTranslationKey(source, "supporting");
    // `supporting` is a required Section prop, so a missing key means the source was written in a
    // shape the parser does not accept, not that the section has none.
    if (!id || !titleKey || !supportingKey) {
      throw new Error(`could not parse the section metadata in src/sections/${filename}`);
    }
    answersById.set(id, {
      supporting: readCopy(translations, supportingKey),
      title: readCopy(translations, titleKey),
    });
  }

  const sections = declaredFaqIds.map((id) => {
    const answer = answersById.get(id);
    if (!answer) {
      throw new Error(`FAQ entry ${id} has no rendered section in src/sections`);
    }
    answersById.delete(id);
    const { eyebrowKey, questionKey } = faqKeysById.get(id);

    return {
      description: [readCopy(translations, questionKey), answer.title, answer.supporting]
        .filter(Boolean)
        .join(" "),
      title: readCopy(translations, eyebrowKey),
      url: `${chainOrigin}/#${id}`,
    };
  });
  if (answersById.size > 0) {
    throw new Error(`sections missing from the FAQ list: ${[...answersById.keys()].join(", ")}`);
  }

  return {
    description,
    heroSupporting: readCopy(translations, heroSupportingKey),
    heroTitle: readCopy(translations, heroTitleKey),
    sections,
  };
}

function renderBulletList(entries) {
  return entries
    .map((entry) => `- [${entry.title}](${entry.url}): ${entry.description}`)
    .join("\n");
}

function renderReadmeCorpus(readmes) {
  return readmes
    .map((readme) =>
      [
        `### ${readme.title}`,
        "",
        `Repository: ${readme.repo}`,
        `Source: ${readme.url}`,
        ...(readme.description ? [`Description: ${readme.description}`, ""] : [""]),
        readme.content,
      ].join("\n"),
    )
    .join("\n\n");
}

function buildLlms(landing) {
  return collapseBlankLines(`
# Bitsocial Chain

> ${landing.description}

Use \`${chainOrigin}/\` for the official BSO and Bitsocial Chain landing page. The current immutable BSO token is live on Ethereum; the Bitsocial Chain L2 and later roadmap phases are proposed infrastructure unless the page explicitly says otherwise.

## Landing page

- [Bitsocial Chain home](${chainOrigin}/): ${landing.heroTitle}. ${landing.heroSupporting}
${renderBulletList(landing.sections)}

## Official docs

- [Bitsocial Chain](${docsOrigin}/bitsocial-network/): Phase 3 architecture and economic-layer overview.
- [BSO Token History](${docsOrigin}/token-history/): Verifiable history of BSO and its immutable Ethereum contract.
- [Bitsocial Chain proof of concept](https://github.com/${proofOfConceptRepo}#readme): Working .bso name registry derived from Ethereum L1 history, with its stated limitations.

## Optional

- [llms-full.txt](${chainOrigin}/llms-full.txt): Inline Chain-focused context plus the relevant official docs and the proof-of-concept README.
- [Main Bitsocial llms.txt](${siteOrigin}/llms.txt): Network-wide routing index for Bitsocial apps, docs, and public surfaces.
`);
}

function buildLlmsFull(landing, docs, proofOfConceptReadme) {
  return collapseBlankLines(`
# Bitsocial Chain

> ${landing.description}

This file expands \`${chainOrigin}/llms.txt\` with the Chain landing-page map, the related official Bitsocial Chain and BSO history docs, and the Bitsocial Chain proof-of-concept README.

Interpret roadmap status literally: the immutable BSO token is live on Ethereum, while Bitsocial Chain and later infrastructure remain proposed unless an official source explicitly marks them live.

## Hero

Source: ${chainOrigin}/

${landing.heroTitle}

${landing.heroSupporting}

## Landing page map

- [Bitsocial Chain home](${chainOrigin}/): ${landing.description}
${renderBulletList(landing.sections)}

## Related official docs

${renderBulletList(docs)}

## Inline docs corpus

${docs.map((doc) => doc.block).join("\n\n")}

## Proof of concept README

The first Bitsocial Chain artifact. It describes how the proposed chain derives state from Ethereum and what it does not prove yet.

${renderReadmeCorpus([proofOfConceptReadme])}
`);
}

function validateOutput(name, contents, landing) {
  const problems = [];
  if (!contents.startsWith("# ")) problems.push("does not start with an H1");
  if (!/^>\s+\S/mu.test(contents)) problems.push("has no summary blockquote");

  const relativeLinks = [...contents.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/gu)]
    .map((match) => match[1].trim().split(/\s/u, 1)[0])
    .filter((target) => !isAbsoluteOrLocalAnchor(target));
  if (relativeLinks.length > 0) {
    problems.push(`has relative links: ${relativeLinks.join(", ")}`);
  }

  for (const [label, pattern] of forbiddenPatterns) {
    if (pattern.test(contents)) problems.push(`contains a ${label}`);
  }
  for (const section of landing.sections) {
    if (!contents.includes(section.url)) problems.push(`omits ${section.url}`);
  }

  if (problems.length > 0) {
    throw new Error(`${name} ${problems.join("; ")}`);
  }
}

function firstDifferentLine(expected, actual) {
  const expectedLines = expected.split("\n");
  const actualLines = actual.split("\n");
  const index = expectedLines.findIndex((line, i) => line !== actualLines[i]);
  return index === -1 ? actualLines.length + 1 : index + 1;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const unknown = [...args].filter((arg) => arg !== "--check" && arg !== "--offline");
  if (unknown.length > 0) {
    throw new Error(`unknown argument ${unknown.join(", ")}; expected --check or --offline`);
  }
  const check = args.has("--check");

  const landing = await readLandingData();
  const docs =
    check || args.has("--offline") ? await readInlinedChainDocs() : await fetchChainDocs();
  const outputs = [
    ["public/llms.txt", paths.llms, `${buildLlms(landing)}\n`],
    [
      "public/llms-full.txt",
      paths.llmsFull,
      `${buildLlmsFull(landing, docs, await readProofOfConceptReadme())}\n`,
    ],
  ];
  for (const [name, , contents] of outputs) validateOutput(name, contents, landing);

  // The next offline run reads the docs back out of this file, so make sure it can: a heading in a
  // fetched doc that matches a corpus boundary would otherwise only fail on that later run.
  let reread;
  try {
    reread = extractDocBlocks(
      outputs[1][2],
      "Inline docs corpus",
      "Proof of concept README",
      "the rendered public/llms-full.txt",
    );
  } catch {
    reread = [];
  }
  if (docs.some((doc, index) => reread[index]?.block !== doc.block)) {
    throw new Error(
      "an inlined doc contains a heading that collides with the llms-full.txt corpus boundaries; nothing was written",
    );
  }

  if (!check) {
    for (const [name, outputPath, contents] of outputs) {
      await writeFile(outputPath, contents);
      log(`wrote ${name}`);
    }
    return;
  }

  const stale = [];
  for (const [name, outputPath, contents] of outputs) {
    const current = await readFile(outputPath, "utf8").catch(() => "");
    if (current !== contents) {
      stale.push(`${name} (first difference at line ${firstDifferentLine(contents, current)})`);
    }
  }
  if (stale.length > 0) {
    throw new Error(
      `out of date: ${stale.join(", ")}. Run \`corepack yarn llms\` from site/ (or \`corepack yarn llms --offline\` without network access) and commit the result.`,
    );
  }
  log("public/llms.txt and public/llms-full.txt are up to date");
}

main().catch((error) => {
  console.error(`[llms] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
