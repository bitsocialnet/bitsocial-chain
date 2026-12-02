import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { TFunction } from "i18next";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Info,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Address, type Hash, isAddress, isAddressEqual, zeroAddress } from "viem";
import {
  buildEditorPlan,
  type CustomRowDraft,
  type CustomRowProblem,
  type EditorDraft,
  type EditorPlan,
  type EditorSnapshot,
  explicitEthAddress,
  type RecordChange,
} from "@/lib/names/editor-plan";
import { parseBitsocialRecord } from "@/lib/names/key-address";
import {
  etherscanUrl,
  type ManagedNameDetails,
  RECORD_KEY,
  rememberCustomTextKey,
  type TextRecordEntry,
} from "@/lib/names/registry";
import {
  connectWallet,
  describeError,
  sendRegistryCall,
  settleTransaction,
  type TransactionProblem,
  useWallets,
  type WalletOption,
} from "@/lib/names/wallet";
import type { ConnectedWallet } from "./ClaimSection";
import { shortAddress, Ticking } from "./format";
import type { Kind } from "./kind";
import OutboundLink from "./OutboundLink";
import type { CustomRecordsState } from "./use-custom-records";

export type EditorTab = "bitsocial" | "advanced";

type ChangeTxState =
  | { status: "idle" }
  | { status: "signing" }
  | { status: "pending"; hash: Hash; sentAt: number }
  | { status: "unresolved"; hash: Hash }
  | { status: "saved"; hash: Hash }
  | { status: "failed"; problem: TransactionProblem };

const STOP_WAITING_AFTER = 5 * 60;

function customRowErrorText(t: TFunction, problem: CustomRowProblem): string {
  switch (problem) {
    case "emptyKey":
      return t("names.editor.customErrorEmptyKey");
    case "reservedBitsocial":
      return t("names.editor.customErrorReservedBitsocial");
    case "duplicateKey":
      return t("names.editor.customErrorDuplicateKey");
    case "emptyValue":
      return t("names.editor.customErrorEmptyValue");
  }
}

function bitsocialErrorText(
  t: TFunction,
  reason: NonNullable<EditorPlan["bitsocialError"]>,
): string {
  switch (reason) {
    case "invalidKey":
      return t("names.claim.recordInvalid");
    case "invalidSegment":
      return t("names.editor.bitsocialErrorSegment");
    case "reservedKey":
      return t("names.editor.bitsocialErrorReserved");
    case "duplicateKey":
      return t("names.editor.bitsocialErrorDuplicate");
  }
}

export default function NameEditorDialog({
  open,
  onOpenChange,
  displayName,
  target,
  targetStatus,
  onRetryTarget,
  initialTab,
  kind,
  onKindChange,
  wallet,
  onWallet,
  customRecords,
  onRetryCustomRecords,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  displayName: string;
  target: ManagedNameDetails | null;
  targetStatus: "ready" | "loading" | "error";
  onRetryTarget?: () => void;
  initialTab: EditorTab;
  kind: Kind;
  onKindChange: (kind: Kind) => void;
  wallet: ConnectedWallet | null;
  onWallet: (wallet: ConnectedWallet) => void;
  customRecords: CustomRecordsState;
  onRetryCustomRecords: () => void;
  onSaved: (info: { fullName: string; block: bigint }) => void;
}) {
  const { t } = useTranslation();
  const [busyLock, setBusyLock] = useState(false);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && busyLock) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="nm-dialog-overlay" />
        <Dialog.Content
          className="nm-dialog rl-page nm-page"
          onEscapeKeyDown={(event) => {
            if (busyLock) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busyLock) event.preventDefault();
          }}
        >
          {open && (
            <NameEditorBody
              key={displayName}
              displayName={displayName}
              target={target}
              targetStatus={targetStatus}
              onRetryTarget={onRetryTarget}
              initialTab={initialTab}
              kind={kind}
              onKindChange={onKindChange}
              wallet={wallet}
              onWallet={onWallet}
              customRecords={customRecords}
              onRetryCustomRecords={onRetryCustomRecords}
              onSaved={onSaved}
              onBusyChange={setBusyLock}
              onClose={() => onOpenChange(false)}
            />
          )}
          <Dialog.Description className="sr-only">
            {t("names.editor.dialogDescription", { name: displayName })}
          </Dialog.Description>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function NameEditorBody({
  displayName,
  target: liveTarget,
  targetStatus,
  onRetryTarget,
  initialTab,
  kind,
  onKindChange,
  wallet,
  onWallet,
  customRecords,
  onRetryCustomRecords,
  onSaved,
  onBusyChange,
  onClose,
}: {
  displayName: string;
  target: ManagedNameDetails | null;
  targetStatus: "ready" | "loading" | "error";
  onRetryTarget?: () => void;
  initialTab: EditorTab;
  kind: Kind;
  onKindChange: (kind: Kind) => void;
  wallet: ConnectedWallet | null;
  onWallet: (wallet: ConnectedWallet) => void;
  customRecords: CustomRecordsState;
  onRetryCustomRecords: () => void;
  onSaved: (info: { fullName: string; block: bigint }) => void;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<EditorTab>(initialTab);
  // null means untouched (read live from target); non-null holds the visitor's edits.
  const [bitsocialDraft, setBitsocialDraft] = useState<string | null>(null);
  const [ethAddressDraft, setEthAddressDraft] = useState<string | null>(null);
  // A Map, not an object: record keys such as `constructor` must not read inherited properties.
  const [existingOverrides, setExistingOverrides] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [addedRows, setAddedRows] = useState<CustomRowDraft[]>([]);
  const nextRowIdRef = useRef(0);

  // When non-null, the dialog is in the Review & Save stage for this captured list of changes.
  const [reviewChanges, setReviewChanges] = useState<RecordChange[] | null>(null);
  const [txStates, setTxStates] = useState<Record<string, ChangeTxState>>({});
  const [busy, setBusy] = useState(false);
  const runningRef = useRef<{ controller: AbortController; changeId: string } | null>(null);
  // Counts reviews opened, so a transaction that settles after its review was left updates only
  // the records, not the status of a newer review's change with the same id.
  const reviewRunRef = useRef(0);
  // Each saved change reads the name again, and no target arrives until that read does. Keep the
  // last one meanwhile, so the review, its progress and its busy lock stay on screen.
  const [lastTarget, setLastTarget] = useState(liveTarget);
  if (liveTarget && liveTarget !== lastTarget) setLastTarget(liveTarget);
  const target = liveTarget ?? lastTarget;

  const labelPart = displayName.replace(/\.bso$/i, "");
  const initialChar = ([...labelPart][0] ?? "").toUpperCase() || "?";

  if (!target) {
    return (
      <>
        <EditorHeader
          displayName={displayName}
          initialChar={initialChar}
          kind={kind}
          busy={false}
        />
        <div className="nm-dialog-state">
          {targetStatus === "error" ? (
            <>
              <p className="nm-dialog-lead">{t("names.checks.lookupFailed")}</p>
              {onRetryTarget && (
                <button type="button" className="nm-button nm-button-quiet" onClick={onRetryTarget}>
                  {t("names.checks.retry")}
                </button>
              )}
            </>
          ) : (
            <p className="nm-dialog-lead">{t("names.checks.checking")}</p>
          )}
        </div>
        <div className="nm-dialog-footer">
          <div />
          <div className="nm-dialog-footer-actions">
            <button type="button" className="nm-button nm-button-quiet" onClick={onClose}>
              {t("names.editor.cancel")}
            </button>
          </div>
        </div>
      </>
    );
  }

  const owned = wallet !== null && isAddressEqual(target.owner, wallet.account);
  const initialCustomEth = explicitEthAddress(target.owner, target.resolvedAddress);
  const bitsocialValue = bitsocialDraft ?? target.record;
  const ethAddressValue = ethAddressDraft ?? initialCustomEth ?? "";

  const existingRows: CustomRowDraft[] = customRecords.records.map((entry) => ({
    id: `existing:${entry.key}`,
    originalKey: entry.key,
    key: entry.key,
    value: existingOverrides.get(entry.key) ?? entry.value,
  }));
  const allCustomRows = [...existingRows, ...addedRows];

  const snapshot: EditorSnapshot = {
    owner: target.owner,
    bitsocial: target.record,
    resolvedAddress: target.resolvedAddress,
    customRecords: customRecords.records,
  };
  const draft: EditorDraft = {
    bitsocial: bitsocialValue,
    ethAddress: ethAddressValue,
    customRows: allCustomRows,
  };
  const plan = buildEditorPlan(snapshot, draft, {
    allowClearingUnknown: customRecords.status === "error",
  });

  // Until the name's custom records load, a new row's key may already be on chain, and writing it
  // would overwrite a value the holder never saw. Other changes don't depend on them.
  const customRecordsPending =
    (customRecords.status === "loading" || customRecords.status === "idle") &&
    plan.changes.some((change) => change.kind === "text");
  const bitsocialChanged = plan.changes.some((change) => change.kind === "bitsocial");
  const advancedChanged = plan.changes.some((change) => change.kind !== "bitsocial");
  const advancedHasError = plan.ethAddressError || Object.keys(plan.customRowErrors).length > 0;

  function setBusyFlag(next: boolean) {
    setBusy(next);
    onBusyChange(next);
  }

  function addCustomRow() {
    nextRowIdRef.current += 1;
    setAddedRows((rows) => [
      ...rows,
      { id: `added:${nextRowIdRef.current}`, originalKey: null, key: "", value: "" },
    ]);
  }

  function updateExistingValue(key: string, nextValue: string, originalValue: string) {
    setExistingOverrides((prev) => {
      const next = new Map(prev);
      if (nextValue === originalValue) next.delete(key);
      else next.set(key, nextValue);
      return next;
    });
  }

  function updateAddedRow(id: string, patch: Partial<Pick<CustomRowDraft, "key" | "value">>) {
    setAddedRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeAddedRow(id: string) {
    setAddedRows((rows) => rows.filter((row) => row.id !== id));
  }

  // A saved change's draft is now on chain. A transaction the visitor stopped waiting for can land
  // after they edited the field again, so only a draft that still holds the saved value is dropped.
  function clearDraftForChange(change: RecordChange, owner: Address) {
    if (change.kind === "bitsocial") {
      setBitsocialDraft((draft) => (draft?.trim() === change.after ? null : draft));
      return;
    }
    if (change.kind === "addr") {
      setEthAddressDraft((draft) => {
        const typed = draft?.trim() ?? "";
        if (typed !== "" && !isAddress(typed)) return draft;
        // Blank, the zero address and the owner's own address all mean "resolve to the owner".
        const wanted =
          typed === "" || isAddressEqual(typed, zeroAddress) || isAddressEqual(typed, owner)
            ? null
            : typed;
        const saved =
          wanted === null
            ? change.after === null
            : change.after !== null && isAddressEqual(wanted, change.after);
        return saved ? null : draft;
      });
      return;
    }
    setExistingOverrides((prev) => {
      if (prev.get(change.key)?.trim() !== change.after) return prev;
      const next = new Map(prev);
      next.delete(change.key);
      return next;
    });
    setAddedRows((rows) =>
      rows.filter((row) => row.key.trim() !== change.key || row.value.trim() !== change.after),
    );
  }

  function markSaved(
    activeTarget: ManagedNameDetails,
    change: RecordChange,
    receipt: { transactionHash: Hash; blockNumber: bigint },
    inCurrentReview = true,
  ) {
    if (inCurrentReview) {
      setTxStates((prev) => ({
        ...prev,
        [change.id]: { status: "saved", hash: receipt.transactionHash },
      }));
    }
    if (change.kind === "text") rememberCustomTextKey(activeTarget.fullName, change.key);
    clearDraftForChange(change, activeTarget.owner);
    onSaved({ fullName: activeTarget.fullName, block: receipt.blockNumber });
  }

  async function executeSingleChange(
    activeWallet: ConnectedWallet,
    activeTarget: ManagedNameDetails,
    change: RecordChange,
  ): Promise<boolean> {
    const controller = new AbortController();
    runningRef.current = { controller, changeId: change.id };
    setTxStates((prev) => ({ ...prev, [change.id]: { status: "signing" } }));

    const call =
      change.kind === "addr"
        ? ({ functionName: "setAddr", args: [activeTarget.tokenId, change.callAddress] } as const)
        : ({
            functionName: "setText",
            args: [activeTarget.tokenId, change.key, change.after],
          } as const);

    try {
      const receipt = await sendRegistryCall(
        activeWallet.option,
        activeWallet.account,
        call,
        (hash) => {
          if (!controller.signal.aborted) {
            setTxStates((prev) => ({
              ...prev,
              [change.id]: { status: "pending", hash, sentAt: Date.now() / 1000 },
            }));
          }
        },
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      markSaved(activeTarget, change, receipt);
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      console.warn(`Could not save ${change.id}.`, error);
      setTxStates((prev) => ({
        ...prev,
        [change.id]: { status: "failed", problem: describeError(error) },
      }));
      return false;
    }
  }

  async function saveChanges() {
    if (!wallet || !owned || !reviewChanges || busy || !target) return;
    const activeWallet = wallet;
    const activeTarget = target;
    const remaining = reviewChanges.filter((change) => {
      const state = txStates[change.id];
      return state?.status !== "saved" && state?.status !== "unresolved";
    });
    if (remaining.length === 0) return;

    setBusyFlag(true);
    const runNext = async (index: number): Promise<void> => {
      if (index >= remaining.length) return;
      const ok = await executeSingleChange(activeWallet, activeTarget, remaining[index]);
      if (ok) await runNext(index + 1);
    };
    try {
      await runNext(0);
    } finally {
      runningRef.current = null;
      setBusyFlag(false);
    }
  }

  function stopWaiting(change: RecordChange, hash: Hash) {
    if (!target) return;
    const activeTarget = target;
    runningRef.current?.controller.abort();
    runningRef.current = null;
    setBusyFlag(false);
    setTxStates((prev) => ({ ...prev, [change.id]: { status: "unresolved", hash } }));
    const reviewRun = reviewRunRef.current;
    void settleTransaction(hash).then(
      ({ receipt, replaced }) => {
        const inCurrentReview = reviewRunRef.current === reviewRun;
        if (!replaced && receipt.status === "success") {
          markSaved(activeTarget, change, receipt, inCurrentReview);
        } else if (inCurrentReview) {
          setTxStates((prev) => ({
            ...prev,
            [change.id]: {
              status: "failed",
              problem: { kind: "revert", error: replaced ? "Replaced" : "Reverted" },
            },
          }));
        }
      },
      (error: unknown) => {
        if (reviewRunRef.current !== reviewRun) return;
        setTxStates((prev) => ({
          ...prev,
          [change.id]: { status: "failed", problem: describeError(error) },
        }));
      },
    );
  }

  const savedCount = reviewChanges
    ? reviewChanges.filter((c) => txStates[c.id]?.status === "saved").length
    : 0;
  const remainingCount = reviewChanges ? reviewChanges.length - savedCount : 0;
  const allSaved = reviewChanges !== null && reviewChanges.length > 0 && remainingCount === 0;
  const hasUnresolved =
    reviewChanges?.some((c) => txStates[c.id]?.status === "unresolved") ?? false;
  const hasFailed = reviewChanges?.some((c) => txStates[c.id]?.status === "failed") ?? false;

  return (
    <>
      <EditorHeader
        displayName={target.fullName}
        initialChar={initialChar}
        kind={kind}
        busy={busy}
      />

      {reviewChanges !== null ? (
        <ReviewStagePanel
          target={target}
          kind={kind}
          owned={owned}
          wallet={wallet}
          onWallet={onWallet}
          reviewChanges={reviewChanges}
          txStates={txStates}
          allSaved={allSaved}
          onStopWaiting={stopWaiting}
        />
      ) : (
        <div className="nm-dialog-split">
          <nav
            className="nm-dialog-nav"
            role="tablist"
            aria-label={t("names.editor.sectionsLabel")}
          >
            <button
              type="button"
              role="tab"
              id="nm-tab-bitsocial"
              aria-selected={tab === "bitsocial"}
              aria-controls="nm-panel-bitsocial"
              className="nm-dialog-tab"
              onClick={() => setTab("bitsocial")}
            >
              <span>{t("names.editor.tabBitsocial")}</span>
              {plan.bitsocialError ? (
                <span className="nm-tab-dot" data-tone="bad" aria-hidden="true" />
              ) : bitsocialChanged ? (
                <span className="nm-tab-dot" data-tone="changed" aria-hidden="true" />
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              id="nm-tab-advanced"
              aria-selected={tab === "advanced"}
              aria-controls="nm-panel-advanced"
              className="nm-dialog-tab"
              onClick={() => setTab("advanced")}
            >
              <span>{t("names.editor.tabAdvanced")}</span>
              {advancedHasError ? (
                <span className="nm-tab-dot" data-tone="bad" aria-hidden="true" />
              ) : advancedChanged ? (
                <span className="nm-tab-dot" data-tone="changed" aria-hidden="true" />
              ) : customRecords.records.length > 0 ? (
                <span className="nm-tab-count">{customRecords.records.length}</span>
              ) : null}
            </button>
          </nav>

          <div className="nm-dialog-pane">
            {tab === "bitsocial" ? (
              <BitsocialTabPanel
                target={target}
                kind={kind}
                onKindChange={onKindChange}
                bitsocialValue={bitsocialValue}
                bitsocialDraft={bitsocialDraft}
                bitsocialError={plan.bitsocialError}
                onBitsocialChange={setBitsocialDraft}
              />
            ) : (
              <AdvancedTabPanel
                target={target}
                customRecords={customRecords}
                onRetryCustomRecords={onRetryCustomRecords}
                allCustomRows={allCustomRows}
                customRowErrors={plan.customRowErrors}
                onAddRow={addCustomRow}
                onUpdateExisting={updateExistingValue}
                onUpdateAdded={updateAddedRow}
                onRemoveAdded={removeAddedRow}
                ethAddressValue={ethAddressValue}
                ethAddressError={plan.ethAddressError}
                onEthAddressChange={setEthAddressDraft}
              />
            )}
          </div>
        </div>
      )}

      <EditorFooter
        inReview={reviewChanges !== null}
        allSaved={allSaved}
        busy={busy}
        owned={owned}
        hasUnresolved={hasUnresolved}
        hasFailed={hasFailed}
        remainingCount={remainingCount}
        plan={plan}
        customRecordsPending={customRecordsPending}
        onBack={() => {
          if (busy) return;
          reviewRunRef.current += 1;
          setReviewChanges(null);
          setTxStates({});
        }}
        onReview={() => {
          if (plan.hasErrors || customRecordsPending || plan.changes.length === 0) return;
          reviewRunRef.current += 1;
          setReviewChanges(plan.changes);
          setTxStates({});
        }}
        onSave={() => void saveChanges()}
        onClose={onClose}
      />
    </>
  );
}

function BitsocialTabPanel({
  target,
  kind,
  onKindChange,
  bitsocialValue,
  bitsocialDraft,
  bitsocialError,
  onBitsocialChange,
}: {
  target: ManagedNameDetails;
  kind: Kind;
  onKindChange: (kind: Kind) => void;
  bitsocialValue: string;
  bitsocialDraft: string | null;
  bitsocialError: EditorPlan["bitsocialError"];
  onBitsocialChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const isProfile = kind === "profile";
  const trimmed = bitsocialValue.trim();
  const parsed = trimmed !== "" ? parseBitsocialRecord(trimmed) : null;
  const clearing = trimmed === "" && target.record !== "";

  const hintTone = bitsocialError ? "bad" : clearing ? "warn" : parsed?.ok ? "ok" : undefined;
  const hintText = bitsocialError
    ? bitsocialErrorText(t, bitsocialError)
    : clearing
      ? t("names.editor.bitsocialWillClear")
      : parsed?.ok
        ? t("names.editor.bitsocialValid")
        : t("names.editor.bitsocialHint");

  return (
    <div
      id="nm-panel-bitsocial"
      role="tabpanel"
      aria-labelledby="nm-tab-bitsocial"
      className="nm-dialog-panel"
    >
      <div className="nm-dialog-section-head">
        <h3 className="nm-dialog-heading">{t("names.editor.tabBitsocial")}</h3>
        <p className="nm-dialog-lead">
          {t("names.editor.bitsocialLead", { name: target.fullName })}
        </p>
      </div>

      <div className="nm-editor-kind-row">
        <span className="nm-editor-field-label">{t("names.editor.pointingFor")}</span>
        <div
          className="rl-segmented nm-editor-segmented"
          role="group"
          aria-label={t("names.hero.kindLabel")}
        >
          {(["community", "profile"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="rl-segmented-option"
              aria-pressed={kind === option}
              onClick={() => onKindChange(option)}
            >
              {t(option === "profile" ? "names.hero.kindProfile" : "names.hero.kindCommunity")}
            </button>
          ))}
        </div>
      </div>

      <div className="nm-editor-field-group">
        <div className="nm-editor-field-top">
          <label htmlFor="nm-editor-bitsocial" className="nm-editor-field-label">
            {t(isProfile ? "names.editor.profileKeyLabel" : "names.editor.communityKeyLabel")}
          </label>
          <span className="nm-record-key-pill">{RECORD_KEY}</span>
        </div>

        <input
          id="nm-editor-bitsocial"
          className="nm-field nm-field-mono nm-editor-input"
          type="text"
          value={bitsocialValue}
          onChange={(event) => onBitsocialChange(event.target.value)}
          placeholder="12D3KooW…"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={bitsocialError !== null}
          aria-describedby="nm-editor-bitsocial-hint"
        />

        <div className="nm-editor-field-meta">
          <p id="nm-editor-bitsocial-hint" className="nm-editor-hint" data-tone={hintTone}>
            {hintText}
          </p>

          <div className="nm-editor-field-links">
            {bitsocialValue !== "" && (
              <button
                type="button"
                className="nm-inline-button"
                onClick={() => onBitsocialChange("")}
              >
                {t("names.editor.clearField")}
              </button>
            )}
            {bitsocialDraft !== null && bitsocialDraft !== target.record && (
              <button
                type="button"
                className="nm-inline-button"
                onClick={() => onBitsocialChange(null)}
              >
                {t("names.editor.resetField")}
              </button>
            )}
          </div>
        </div>

        {parsed?.ok && parsed.parsed.metadata.length > 0 && (
          <div className="nm-record-meta-pills">
            {parsed.parsed.metadata.map((item) => (
              <span key={item.key} className="nm-record-meta-pill">
                {item.key}={item.value}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="nm-editor-callout">
        <Info className="h-4 w-4 shrink-0 nm-editor-callout-icon" aria-hidden="true" />
        <div className="nm-editor-callout-body">
          <p className="nm-editor-callout-title">{t("names.editor.howItWorksTitle")}</p>
          <p>
            {t(isProfile ? "names.editor.howItWorksProfile" : "names.editor.howItWorksCommunity", {
              name: target.fullName,
            })}
          </p>
          <p className="nm-editor-callout-note">{t("names.editor.oneIdentityNote")}</p>
        </div>
      </div>
    </div>
  );
}

function CustomRowItem({
  row,
  rowError,
  originalEntry,
  onUpdateExisting,
  onUpdateAdded,
  onRemoveAdded,
}: {
  row: CustomRowDraft;
  rowError: CustomRowProblem | undefined;
  originalEntry: TextRecordEntry | undefined;
  onUpdateExisting: (key: string, nextValue: string, originalValue: string) => void;
  onUpdateAdded: (id: string, patch: Partial<Pick<CustomRowDraft, "key" | "value">>) => void;
  onRemoveAdded: (id: string) => void;
}) {
  const { t } = useTranslation();
  const isExisting = row.originalKey !== null;
  const markedRemoved = isExisting && row.value.trim() === "";

  return (
    <div className="nm-custom-row" data-removed={markedRemoved || undefined}>
      <div className="nm-custom-row-inputs">
        <input
          type="text"
          className="nm-field nm-field-mono nm-custom-key-input"
          value={row.key}
          readOnly={isExisting}
          onChange={(event) => onUpdateAdded(row.id, { key: event.target.value })}
          placeholder={t("names.editor.keyPlaceholder")}
          aria-label={t("names.editor.keyPlaceholder")}
          aria-invalid={
            rowError === "emptyKey" ||
            rowError === "reservedBitsocial" ||
            rowError === "duplicateKey"
          }
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <input
          type="text"
          className="nm-field nm-field-mono nm-custom-val-input"
          value={row.value}
          onChange={(event) => {
            if (isExisting && originalEntry) {
              onUpdateExisting(originalEntry.key, event.target.value, originalEntry.value);
            } else {
              onUpdateAdded(row.id, { value: event.target.value });
            }
          }}
          placeholder={
            markedRemoved ? t("names.editor.removedValue") : t("names.editor.valuePlaceholder")
          }
          aria-label={t("names.editor.valuePlaceholder")}
          aria-invalid={rowError === "emptyValue"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />

        {isExisting && originalEntry ? (
          markedRemoved ? (
            <button
              type="button"
              className="nm-icon-button"
              onClick={() =>
                onUpdateExisting(originalEntry.key, originalEntry.value, originalEntry.value)
              }
              aria-label={t("names.editor.undoRemove", { key: originalEntry.key })}
              title={t("names.editor.undoRemove", { key: originalEntry.key })}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="nm-icon-button"
              onClick={() => onUpdateExisting(originalEntry.key, "", originalEntry.value)}
              aria-label={t("names.editor.removeRecord", { key: originalEntry.key })}
              title={t("names.editor.removeRecord", { key: originalEntry.key })}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )
        ) : (
          <button
            type="button"
            className="nm-icon-button"
            onClick={() => onRemoveAdded(row.id)}
            aria-label={t("names.editor.discardRow")}
            title={t("names.editor.discardRow")}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {rowError ? (
        <p className="nm-field-error">{customRowErrorText(t, rowError)}</p>
      ) : markedRemoved ? (
        <p className="nm-editor-hint" data-tone="warn">
          {t("names.editor.willBeRemoved")}
        </p>
      ) : null}
    </div>
  );
}

function AdvancedTabPanel({
  target,
  customRecords,
  onRetryCustomRecords,
  allCustomRows,
  customRowErrors,
  onAddRow,
  onUpdateExisting,
  onUpdateAdded,
  onRemoveAdded,
  ethAddressValue,
  ethAddressError,
  onEthAddressChange,
}: {
  target: ManagedNameDetails;
  customRecords: CustomRecordsState;
  onRetryCustomRecords: () => void;
  allCustomRows: CustomRowDraft[];
  customRowErrors: Record<string, CustomRowProblem>;
  onAddRow: () => void;
  onUpdateExisting: (key: string, nextValue: string, originalValue: string) => void;
  onUpdateAdded: (id: string, patch: Partial<Pick<CustomRowDraft, "key" | "value">>) => void;
  onRemoveAdded: (id: string) => void;
  ethAddressValue: string;
  ethAddressError: boolean;
  onEthAddressChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      id="nm-panel-advanced"
      role="tabpanel"
      aria-labelledby="nm-tab-advanced"
      className="nm-dialog-panel"
    >
      <div className="nm-dialog-section-head">
        <h3 className="nm-dialog-heading">{t("names.editor.tabAdvanced")}</h3>
        <p className="nm-dialog-lead">{t("names.editor.advancedLead")}</p>
      </div>

      <div className="nm-editor-field-group">
        <h4 className="nm-editor-subhead">{t("names.editor.customRecordsTitle")}</h4>

        {customRecords.status === "loading" && (
          <p className="nm-editor-hint">{t("names.manage.loadingCustomRecords")}</p>
        )}

        {customRecords.status === "error" && (
          <p className="nm-editor-hint" data-tone="warn">
            {t("names.editor.customLoadWarning")}{" "}
            <button type="button" className="nm-inline-button" onClick={onRetryCustomRecords}>
              {t("names.checks.retry")}
            </button>
          </p>
        )}

        {allCustomRows.length > 0 && (
          <div className="nm-custom-rows">
            {allCustomRows.map((row) => (
              <CustomRowItem
                key={row.id}
                row={row}
                rowError={customRowErrors[row.id]}
                originalEntry={
                  row.originalKey !== null
                    ? customRecords.records.find((r) => r.key === row.originalKey)
                    : undefined
                }
                onUpdateExisting={onUpdateExisting}
                onUpdateAdded={onUpdateAdded}
                onRemoveAdded={onRemoveAdded}
              />
            ))}
          </div>
        )}

        <button type="button" className="nm-add-record-button" onClick={onAddRow}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("names.editor.addCustomRecord")}
        </button>
      </div>

      <div className="nm-editor-divider" />

      <div className="nm-editor-field-group">
        <div className="nm-editor-field-top">
          <label htmlFor="nm-editor-eth" className="nm-editor-field-label">
            {t("names.manage.ethAddressLabel")}
          </label>
          {ethAddressValue !== "" && (
            <button
              type="button"
              className="nm-inline-button"
              onClick={() => onEthAddressChange("")}
            >
              {t("names.editor.resetToOwner")}
            </button>
          )}
        </div>

        <input
          id="nm-editor-eth"
          className="nm-field nm-field-mono nm-editor-input"
          type="text"
          value={ethAddressValue}
          onChange={(event) => onEthAddressChange(event.target.value)}
          placeholder={t("names.editor.ethPlaceholder", { owner: shortAddress(target.owner) })}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={ethAddressError}
          aria-describedby="nm-editor-eth-hint"
        />

        <p
          id="nm-editor-eth-hint"
          className="nm-editor-hint"
          data-tone={ethAddressError ? "bad" : undefined}
        >
          {ethAddressError
            ? t("names.editor.ethInvalid")
            : t("names.editor.ethHint", {
                name: target.fullName,
                owner: shortAddress(target.owner),
              })}
        </p>
      </div>
    </div>
  );
}

function ReviewChangeItem({
  change,
  state,
  describeProblem,
  onStopWaiting,
}: {
  change: RecordChange;
  state: ChangeTxState;
  describeProblem: (problem: TransactionProblem) => string;
  onStopWaiting: (change: RecordChange, hash: Hash) => void;
}) {
  const { t } = useTranslation();
  const callLabel = change.kind === "addr" ? "setAddr()" : `setText("${change.key}")`;
  const beforeLabel =
    change.kind === "addr"
      ? (change.before ?? t("names.editor.ownerDefaultValue"))
      : change.before || t("names.editor.notSetValue");
  const afterLabel =
    change.kind === "addr"
      ? (change.after ?? t("names.editor.ownerDefaultValue"))
      : change.after || t("names.editor.removedValue");

  return (
    <li className="nm-review-item" data-status={state.status}>
      <div className="nm-review-item-head">
        <span className="nm-review-item-name">
          {change.kind === "bitsocial"
            ? t("names.editor.changeBitsocial")
            : change.kind === "addr"
              ? t("names.editor.changeEthAddress")
              : t("names.editor.changeCustomText", { key: change.key })}
        </span>
        <code className="nm-review-call">{callLabel}</code>
      </div>

      <div className="nm-review-diff">
        <div className="nm-review-diff-row">
          <span className="nm-review-diff-label">{t("names.editor.before")}</span>
          <span className="nm-review-diff-value" data-muted={!change.before || undefined}>
            {beforeLabel}
          </span>
        </div>
        <div className="nm-review-diff-row">
          <span className="nm-review-diff-label">{t("names.editor.after")}</span>
          <span
            className="nm-review-diff-value"
            data-removed={(change.kind !== "addr" && change.after === "") || undefined}
          >
            {afterLabel}
          </span>
        </div>
      </div>

      {state.status === "signing" && (
        <p className="nm-step-status" data-tone="busy" role="status">
          {t("names.claim.confirmInWallet")}
        </p>
      )}

      {state.status === "pending" && (
        <p className="nm-step-status" data-tone="busy" role="status">
          {t("names.claim.waitingForTx")}
          <EditorTxLink hash={state.hash} />
          <Ticking>
            {(nowSeconds) =>
              nowSeconds - state.sentAt >= STOP_WAITING_AFTER && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="nm-inline-button"
                    onClick={() => onStopWaiting(change, state.hash)}
                  >
                    {t("names.claim.stopWaiting")}
                  </button>
                </>
              )
            }
          </Ticking>
        </p>
      )}

      {state.status === "unresolved" && (
        <p className="nm-step-status" role="status">
          {t("names.claim.unresolved")}
          <EditorTxLink hash={state.hash} />
        </p>
      )}

      {state.status === "saved" && (
        <p className="nm-step-status nm-review-saved" data-tone="ok" role="status">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("names.editor.savedOnChain")}</span>
          <EditorTxLink hash={state.hash} />
        </p>
      )}

      {state.status === "failed" && (
        <p className="nm-field-error" role="alert">
          {describeProblem(state.problem)}
        </p>
      )}
    </li>
  );
}

function ReviewStagePanel({
  target,
  kind,
  owned,
  wallet,
  onWallet,
  reviewChanges,
  txStates,
  allSaved,
  onStopWaiting,
}: {
  target: ManagedNameDetails;
  kind: Kind;
  owned: boolean;
  wallet: ConnectedWallet | null;
  onWallet: (wallet: ConnectedWallet) => void;
  reviewChanges: RecordChange[];
  txStates: Record<string, ChangeTxState>;
  allSaved: boolean;
  onStopWaiting: (change: RecordChange, hash: Hash) => void;
}) {
  const { t, i18n } = useTranslation();
  const wallets = useWallets();
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<TransactionProblem | null>(null);
  const isProfile = kind === "profile";
  const savedBitsocialSet =
    allSaved && reviewChanges.some((c) => c.kind === "bitsocial" && c.after !== "");

  function describeProblem(problem: TransactionProblem): string {
    if (problem.kind === "rejected") return t("names.claim.rejected");
    if (problem.kind === "noAccount") return t("names.claim.noAccount");
    if (problem.kind === "revert") {
      return i18n.exists(`names.claim.errors.${problem.error}`)
        ? t(`names.claim.errors.${problem.error}`)
        : t("names.claim.reverted", { error: problem.error });
    }
    return t("names.claim.failed", { message: problem.message });
  }

  async function handleConnect(option: WalletOption) {
    setConnectError(null);
    setConnecting(true);
    try {
      onWallet({ option, account: await connectWallet(option) });
    } catch (error) {
      setConnectError(describeError(error));
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div className="nm-dialog-review">
      <div className="nm-dialog-section-head">
        <h3 className="nm-dialog-heading">{t("names.editor.reviewTitle")}</h3>
        <p className="nm-dialog-lead">
          {reviewChanges.length === 1
            ? t("names.editor.reviewLeadOne")
            : t("names.editor.reviewLeadMany", { count: reviewChanges.length })}
        </p>
      </div>

      {!owned && !allSaved && (
        <div className="nm-dialog-alert" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="nm-dialog-alert-body">
            <p>
              {t("names.editor.notOwnerBanner", {
                owner: shortAddress(target.owner),
                name: target.fullName,
              })}
            </p>
            {!wallet && wallets.length > 0 && (
              <div className="nm-dialog-connect-row">
                {wallets.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="nm-button nm-button-quiet nm-button-sm"
                    disabled={connecting}
                    onClick={() => void handleConnect(option)}
                  >
                    {option.icon ? (
                      <img src={option.icon} alt="" width={16} height={16} />
                    ) : (
                      <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {connecting
                      ? t("names.claim.connecting")
                      : t("names.claim.connectWith", {
                          wallet: option.name || t("names.claim.browserWallet"),
                        })}
                  </button>
                ))}
              </div>
            )}
            {connectError && <p className="nm-field-error">{describeProblem(connectError)}</p>}
          </div>
        </div>
      )}

      <ul className="nm-review-list">
        {reviewChanges.map((change) => (
          <ReviewChangeItem
            key={change.id}
            change={change}
            state={txStates[change.id] ?? { status: "idle" }}
            describeProblem={describeProblem}
            onStopWaiting={onStopWaiting}
          />
        ))}
      </ul>

      {allSaved && (
        <div className="nm-dialog-success" role="status">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            {savedBitsocialSet
              ? t(isProfile ? "names.claim.doneProfile" : "names.claim.doneCommunity", {
                  name: target.fullName,
                })
              : t("names.editor.allSaved", { name: target.fullName })}
          </p>
        </div>
      )}
    </div>
  );
}

function EditorFooter({
  inReview,
  allSaved,
  busy,
  owned,
  hasUnresolved,
  hasFailed,
  remainingCount,
  plan,
  customRecordsPending,
  onBack,
  onReview,
  onSave,
  onClose,
}: {
  inReview: boolean;
  allSaved: boolean;
  busy: boolean;
  owned: boolean;
  hasUnresolved: boolean;
  hasFailed: boolean;
  remainingCount: number;
  plan: EditorPlan;
  customRecordsPending: boolean;
  onBack: () => void;
  onReview: () => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  if (inReview && allSaved) {
    return (
      <div className="nm-dialog-footer">
        <div />
        <div className="nm-dialog-footer-actions">
          <button type="button" className="nm-button nm-button-primary" onClick={onClose}>
            {t("names.editor.done")}
          </button>
        </div>
      </div>
    );
  }

  if (inReview) {
    return (
      <div className="nm-dialog-footer">
        <button
          type="button"
          className="nm-button nm-button-quiet nm-button-sm"
          disabled={busy}
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("names.editor.back")}
        </button>
        <div className="nm-dialog-footer-actions">
          <button
            type="button"
            className="nm-button nm-button-quiet"
            disabled={busy}
            onClick={onClose}
          >
            {t("names.editor.cancel")}
          </button>
          <button
            type="button"
            className="nm-button nm-button-primary"
            disabled={busy || !owned || hasUnresolved || remainingCount === 0}
            onClick={onSave}
          >
            {hasFailed
              ? t("names.editor.retryRemaining", { count: remainingCount })
              : remainingCount === 1
                ? t("names.claim.recordAction")
                : t("names.editor.saveChanges", { count: remainingCount })}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="nm-dialog-footer">
      <span className="nm-dialog-footer-note" data-tone={plan.hasErrors ? "bad" : undefined}>
        {plan.hasErrors
          ? t("names.editor.fixErrors")
          : customRecordsPending
            ? t("names.manage.loadingCustomRecords")
            : plan.changes.length === 0
              ? t("names.editor.noChanges")
              : plan.changes.length === 1
                ? t("names.editor.oneChange")
                : t("names.editor.manyChanges", { count: plan.changes.length })}
      </span>
      <div className="nm-dialog-footer-actions">
        <button type="button" className="nm-button nm-button-quiet" onClick={onClose}>
          {t("names.editor.cancel")}
        </button>
        <button
          type="button"
          className="nm-button nm-button-primary"
          disabled={plan.hasErrors || customRecordsPending || plan.changes.length === 0}
          onClick={onReview}
        >
          {t("names.editor.review")}
        </button>
      </div>
    </div>
  );
}

function EditorHeader({
  displayName,
  initialChar,
  kind,
  busy,
}: {
  displayName: string;
  initialChar: string;
  kind: Kind;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const base = displayName.replace(/\.bso$/i, "");
  return (
    <div className="nm-dialog-header">
      <div className="nm-dialog-identity">
        <div className="nm-dialog-avatar" data-kind={kind} aria-hidden="true">
          {initialChar}
        </div>
        <Dialog.Title className="nm-dialog-name-pill" dir="ltr">
          <span>{base}</span>
          <span className="nm-dialog-name-tld">.bso</span>
        </Dialog.Title>
      </div>
      <Dialog.Close asChild>
        <button
          type="button"
          className="nm-dialog-close"
          disabled={busy}
          aria-label={t("common.close")}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </Dialog.Close>
    </div>
  );
}

function EditorTxLink({ hash }: { hash: Hash }) {
  const { t } = useTranslation();
  const url = etherscanUrl("tx", hash);
  if (!url) return null;
  return (
    <>
      {" "}
      <OutboundLink href={url}>{t("names.claim.viewTx")}</OutboundLink>
    </>
  );
}
