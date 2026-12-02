#!/usr/bin/env node
import { lstat, unlink } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  translationQuestions,
  TRANSLATION_RUBRIC_VERSION,
  structuralIssues,
} from "./translations.mjs";
import { validateEvaluationCorpus } from "./translation-evaluation.mjs";
import {
  blankReview,
  createReviewQueue,
  selectReview,
  readReviewJson,
  writeReviewJson,
  reviewHash,
  reviewJsonFits,
} from "./review-handoff.mjs";

export function prepareTranslationReview(items, { corpusId = "translation-blind-v1" } = {}) {
  const queue = createReviewQueue({
    kind: "translation",
    corpusId,
    rubric: {
      version: TRANSLATION_RUBRIC_VERSION,
      sourceSha256: reviewHash(translationQuestions()),
      text:
        "Compare the English source with the Italian translation in its supplied context. Label pass only when meaning, negation, qualifications, scope, and terminology are preserved and placeholders/markup remain valid. Flag a material error, untranslated ordinary text, or missing content. Brand names may remain unchanged. Prefer semantic correctness over stylistic preference. Choose uncertain / needs context if you cannot judge confidently. These are actual repository strings selected deterministically, not representative user traffic.\n\nExact current evaluator questions:\n" +
        JSON.stringify(translationQuestions(), null, 2),
    },
    items,
  });
  // Import rejects a corpus over the limit, so reject the queue before anyone reviews it if the
  // largest corpus a review can produce would not fit: every item decided with the longer label,
  // by the longest allowed reviewer ID.
  const largest = {
    ...blankReview(queue),
    reviewerId: "x".repeat(80),
    reviewedAt: "2000-01-01",
    independentOfModelOutput: true,
  };
  largest.labels.forEach((row) => {
    row.label = "flagged";
  });
  importTranslationReview(queue, { schemaVersion: 1, reviews: [largest] });
  return queue;
}

export function importTranslationReview(queue, bundle) {
  if (queue.kind !== "translation") throw new Error("Expected translation queue");
  const manifest = selectReview(queue, bundle);
  const labeled = manifest.items.filter((item) => item.state === "labeled");
  const sourceKind = queue.items[0].source.kind;
  const corpus = labeled.length
    ? {
        schemaVersion: 1,
        corpusId: queue.corpusId,
        provenance: {
          kind: sourceKind === "synthetic" ? "synthetic" : "independently-reviewed",
          authoredBy: manifest.reviewer.id,
          sourceKind,
          queueSha256: manifest.queueSha256,
          rubricSha256: manifest.rubricSha256,
          model: manifest.model,
        },
        pairs: labeled.map((item) => ({
          key: item.id,
          ...item.content,
          path: `${item.source.repository}/${item.source.translationPath ?? item.source.path}`,
          expected: item.label,
          category: structuralIssues(item.content).length ? "structural" : "human-review",
          group: item.group,
          split: item.split,
          review: {
            labelSource: "human",
            reviewer: manifest.reviewer.id,
            reviewedAt: manifest.reviewer.reviewedAt,
            independentOfModelOutput: true,
            contentSha256: item.contentSha256,
          },
          sourceProvenance: item.source,
        })),
      }
    : null;
  if (corpus) validateEvaluationCorpus(corpus);
  // Import adds provenance to every pair, so a queue under the limit can still produce a corpus
  // that translations-eval refuses. Queues saved before the handoff check, or built directly with
  // createReviewQueue, reach this point unchecked.
  if (corpus && !reviewJsonFits(corpus))
    throw new Error(
      "Review queue would produce an evaluator corpus over the 4 MiB import limit; split it into smaller queues",
    );
  return { corpus, manifest };
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      help: { type: "boolean" },
      queue: { type: "string" },
      review: { type: "string" },
      out: { type: "string" },
    },
  });
  if (values.help) {
    console.log(
      "Offline import: node scripts/jev/translations-review.mjs --queue translations-queue.json --review bitsocial-human-review.json --out new-output-prefix\nWrites decided-only evaluator corpus and complete pending/provenance manifest; never overwrites files. Export API: prepareTranslationReview + reviewHtml from review-handoff.mjs.",
    );
    return;
  }
  if (!values.queue || !values.review || !values.out)
    throw new Error("Explicit queue, review bundle, and new output prefix required");
  const result = importTranslationReview(
    await readReviewJson(values.queue),
    await readReviewJson(values.review),
  );
  const outputs = Object.entries(result).map(([name, value]) => [
    `${values.out}.${name}.json`,
    value,
  ]);
  // Both paths must be unused, even one this import leaves unwritten, so a reused prefix cannot
  // pair a new corpus with an earlier manifest. A write that still fails takes back the ones before.
  const taken = (file) =>
    lstat(file).then(
      () => true,
      (error) => error.code !== "ENOENT",
    );
  for (const [file] of outputs)
    if (await taken(file)) throw new Error("Output path already exists");
  const written = [];
  try {
    for (const [file, value] of outputs) {
      if (value === null) continue;
      await writeReviewJson(file, value);
      written.push(file);
    }
  } catch (error) {
    await Promise.all(written.map((file) => unlink(file)));
    throw error;
  }
  console.log(
    JSON.stringify({
      outputPrefix: values.out,
      ...result.manifest.summary,
      accuracy: "unmeasured",
    }),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error(
      "Review import failed: check queue identity, reviewer fields, labels, the 4 MiB corpus limit, and unused output paths. No accuracy result was produced.",
    );
    process.exitCode = 1;
  });
