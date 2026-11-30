import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../generate-llms-files.mjs", import.meta.url));

// The llms files are committed build output of the English copy, the section structure and the
// repository README, so a copy edit without a regeneration would otherwise ship stale context to
// every assistant the FAQ's Ask row primes with them.
test("public/llms.txt and public/llms-full.txt match the page they describe", () => {
  const result = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
