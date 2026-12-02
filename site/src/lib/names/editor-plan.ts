import { type Address, getAddress, isAddress, isAddressEqual, zeroAddress } from "viem";
import { type BitsocialRecordValidation, parseBitsocialRecord, RECORD_KEY } from "./key-address";
import type { TextRecordEntry } from "./registry";

export type CustomRowDraft = {
  id: string;
  /** Original on-chain key if this row loaded from the chain; null for a newly added row. */
  originalKey: string | null;
  key: string;
  value: string;
};

export type CustomRowProblem = "emptyKey" | "reservedBitsocial" | "duplicateKey" | "emptyValue";

export type EditorSnapshot = {
  owner: Address;
  bitsocial: string;
  resolvedAddress: Address;
  customRecords: TextRecordEntry[];
};

export type EditorDraft = {
  bitsocial: string;
  ethAddress: string;
  customRows: CustomRowDraft[];
};

export type RecordChange =
  | {
      id: string;
      kind: "bitsocial";
      key: typeof RECORD_KEY;
      before: string;
      after: string;
    }
  | {
      id: string;
      kind: "text";
      key: string;
      before: string;
      after: string;
    }
  | {
      id: string;
      kind: "addr";
      before: Address | null;
      after: Address | null;
      callAddress: Address;
    };

export type EditorPlan = {
  bitsocialError: Extract<BitsocialRecordValidation, { ok: false }>["reason"] | null;
  ethAddressError: boolean;
  customRowErrors: Record<string, CustomRowProblem>;
  hasErrors: boolean;
  changes: RecordChange[];
};

/**
 * The custom ETH address currently set on chain, or null when the name resolves to its owner
 * (which is the registry's default whenever no override is stored).
 */
export function explicitEthAddress(owner: Address, resolvedAddress: Address): Address | null {
  return isAddressEqual(resolvedAddress, owner) ? null : getAddress(resolvedAddress);
}

/** Creates the initial editable draft from the live on-chain snapshot. */
export function createEditorDraft(snapshot: EditorSnapshot): EditorDraft {
  const customEth = explicitEthAddress(snapshot.owner, snapshot.resolvedAddress);
  return {
    bitsocial: snapshot.bitsocial,
    ethAddress: customEth ?? "",
    customRows: snapshot.customRecords.map((entry, index) => ({
      id: `existing-${index}-${entry.key}`,
      originalKey: entry.key,
      key: entry.key,
      value: entry.value,
    })),
  };
}

/**
 * Validates the draft and computes the minimal ordered list of on-chain changes (`setText` /
 * `setAddr`) required to apply it. Unchanged fields produce no transactions.
 */
export function buildEditorPlan(
  snapshot: EditorSnapshot,
  draft: EditorDraft,
  options?: { allowClearingUnknown?: boolean },
): EditorPlan {
  const changes: RecordChange[] = [];
  const customRowErrors: Record<string, CustomRowProblem> = {};

  // 1. Primary `bitsocial` text record. Empty string is allowed to clear an existing record.
  // Another tool may have stored a padded or invalid record. Until the holder edits it, it is
  // neither rewritten nor allowed to block their other changes; its error still shows.
  const bitsocialEdited = draft.bitsocial !== snapshot.bitsocial;
  const nextBitsocial = draft.bitsocial.trim();
  let bitsocialError: EditorPlan["bitsocialError"] = null;
  if (nextBitsocial !== "") {
    const parsed = parseBitsocialRecord(nextBitsocial);
    if (!parsed.ok) bitsocialError = parsed.reason;
  }
  if (bitsocialEdited && !bitsocialError && nextBitsocial !== snapshot.bitsocial) {
    changes.push({
      id: `text:${RECORD_KEY}`,
      kind: "bitsocial",
      key: RECORD_KEY,
      before: snapshot.bitsocial,
      after: nextBitsocial,
    });
  }

  // 2. Custom text records (Advanced tab).
  const initialCustomMap = new Map(snapshot.customRecords.map((entry) => [entry.key, entry.value]));
  const seenKeys = new Map<string, string>();
  const draftCustomMap = new Map<string, string>();

  for (const row of draft.customRows) {
    // A loaded record keeps its stored key, and its stored value until edited, so padding written
    // by another tool does not turn into a rewrite during an unrelated save.
    const key = row.originalKey ?? row.key.trim();
    const value =
      row.originalKey !== null && row.value === initialCustomMap.get(row.originalKey)
        ? row.value
        : row.value.trim();

    // A brand-new blank row is ignored rather than treated as an error, until the user types into it.
    if (row.originalKey === null && key === "" && value === "") continue;

    if (key === "") {
      customRowErrors[row.id] = "emptyKey";
      continue;
    }
    if (key === RECORD_KEY) {
      customRowErrors[row.id] = "reservedBitsocial";
      continue;
    }
    const priorId = seenKeys.get(key);
    if (priorId !== undefined) {
      customRowErrors[priorId] = "duplicateKey";
      customRowErrors[row.id] = "duplicateKey";
      continue;
    }
    seenKeys.set(key, row.id);

    // Setting an empty value on a key that does not exist on chain would be a no-op tx, unless
    // existing custom records could not be loaded from logs and the holder wants to clear a key.
    if (!initialCustomMap.has(key) && value === "" && !options?.allowClearingUnknown) {
      customRowErrors[row.id] = "emptyValue";
      continue;
    }

    draftCustomMap.set(key, value);
  }

  // Any existing key whose value changed or was cleared (or whose row was removed).
  const allCustomKeys = new Set<string>([...initialCustomMap.keys(), ...draftCustomMap.keys()]);
  const sortedCustomKeys = [...allCustomKeys].sort((a, b) => a.localeCompare(b));
  for (const key of sortedCustomKeys) {
    const existed = initialCustomMap.has(key);
    const before = initialCustomMap.get(key) ?? "";
    const after = draftCustomMap.get(key) ?? "";
    if (
      before === after &&
      !(options?.allowClearingUnknown && !existed && draftCustomMap.has(key))
    ) {
      continue;
    }
    changes.push({
      id: `text:${key}`,
      kind: "text",
      key,
      before,
      after,
    });
  }

  // 3. Optional Ethereum address override (`setAddr`).
  const beforeEth = explicitEthAddress(snapshot.owner, snapshot.resolvedAddress);
  const rawEth = draft.ethAddress.trim();
  let ethAddressError = false;
  // `setAddr` with the zero address clears the override, so typing it means the same as blank.
  if (rawEth === "" || (isAddress(rawEth) && isAddressEqual(rawEth, zeroAddress))) {
    if (beforeEth !== null) {
      changes.push({
        id: "addr:eth",
        kind: "addr",
        before: beforeEth,
        after: null,
        callAddress: zeroAddress,
      });
    }
  } else if (!isAddress(rawEth)) {
    ethAddressError = true;
  } else {
    const normalized = getAddress(rawEth);
    const sameAsOwner = isAddressEqual(normalized, snapshot.owner);
    if (sameAsOwner) {
      // Setting back to the owner clears any custom override cleanly.
      if (beforeEth !== null) {
        changes.push({
          id: "addr:eth",
          kind: "addr",
          before: beforeEth,
          after: null,
          callAddress: zeroAddress,
        });
      }
    } else if (beforeEth === null || !isAddressEqual(beforeEth, normalized)) {
      changes.push({
        id: "addr:eth",
        kind: "addr",
        before: beforeEth,
        after: normalized,
        callAddress: normalized,
      });
    }
  }

  const hasErrors =
    (bitsocialEdited && bitsocialError !== null) ||
    ethAddressError ||
    Object.keys(customRowErrors).length > 0;

  return {
    bitsocialError,
    ethAddressError,
    customRowErrors,
    hasErrors,
    changes,
  };
}
