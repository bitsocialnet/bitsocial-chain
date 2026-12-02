import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from "./key-address.ts";
      export * from "./editor-plan.ts";
      export { extractBlockscoutNextUniqueToken, GRACE_PERIOD, ownedNameFrom } from "./registry.ts";
    `,
    resolveDir: path.join(repoRoot, "src/lib/names"),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  alias: { "@": path.join(repoRoot, "src") },
  define: { "import.meta.env.DEV": "false", "import.meta.env": "{}" },
  write: false,
});

const {
  buildEditorPlan,
  createEditorDraft,
  extractBlockscoutNextUniqueToken,
  GRACE_PERIOD,
  isKeyAddress,
  ownedNameFrom,
  parseBitsocialRecord,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

const VALID_KEY = "12D3KooWNsF2eMrdw3YFPycAaFEvZ9Eq3ekhNL3vrAAfN6dAwXLp";
const SECOND_KEY = "12D3KooWG8zCqZ8bJ3P6m8F5p7T8M3k5L8q9R2w4V6n7B8x9C1d2";
const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";
const ZERO = "0x0000000000000000000000000000000000000000";

test("parseBitsocialRecord accepts a bare key address and optional BSIP-10 metadata", () => {
  assert.equal(isKeyAddress(VALID_KEY), true);
  assert.equal(isKeyAddress("not-a-key"), false);

  const bare = parseBitsocialRecord(VALID_KEY);
  assert.deepEqual(bare, { ok: true, parsed: { publicKey: VALID_KEY, metadata: [] } });

  const withMeta = parseBitsocialRecord(`${VALID_KEY}; lang=en ; role=mod`);
  assert.deepEqual(withMeta, {
    ok: true,
    parsed: {
      publicKey: VALID_KEY,
      metadata: [
        { key: "lang", value: "en" },
        { key: "role", value: "mod" },
      ],
    },
  });
});

test("parseBitsocialRecord rejects malformed segments, reserved publicKey, and duplicate keys", () => {
  assert.deepEqual(parseBitsocialRecord("abc"), { ok: false, reason: "invalidKey" });
  assert.deepEqual(parseBitsocialRecord(`${VALID_KEY};badsegment`), {
    ok: false,
    reason: "invalidSegment",
  });
  assert.deepEqual(parseBitsocialRecord(`${VALID_KEY};publicKey=foo`), {
    ok: false,
    reason: "reservedKey",
  });
  assert.deepEqual(parseBitsocialRecord(`${VALID_KEY};lang=en;lang=fr`), {
    ok: false,
    reason: "duplicateKey",
  });
});

test("buildEditorPlan produces no changes for an untouched snapshot", () => {
  const snapshot = {
    owner: OWNER,
    bitsocial: VALID_KEY,
    resolvedAddress: OWNER,
    customRecords: [{ key: "url", value: "https://bitsocial.net" }],
  };
  const plan = buildEditorPlan(snapshot, createEditorDraft(snapshot));
  assert.equal(plan.hasErrors, false);
  assert.deepEqual(plan.changes, []);
});

test("buildEditorPlan supports setting, updating, and clearing the bitsocial record", () => {
  const emptySnapshot = {
    owner: OWNER,
    bitsocial: "",
    resolvedAddress: OWNER,
    customRecords: [],
  };
  const draft = createEditorDraft(emptySnapshot);
  draft.bitsocial = `  ${VALID_KEY}  `;
  const setPlan = buildEditorPlan(emptySnapshot, draft);
  assert.equal(setPlan.hasErrors, false);
  assert.deepEqual(setPlan.changes, [
    { id: "text:bitsocial", kind: "bitsocial", key: "bitsocial", before: "", after: VALID_KEY },
  ]);

  const setSnapshot = { ...emptySnapshot, bitsocial: VALID_KEY };
  const clearDraft = createEditorDraft(setSnapshot);
  clearDraft.bitsocial = "";
  const clearPlan = buildEditorPlan(setSnapshot, clearDraft);
  assert.equal(clearPlan.hasErrors, false);
  assert.deepEqual(clearPlan.changes, [
    { id: "text:bitsocial", kind: "bitsocial", key: "bitsocial", before: VALID_KEY, after: "" },
  ]);

  const badDraft = createEditorDraft(setSnapshot);
  badDraft.bitsocial = "12D3KooWtooShort";
  const badPlan = buildEditorPlan(setSnapshot, badDraft);
  assert.equal(badPlan.hasErrors, true);
  assert.equal(badPlan.bitsocialError, "invalidKey");
  assert.deepEqual(badPlan.changes, []);
});

test("buildEditorPlan handles custom text records, removals, reserved key, and duplicates", () => {
  const snapshot = {
    owner: OWNER,
    bitsocial: VALID_KEY,
    resolvedAddress: OWNER,
    customRecords: [
      { key: "description", value: "old" },
      { key: "url", value: "https://example.com" },
    ],
  };
  const draft = createEditorDraft(snapshot);
  // Update description, clear url, add avatar, and leave one blank row untouched
  draft.customRows[0].value = "new";
  draft.customRows[1].value = "";
  draft.customRows.push(
    { id: "new-1", originalKey: null, key: "avatar", value: "ipfs://cid" },
    { id: "new-blank", originalKey: null, key: "", value: "" },
  );
  const plan = buildEditorPlan(snapshot, draft);
  assert.equal(plan.hasErrors, false);
  assert.deepEqual(plan.changes, [
    { id: "text:avatar", kind: "text", key: "avatar", before: "", after: "ipfs://cid" },
    { id: "text:description", kind: "text", key: "description", before: "old", after: "new" },
    { id: "text:url", kind: "text", key: "url", before: "https://example.com", after: "" },
  ]);

  // Reserved bitsocial key and duplicates are rejected
  const invalidDraft = createEditorDraft(snapshot);
  invalidDraft.customRows.push(
    { id: "bad-reserved", originalKey: null, key: "bitsocial", value: SECOND_KEY },
    { id: "bad-dup", originalKey: null, key: "url", value: "https://other.com" },
  );
  const invalidPlan = buildEditorPlan(snapshot, invalidDraft);
  assert.equal(invalidPlan.hasErrors, true);
  assert.equal(invalidPlan.customRowErrors["bad-reserved"], "reservedBitsocial");
  assert.equal(invalidPlan.customRowErrors["bad-dup"], "duplicateKey");
});

test("buildEditorPlan allows clearing an unknown custom key when log discovery failed", () => {
  const snapshot = {
    owner: OWNER,
    bitsocial: "",
    resolvedAddress: OWNER,
    customRecords: [],
  };
  const draft = createEditorDraft(snapshot);
  draft.customRows.push({ id: "clear-me", originalKey: null, key: "twitter", value: "" });

  const strictPlan = buildEditorPlan(snapshot, draft);
  assert.equal(strictPlan.hasErrors, true);
  assert.equal(strictPlan.customRowErrors["clear-me"], "emptyValue");

  const fallbackPlan = buildEditorPlan(snapshot, draft, { allowClearingUnknown: true });
  assert.equal(fallbackPlan.hasErrors, false);
  assert.deepEqual(fallbackPlan.changes, [
    { id: "text:twitter", kind: "text", key: "twitter", before: "", after: "" },
  ]);
});

test("buildEditorPlan handles custom ETH address and resetting to owner", () => {
  const defaultSnapshot = {
    owner: OWNER,
    bitsocial: "",
    resolvedAddress: OWNER,
    customRecords: [],
  };
  // Setting the owner's own address when already default is a no-op.
  const sameOwnerDraft = createEditorDraft(defaultSnapshot);
  sameOwnerDraft.ethAddress = OWNER.toLowerCase();
  assert.deepEqual(buildEditorPlan(defaultSnapshot, sameOwnerDraft).changes, []);

  // Setting a custom address produces setAddr(OTHER).
  const customDraft = createEditorDraft(defaultSnapshot);
  customDraft.ethAddress = OTHER.toLowerCase();
  const customPlan = buildEditorPlan(defaultSnapshot, customDraft);
  assert.equal(customPlan.hasErrors, false);
  assert.deepEqual(customPlan.changes, [
    { id: "addr:eth", kind: "addr", before: null, after: OTHER, callAddress: OTHER },
  ]);

  // Clearing a custom address resets via zeroAddress.
  const customSnapshot = { ...defaultSnapshot, resolvedAddress: OTHER };
  const resetDraft = createEditorDraft(customSnapshot);
  resetDraft.ethAddress = "";
  const resetPlan = buildEditorPlan(customSnapshot, resetDraft);
  assert.equal(resetPlan.hasErrors, false);
  assert.deepEqual(resetPlan.changes, [
    { id: "addr:eth", kind: "addr", before: OTHER, after: null, callAddress: ZERO },
  ]);

  // Invalid address flags ethAddressError.
  const badDraft = createEditorDraft(defaultSnapshot);
  badDraft.ethAddress = "0x1234";
  const badPlan = buildEditorPlan(defaultSnapshot, badDraft);
  assert.equal(badPlan.hasErrors, true);
  assert.equal(badPlan.ethAddressError, true);
});

test("extractBlockscoutNextUniqueToken preserves 256-bit token IDs without float precision loss", () => {
  const tokenId = "44720000852031025108506885004858667019534925063818350053619234527739798949260";
  const raw = `{"items":[],"next_page_params":{"holder_address_hash":"0x1308","unique_token":${tokenId}}}`;
  assert.equal(extractBlockscoutNextUniqueToken(raw), tokenId);
  assert.equal(extractBlockscoutNextUniqueToken(`{"items":[],"next_page_params":null}`), null);
});

test("ownedNameFrom lists only names the wallet holds and can still manage or renew", () => {
  const now = 1_800_000_000;
  const topLevel = {
    tokenId: 1n,
    owner: OWNER,
    holder: OWNER,
    label: "pkcjs",
    parent: 0n,
    expiresAt: now + 100,
    fullName: "pkcjs.bso",
    resolved: OWNER,
    now,
  };
  assert.deepEqual(ownedNameFrom(topLevel), {
    tokenId: 1n,
    fullName: "pkcjs.bso",
    topLevelLabel: "pkcjs",
    status: "active",
    expiresAt: now + 100,
  });
  // Blockscout can still list a token after it moves: the live holder decides.
  assert.equal(ownedNameFrom({ ...topLevel, holder: OTHER }), null);
  // Expired names stay listed (as grace) until the grace period ends, so they can be renewed.
  const expired = { ...topLevel, expiresAt: now - 100, resolved: ZERO };
  assert.equal(ownedNameFrom(expired)?.status, "grace");
  assert.equal(ownedNameFrom({ ...expired, expiresAt: now - GRACE_PERIOD - 1 }), null);

  const subname = {
    ...topLevel,
    tokenId: 2n,
    label: "registry",
    parent: 3n,
    expiresAt: 0,
    fullName: "registry.bitsocialbot.bso",
  };
  assert.deepEqual(ownedNameFrom(subname), {
    tokenId: 2n,
    fullName: "registry.bitsocialbot.bso",
    topLevelLabel: null,
    status: "active",
    expiresAt: null,
  });
  // A subname whose parent expired or was registered again no longer resolves.
  assert.equal(ownedNameFrom({ ...subname, resolved: ZERO }), null);
  assert.equal(ownedNameFrom({ ...subname, fullName: "" }), null);
});

test("buildEditorPlan leaves untouched records written by other tools alone", () => {
  const snapshot = {
    owner: OWNER,
    bitsocial: "legacy-value",
    resolvedAddress: OWNER,
    customRecords: [{ key: " url ", value: "https://example.com " }],
  };
  const draft = createEditorDraft(snapshot);
  draft.ethAddress = OTHER;
  const plan = buildEditorPlan(snapshot, draft);
  // The invalid record still shows its error, but only the edited address is planned or blocked.
  assert.equal(plan.bitsocialError, "invalidKey");
  assert.equal(plan.hasErrors, false);
  assert.deepEqual(plan.changes, [
    { id: "addr:eth", kind: "addr", before: null, after: OTHER, callAddress: OTHER },
  ]);

  // Editing the invalid record into another invalid value blocks the save.
  draft.bitsocial = "still-legacy";
  assert.equal(buildEditorPlan(snapshot, draft).hasErrors, true);

  // Editing a padded value writes the trimmed one under the stored key.
  const edited = createEditorDraft(snapshot);
  edited.customRows[0].value = " https://example.org ";
  assert.deepEqual(buildEditorPlan(snapshot, edited).changes, [
    {
      id: "text: url ",
      kind: "text",
      key: " url ",
      before: "https://example.com ",
      after: "https://example.org",
    },
  ]);
});

test("buildEditorPlan treats the zero address like a blank ETH address", () => {
  const customSnapshot = { owner: OWNER, bitsocial: "", resolvedAddress: OTHER, customRecords: [] };
  const draft = createEditorDraft(customSnapshot);
  draft.ethAddress = ZERO;
  assert.deepEqual(buildEditorPlan(customSnapshot, draft).changes, [
    { id: "addr:eth", kind: "addr", before: OTHER, after: null, callAddress: ZERO },
  ]);

  const defaultSnapshot = { ...customSnapshot, resolvedAddress: OWNER };
  const noop = createEditorDraft(defaultSnapshot);
  noop.ethAddress = ZERO;
  assert.deepEqual(buildEditorPlan(defaultSnapshot, noop).changes, []);
});
