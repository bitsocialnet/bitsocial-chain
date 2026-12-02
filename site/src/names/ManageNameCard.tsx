import { useEffect, useState } from "react";
import { Check, Copy, Pencil, SlidersHorizontal, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Address, isAddressEqual } from "viem";
import { parseBitsocialRecord } from "@/lib/names/key-address";
import { etherscanUrl, RECORD_KEY } from "@/lib/names/registry";
import type { WalletOption } from "@/lib/names/wallet";
import { shortAddress } from "./format";
import OutboundLink from "./OutboundLink";
import type { CustomRecordsState } from "./use-custom-records";

function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard API unavailable in restricted contexts; value remains selectable.
    }
  }

  return (
    <button
      type="button"
      className="nm-copy-button"
      onClick={() => void copy()}
      aria-label={copied ? t("names.manage.copied") : label}
      title={copied ? t("names.manage.copied") : label}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

function ManageActionSlot({
  owned,
  connected,
  owner,
  wallets,
  connecting,
  onConnect,
  onEdit,
}: {
  owned: boolean;
  connected: boolean;
  owner: Address;
  wallets: WalletOption[];
  connecting: boolean;
  onConnect: (option: WalletOption) => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation();

  if (owned) {
    return (
      <button type="button" className="nm-button nm-button-primary" onClick={onEdit}>
        <Pencil className="h-4 w-4" aria-hidden="true" />
        {t("names.manage.editRecords")}
      </button>
    );
  }
  if (connected) {
    return (
      <span className="nm-manage-owner-hint">
        {t("names.manage.onlyOwnerCanEdit", { owner: shortAddress(owner) })}
      </span>
    );
  }
  if (wallets.length === 0) {
    return <span className="nm-manage-owner-hint">{t("names.manage.connectToEditHint")}</span>;
  }
  if (wallets.length === 1) {
    const only = wallets[0];
    return (
      <button
        type="button"
        className="nm-button nm-button-primary"
        disabled={connecting}
        onClick={() => onConnect(only)}
      >
        {only.icon ? (
          <img src={only.icon} alt="" width={18} height={18} />
        ) : (
          <Wallet className="h-4 w-4" aria-hidden="true" />
        )}
        {connecting ? t("names.claim.connecting") : t("names.manage.connectToEdit")}
      </button>
    );
  }
  return (
    <div className="nm-manage-wallet-group">
      {wallets.map((option) => (
        <button
          key={option.id}
          type="button"
          className="nm-button nm-button-primary"
          disabled={connecting}
          onClick={() => onConnect(option)}
        >
          {option.icon && <img src={option.icon} alt="" width={18} height={18} />}
          {connecting
            ? t("names.claim.connecting")
            : t("names.claim.connectWith", {
                wallet: option.name || t("names.claim.browserWallet"),
              })}
        </button>
      ))}
    </div>
  );
}

function CustomRecordsList({
  customRecords,
  onRetry,
}: {
  customRecords: CustomRecordsState;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  if (customRecords.status === "loading") {
    return <p className="nm-manage-detail-muted">{t("names.manage.loadingCustomRecords")}</p>;
  }
  if (customRecords.status === "error") {
    return (
      <p className="nm-manage-detail-muted">
        {t("names.manage.customRecordsLoadFailed")}{" "}
        <button type="button" className="nm-inline-button" onClick={onRetry}>
          {t("names.checks.retry")}
        </button>
      </p>
    );
  }
  if (customRecords.records.length === 0) {
    return <p className="nm-manage-detail-muted">{t("names.manage.noCustomRecords")}</p>;
  }

  return (
    <dl className="nm-custom-list">
      {customRecords.records.map((entry) => (
        <div key={entry.key} className="nm-custom-list-row">
          <dt>{entry.key}</dt>
          <dd>
            <span>{entry.value}</span>
            <CopyButton
              value={entry.value}
              label={t("names.manage.copyCustomRecord", { key: entry.key })}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function ManageNameCard({
  fullName,
  owner,
  record,
  resolvedAddress,
  owned,
  connected,
  wallets,
  connecting,
  onConnect,
  customRecords,
  onRetryCustomRecords,
  onEdit,
}: {
  fullName: string;
  owner: Address;
  record: string;
  resolvedAddress: Address;
  owned: boolean;
  connected: boolean;
  wallets: WalletOption[];
  connecting: boolean;
  onConnect: (option: WalletOption) => void;
  customRecords: CustomRecordsState;
  onRetryCustomRecords: () => void;
  onEdit: (tab: "bitsocial" | "advanced") => void;
}) {
  const { t } = useTranslation();
  const parsed = record ? parseBitsocialRecord(record) : null;
  const resolvesToOwner = isAddressEqual(resolvedAddress, owner);
  const resolvedUrl = etherscanUrl("address", resolvedAddress);

  return (
    <div className="nm-manage-card glass-card">
      <div className="nm-manage-card-head">
        <div>
          <h3 className="nm-step-title">{t("names.manage.recordsTitle")}</h3>
          <p className="nm-step-text">{t("names.manage.recordsLead", { name: fullName })}</p>
        </div>

        <div className="nm-manage-card-actions">
          <ManageActionSlot
            owned={owned}
            connected={connected}
            owner={owner}
            wallets={wallets}
            connecting={connecting}
            onConnect={onConnect}
            onEdit={() => onEdit("bitsocial")}
          />
        </div>
      </div>

      <div className="nm-record-spotlight" data-empty={!record || undefined}>
        <div className="nm-record-spotlight-head">
          <div className="nm-record-key-group">
            <span className="nm-record-key-pill">{RECORD_KEY}</span>
            <span className="nm-record-key-desc">{t("names.manage.bitsocialKeyDesc")}</span>
          </div>
          <span className="nm-record-badge" data-tone={record ? "ok" : "neutral"}>
            {t(record ? "names.manage.statusSet" : "names.manage.statusEmpty")}
          </span>
        </div>

        {record ? (
          <div className="nm-record-value-block">
            <div className="nm-record-value-row">
              <code className="nm-record-value">
                {parsed?.ok ? parsed.parsed.publicKey : record}
              </code>
              <CopyButton value={record} label={t("names.manage.copyRecord")} />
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
            {parsed && !parsed.ok && (
              <p className="nm-record-warn">{t("names.manage.malformedRecordWarning")}</p>
            )}
          </div>
        ) : (
          <p className="nm-record-empty">
            {t("names.manage.bitsocialEmpty", { name: fullName })}{" "}
            {owned && (
              <button
                type="button"
                className="nm-inline-button"
                onClick={() => onEdit("bitsocial")}
              >
                {t("names.manage.setKeyNow")}
              </button>
            )}
          </p>
        )}
      </div>

      <div className="nm-manage-secondary">
        <div className="nm-manage-detail">
          <div className="nm-manage-detail-head">
            <span className="nm-manage-detail-label">{t("names.manage.ethAddressLabel")}</span>
            <span className="nm-manage-detail-tag">
              {t(resolvesToOwner ? "names.manage.ownerDefaultTag" : "names.manage.customTag")}
            </span>
          </div>
          <div className="nm-manage-detail-value-row">
            {resolvedUrl ? (
              <OutboundLink href={resolvedUrl} className="nm-mono-link">
                {shortAddress(resolvedAddress)}
              </OutboundLink>
            ) : (
              <code className="nm-mono-text">{shortAddress(resolvedAddress)}</code>
            )}
            <CopyButton value={resolvedAddress} label={t("names.manage.copyAddress")} />
          </div>
        </div>

        <div className="nm-manage-detail">
          <div className="nm-manage-detail-head">
            <span className="nm-manage-detail-label">{t("names.manage.customRecordsLabel")}</span>
            {owned && (
              <button
                type="button"
                className="nm-inline-button nm-manage-advanced-link"
                onClick={() => onEdit("advanced")}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {t("names.manage.editInAdvanced")}
              </button>
            )}
          </div>
          <CustomRecordsList customRecords={customRecords} onRetry={onRetryCustomRecords} />
        </div>
      </div>
    </div>
  );
}
