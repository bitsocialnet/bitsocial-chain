import test from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  prepareTranslationReview,
  importTranslationReview,
  main,
} from "../translations-review.mjs";
import {
  blankReview,
  createReviewQueue,
  readReviewJson,
  validateReviewQueue,
  writeReviewJson,
} from "../review-handoff.mjs";
import {
  validateEvaluationCorpus,
  selectEvaluationPairs,
  evaluationMetrics,
} from "../translation-evaluation.mjs";
import { readTranslationJson } from "../translations.mjs";
const source = {
  kind: "repository",
  repository: "test-repo",
  commit: "a".repeat(40),
  path: "public/translations/en/default.json",
  translationPath: "public/translations/it/default.json",
  key: "test",
};
const queue = () =>
  prepareTranslationReview(
    ["calibration", "holdout"].map((split, index) => ({
      source: { ...source, key: `test-${index}` },
      content: { source: `Source ${index}`, translation: `Traduzione ${index}`, locale: "it" },
      group: `group-${index}`,
      split,
    })),
  );

test("translation answers import through existing evaluator with human source provenance", () => {
  const q = queue(),
    review = {
      ...blankReview(q),
      reviewerId: "test-human",
      reviewedAt: "2026-09-21",
      independentOfModelOutput: true,
    };
  review.labels.forEach((row) => {
    row.label = "pass";
  });
  const result = importTranslationReview(q, { schemaVersion: 1, reviews: [review] });
  const validated = validateEvaluationCorpus(result.corpus);
  assert.equal(validated.metadata.independentlyReviewed, true);
  assert.equal(result.corpus.provenance.sourceKind, "repository");
  assert.equal(result.corpus.provenance.model, null);
  assert.equal(selectEvaluationPairs(validated, { split: "holdout" }).labels.length, 1);
  assert.equal(result.corpus.pairs[0].sourceProvenance.commit, source.commit);
});
test("uncertain holdout stays pending and never counts as an expected pass", () => {
  const q = queue(),
    review = {
      ...blankReview(q),
      reviewerId: "test-human",
      reviewedAt: "2026-09-21",
      independentOfModelOutput: true,
    };
  review.labels[0].label = "flagged";
  review.labels[1].label = "uncertain";
  const result = importTranslationReview(q, { schemaVersion: 1, reviews: [review] });
  assert.deepEqual(result.manifest.summary, { total: 2, labeled: 1, pending: 1 });
  assert.equal(result.manifest.items[1].split, "holdout");
  const metrics = evaluationMetrics(result.corpus.pairs, []);
  assert.equal(metrics.cases, 1);
  assert.equal(metrics.expectedIssues, 1);
  assert.equal(metrics.expectedGood, 0);
  assert.throws(
    () => selectEvaluationPairs(validateEvaluationCorpus(result.corpus), { split: "holdout" }),
    /Select/,
  );
});
test("human-reviewed synthetic translations remain synthetic", () => {
  const q = prepareTranslationReview([
    {
      source: { ...source, kind: "synthetic" },
      content: { source: "Example", translation: "Esempio", locale: "it" },
      group: "one",
      split: "calibration",
    },
  ]);
  const review = {
    ...blankReview(q),
    reviewerId: "test-human",
    reviewedAt: "2026-09-21",
    independentOfModelOutput: true,
  };
  review.labels[0].label = "pass";
  assert.equal(
    importTranslationReview(q, { schemaVersion: 1, reviews: [review] }).corpus.provenance.kind,
    "synthetic",
  );
});

test("deterministic placeholder failure is excluded from semantic-only calibration", async () => {
  const { evaluateTranslationPairs } = await import("../translations-eval.mjs");
  const q = prepareTranslationReview([
    {
      source,
      content: { source: "Hello {{name}}", translation: "Ciao", locale: "it" },
      group: "placeholder",
      split: "calibration",
    },
  ]);
  const review = {
    ...blankReview(q),
    reviewerId: "test-human",
    reviewedAt: "2026-09-21",
    independentOfModelOutput: true,
  };
  review.labels[0].label = "flagged";
  const { corpus } = importTranslationReview(q, { schemaVersion: 1, reviews: [review] });
  const selected = selectEvaluationPairs(validateEvaluationCorpus(corpus));
  let calls = 0;
  const result = await evaluateTranslationPairs(selected.pairs, selected.labels, {
    live: true,
    model: "jev-1.0.0",
    client: {
      ask() {
        calls++;
        throw new Error("Unexpected request");
      },
    },
  });
  assert.equal(calls, 0);
  assert.equal(corpus.pairs[0].category, "structural");
  assert.equal(result.evaluation.allChecks.detected, 1);
  assert.equal(result.evaluation.semanticOnly.cases, 0);
  assert.equal(
    result.evaluation.calibration.thresholds.every((row) => row.cases === 0),
    true,
  );
});

test("a reused output prefix fails before writing a corpus beside the earlier manifest", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "translation-review-import-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  t.mock.method(console, "log", () => {});
  const q = queue(),
    pending = {
      ...blankReview(q),
      reviewerId: "test-human",
      reviewedAt: "2026-09-21",
      independentOfModelOutput: true,
    },
    decided = { ...pending, labels: pending.labels.map((row) => ({ ...row, label: "pass" })) };
  const files = {
    queue: join(directory, "queue.json"),
    pending: join(directory, "pending.json"),
    decided: join(directory, "decided.json"),
  };
  await writeFile(files.queue, JSON.stringify(q));
  await writeFile(files.pending, JSON.stringify({ schemaVersion: 1, reviews: [pending] }));
  await writeFile(files.decided, JSON.stringify({ schemaVersion: 1, reviews: [decided] }));
  const out = join(directory, "review");
  const run = (review) => main(["--queue", files.queue, "--review", review, "--out", out]);

  // Nothing decided yet: only the manifest is written.
  await run(files.pending);
  const manifest = await readFile(`${out}.manifest.json`, "utf8");
  await assert.rejects(access(`${out}.corpus.json`), { code: "ENOENT" });

  await assert.rejects(run(files.decided));
  await assert.rejects(access(`${out}.corpus.json`), { code: "ENOENT" });
  assert.equal(await readFile(`${out}.manifest.json`, "utf8"), manifest);
});

test("the same English source in another locale cannot cross frozen splits", () => {
  const remove = (locale, translation, split) => ({
    source: {
      ...source,
      key: `remove-${locale}`,
      translationPath: `public/translations/${locale}/default.json`,
    },
    content: { source: "Only moderators can remove this post.", translation, locale },
    group: `remove-${locale}`,
    split,
  });
  const italian = remove("it", "Solo i moderatori possono rimuovere questo post.", "calibration");
  const french = (split) =>
    remove("fr", "Seuls les modérateurs peuvent supprimer cette publication.", split);
  assert.throws(
    () => prepareTranslationReview([italian, french("holdout")]),
    /cross frozen splits/,
  );
  assert.equal(prepareTranslationReview([italian, french("calibration")]).items.length, 2);
});

// Items within every character limit whose three-byte characters approach 4 MiB of JSON.
const longItems = (count, length) =>
  Array.from({ length: count }, (_, index) => ({
    source: { ...source, key: `long-${index}` },
    content: {
      source: `${index} ${"€".repeat(length)}`,
      translation: "€".repeat(length),
      locale: "it",
    },
    group: `long-${index}`,
    split: "calibration",
  }));

test("a queue over the 4 MiB import limit is rejected before handoff", async (t) => {
  const items = (count) => longItems(count, 9000);
  assert.throws(() => prepareTranslationReview(items(100)), /queue exceeds the 4 MiB import limit/);

  const directory = await mkdtemp(join(tmpdir(), "translation-review-limit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const half = prepareTranslationReview(items(50));
  await writeReviewJson(join(directory, "queue.json"), half);
  assert.equal(
    validateReviewQueue(await readReviewJson(join(directory, "queue.json"))).queueSha256,
    half.queueSha256,
  );
});

test("a queue whose reviewed corpus would exceed 4 MiB is rejected before handoff", async (t) => {
  // This queue fits, but the provenance import adds to each pair pushes its corpus over the limit.
  assert.throws(
    () => prepareTranslationReview(longItems(75, 9180)),
    /evaluator corpus over the 4 MiB import limit/,
  );

  // An accepted queue just under that size yields a corpus translations-eval can read, even when
  // every item is decided by a reviewer with the longest allowed ID.
  const q = prepareTranslationReview(longItems(75, 9140));
  const review = {
    ...blankReview(q),
    reviewerId: "r".repeat(80),
    reviewedAt: "2026-12-02",
    independentOfModelOutput: true,
  };
  review.labels.forEach((row) => {
    row.label = "flagged";
  });
  const { corpus } = importTranslationReview(q, { schemaVersion: 1, reviews: [review] });
  const directory = await mkdtemp(join(tmpdir(), "translation-review-corpus-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeReviewJson(join(directory, "corpus.json"), corpus);
  const read = await readTranslationJson(join(directory, "corpus.json"));
  assert.equal(validateEvaluationCorpus(read).pairs.length, 75);
});

test("import refuses an oversized corpus from a queue the handoff check never saw", async (t) => {
  // createReviewQueue alone, like a queue saved before the handoff check, only limits queue size.
  const q = createReviewQueue({
    kind: "translation",
    corpusId: "translation-blind-v1",
    rubric: { version: "test-v1", text: "Test rubric", sourceSha256: "a".repeat(64) },
    items: longItems(75, 9200),
  });
  const review = {
    ...blankReview(q),
    reviewerId: "test-human",
    reviewedAt: "2026-12-02",
    independentOfModelOutput: true,
  };
  review.labels.forEach((row) => {
    row.label = "flagged";
  });
  const bundle = { schemaVersion: 1, reviews: [review] };
  assert.throws(
    () => importTranslationReview(q, bundle),
    /evaluator corpus over the 4 MiB import limit/,
  );

  // The CLI fails before writing either output.
  const directory = await mkdtemp(join(tmpdir(), "translation-review-import-limit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = { queue: join(directory, "queue.json"), review: join(directory, "review.json") };
  await writeReviewJson(files.queue, q);
  await writeReviewJson(files.review, bundle);
  const out = join(directory, "review");
  await assert.rejects(
    main(["--queue", files.queue, "--review", files.review, "--out", out]),
    /evaluator corpus over the 4 MiB import limit/,
  );
  await assert.rejects(access(`${out}.manifest.json`), { code: "ENOENT" });
  await assert.rejects(access(`${out}.corpus.json`), { code: "ENOENT" });
});
