import { useState } from "react";
import { ChevronDown, ChevronUp, LogOut, Search, Wallet, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type OwnedName, REGISTRY } from "@/lib/names/registry";
import {
  connectWallet,
  describeError,
  type TransactionProblem,
  useWallets,
  type WalletOption,
} from "@/lib/names/wallet";
import type { ConnectedWallet } from "./ClaimSection";
import { shortAddress } from "./format";
import type { OwnedNamesState } from "./use-owned-names";

const INLINE_LIMIT = 6;
const EXPAND_THRESHOLD = 8;

function OwnedChip({
  item,
  selected,
  onPick,
}: {
  item: OwnedName;
  selected: boolean;
  onPick: (item: OwnedName) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="nm-owned-chip"
      data-active={selected || undefined}
      data-grace={item.status === "grace" || undefined}
      aria-pressed={item.topLevelLabel !== null ? selected : undefined}
      onClick={() => onPick(item)}
    >
      <span className="nm-owned-chip-name">{item.fullName}</span>
      {item.status === "grace" && (
        <span className="nm-owned-chip-tag">{t("names.manage.graceTag")}</span>
      )}
    </button>
  );
}

function OwnedNamesStrip({
  ownedNames,
  activeLabel,
  expanded,
  onToggleExpanded,
  onRetry,
  onPick,
}: {
  ownedNames: OwnedNamesState;
  activeLabel: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onRetry: () => void;
  onPick: (item: OwnedName) => void;
}) {
  const { t } = useTranslation();

  if (ownedNames.status === "loading") {
    return <span className="nm-wallet-muted">{t("names.manage.loadingNames")}</span>;
  }
  if (ownedNames.status === "error") {
    return (
      <span className="nm-wallet-muted">
        {t("names.manage.namesLoadFailed")}{" "}
        <button type="button" className="nm-inline-button" onClick={onRetry}>
          {t("names.checks.retry")}
        </button>
      </span>
    );
  }
  if (ownedNames.names.length === 0) {
    return <span className="nm-wallet-muted">{t("names.manage.noOwnedNames")}</span>;
  }

  const many = ownedNames.names.length > EXPAND_THRESHOLD;
  let visible = ownedNames.names;
  if (many) {
    const activeItem =
      activeLabel !== null
        ? ownedNames.names.find((item) => item.topLevelLabel === activeLabel)
        : undefined;
    const head = ownedNames.names
      .filter((item) => item !== activeItem)
      .slice(0, activeItem ? INLINE_LIMIT - 1 : INLINE_LIMIT);
    visible = activeItem ? [activeItem, ...head] : head;
  }

  return (
    <div className="nm-owned-chips">
      {!expanded &&
        visible.map((item) => (
          <OwnedChip
            key={item.tokenId.toString()}
            item={item}
            selected={item.topLevelLabel !== null && item.topLevelLabel === activeLabel}
            onPick={onPick}
          />
        ))}
      {many && (
        <button
          type="button"
          className="nm-owned-more"
          aria-expanded={expanded}
          onClick={onToggleExpanded}
        >
          {expanded
            ? t("names.manage.hideAllNames")
            : t("names.manage.showAllNames", { count: ownedNames.names.length })}
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
}

function OwnedNamesTray({
  names,
  activeLabel,
  filter,
  onFilter,
  onPick,
}: {
  names: OwnedName[];
  activeLabel: string | null;
  filter: string;
  onFilter: (value: string) => void;
  onPick: (item: OwnedName) => void;
}) {
  const { t } = useTranslation();
  const needle = filter.trim().toLowerCase();
  const filtered = needle
    ? names.filter((item) => item.fullName.toLowerCase().includes(needle))
    : names;

  return (
    <div className="nm-owned-tray">
      <div className="nm-owned-filter">
        <Search className="h-4 w-4 nm-owned-filter-icon" aria-hidden="true" />
        <input
          type="search"
          className="nm-owned-filter-input"
          value={filter}
          onChange={(event) => onFilter(event.target.value)}
          placeholder={t("names.manage.filterNamesPlaceholder", { count: names.length })}
          aria-label={t("names.manage.filterNamesPlaceholder", { count: names.length })}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {filter && (
          <button
            type="button"
            className="nm-owned-filter-clear"
            onClick={() => onFilter("")}
            aria-label={t("names.editor.clearField")}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="nm-wallet-muted nm-owned-empty">{t("names.manage.noMatchingNames")}</p>
      ) : (
        <div className="nm-owned-tray-grid">
          {filtered.map((item) => (
            <OwnedChip
              key={item.tokenId.toString()}
              item={item}
              selected={item.topLevelLabel !== null && item.topLevelLabel === activeLabel}
              onPick={onPick}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function WalletBar({
  wallet,
  onWallet,
  onDisconnect,
  ownedNames,
  onRetryOwnedNames,
  activeLabel,
  onPickTopLevel,
  onPickSubname,
}: {
  wallet: ConnectedWallet | null;
  onWallet: (wallet: ConnectedWallet) => void;
  onDisconnect: () => void;
  ownedNames: OwnedNamesState;
  onRetryOwnedNames: () => void;
  activeLabel: string | null;
  onPickTopLevel: (label: string) => void;
  onPickSubname: (fullName: string) => void;
}) {
  const { t } = useTranslation();
  const wallets = useWallets();
  const [choosing, setChoosing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [noWalletHint, setNoWalletHint] = useState(false);
  const [problem, setProblem] = useState<TransactionProblem | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("");

  if (!REGISTRY) return null;

  const manyNames = ownedNames.status === "ready" && ownedNames.names.length > EXPAND_THRESHOLD;
  const showTray = Boolean(wallet) && manyNames && expanded;

  async function connect(option: WalletOption) {
    setProblem(null);
    setNoWalletHint(false);
    setConnecting(true);
    try {
      const account = await connectWallet(option);
      onWallet({ option, account });
      setChoosing(false);
    } catch (error) {
      setProblem(describeError(error));
    } finally {
      setConnecting(false);
    }
  }

  function handleConnectClick() {
    setProblem(null);
    if (wallets.length === 0) {
      setNoWalletHint(true);
      return;
    }
    if (wallets.length === 1) {
      void connect(wallets[0]);
      return;
    }
    setChoosing((open) => !open);
  }

  function formatProblem(value: TransactionProblem): string {
    if (value.kind === "rejected") return t("names.claim.rejected");
    if (value.kind === "noAccount") return t("names.claim.noAccount");
    if (value.kind === "revert") return t("names.claim.reverted", { error: value.error });
    return t("names.claim.failed", { message: value.message });
  }

  function handleOwnedClick(item: OwnedName) {
    setExpanded(false);
    setFilter("");
    if (item.topLevelLabel !== null) onPickTopLevel(item.topLevelLabel);
    else onPickSubname(item.fullName);
  }

  return (
    <div className="nm-wallet-bar" role="region" aria-label={t("names.manage.walletBarLabel")}>
      <div className="nm-wallet-bar-row">
        {wallet ? (
          <>
            <div className="nm-wallet-names">
              <span className="nm-wallet-names-label">
                {t("names.manage.yourNames")}
                {ownedNames.status === "ready" && ownedNames.names.length > 0 && (
                  <span className="nm-wallet-count">{ownedNames.names.length}</span>
                )}
              </span>
              <OwnedNamesStrip
                ownedNames={ownedNames}
                activeLabel={activeLabel}
                expanded={showTray}
                onToggleExpanded={() => setExpanded((value) => !value)}
                onRetry={onRetryOwnedNames}
                onPick={handleOwnedClick}
              />
            </div>

            <div className="nm-wallet-account">
              <span className="nm-wallet-pill">
                <span className="nm-wallet-dot" aria-hidden="true" />
                {shortAddress(wallet.account)}
              </span>
              <button
                type="button"
                className="nm-wallet-disconnect"
                onClick={() => {
                  setChoosing(false);
                  setProblem(null);
                  setExpanded(false);
                  setFilter("");
                  onDisconnect();
                }}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {t("names.manage.disconnect")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="nm-wallet-prompt">{t("names.manage.alreadyHoldPrompt")}</p>
            <button
              type="button"
              className="nm-wallet-connect"
              disabled={connecting}
              onClick={handleConnectClick}
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              {connecting ? t("names.claim.connecting") : t("names.claim.connect")}
            </button>
          </>
        )}
      </div>

      {showTray && (
        <OwnedNamesTray
          names={ownedNames.names}
          activeLabel={activeLabel}
          filter={filter}
          onFilter={setFilter}
          onPick={handleOwnedClick}
        />
      )}

      {!wallet && choosing && wallets.length > 1 && (
        <div className="nm-wallet-chooser" role="group" aria-label={t("names.manage.chooseWallet")}>
          {wallets.map((option) => (
            <button
              key={option.id}
              type="button"
              className="nm-wallet-option"
              disabled={connecting}
              onClick={() => void connect(option)}
            >
              {option.icon && <img src={option.icon} alt="" width={18} height={18} />}
              {option.name || t("names.claim.browserWallet")}
            </button>
          ))}
        </div>
      )}

      {!wallet && noWalletHint && (
        <p className="nm-wallet-feedback" role="status">
          {t("names.claim.noWallet")}
        </p>
      )}

      {problem && (
        <p className="nm-wallet-feedback" data-tone="bad" role="alert">
          {formatProblem(problem)}
        </p>
      )}
    </div>
  );
}
