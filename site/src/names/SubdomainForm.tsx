import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hash } from "viem";
import { etherscanUrl } from "@/lib/names/registry";
import { checkSpelling } from "@/lib/names/spelling";
import { registerNewSubdomain, stripParentSuffix } from "@/lib/names/subdomain";
import { describeError, type TransactionProblem } from "@/lib/names/wallet";
import type { ConnectedWallet } from "./ClaimSection";
import { spellingProblemText, transactionProblemText } from "./format";
import OutboundLink from "./OutboundLink";

type Status = "idle" | "signing" | "sent" | "created" | "exists" | "pending" | TransactionProblem;

export default function SubdomainForm({
  parent,
  wallet,
  disabled,
  onCreated,
  onEdit,
}: {
  parent: string;
  wallet: ConnectedWallet;
  disabled: boolean;
  onCreated: (fullName: string, block: bigint) => void;
  onEdit: (fullName: string) => void;
}) {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [hash, setHash] = useState<Hash>();
  const spelling = checkSpelling(input, { topLevel: false });
  const label = spelling?.ok ? spelling.label : null;
  const name = label ? `${label}.${parent}` : null;
  const busy = status === "signing" || status === "sent";
  const canCreate = !disabled && !busy && status !== "exists" && status !== "created";

  async function submit() {
    if (!label || !name || !canCreate) return;
    setStatus("signing");
    setHash(undefined);
    try {
      const result = await registerNewSubdomain(
        wallet.option,
        wallet.account,
        parent,
        label,
        (sent) => {
          setHash(sent);
          setStatus("sent");
        },
      );
      if (typeof result !== "bigint") {
        setStatus(result);
        return;
      }
      setStatus("created");
      onCreated(name, result);
    } catch (error) {
      const problem = describeError(error);
      setStatus(
        problem.kind === "revert" && problem.error === "AlreadyRegistered" ? "exists" : problem,
      );
    }
  }

  function problem() {
    if (spelling && !spelling.ok) return spellingProblemText(t, spelling);
    if (status === "exists" || status === "pending")
      return t(`names.subdomain.${status}`, { name });
    return typeof status === "string" ? null : transactionProblemText(t, status);
  }
  const error = problem();
  return (
    <form
      id="subdomain"
      className="nm-subdomain glass-card"
      aria-labelledby="nm-child-title"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="nm-step-title" id="nm-child-title">
        {t("names.subdomain.title")}
      </h3>
      <p className="nm-step-text" id="nm-child-hint">
        {t("names.subdomain.hint", { parent })}
      </p>
      <div className="nm-subdomain-row">
        <label className="nm-subdomain-field" dir="ltr">
          <span className="sr-only">{t("names.subdomain.label")}</span>
          <input
            value={input}
            readOnly={busy}
            placeholder="videos"
            dir="auto"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={error ? "nm-child-hint nm-child-error" : "nm-child-hint"}
            aria-invalid={Boolean(spelling && !spelling.ok) || status === "exists"}
            onChange={(event) => {
              setInput(stripParentSuffix(event.target.value, parent));
              setStatus("idle");
              setHash(undefined);
            }}
          />
          <span aria-hidden="true">.{parent}</span>
        </label>
        {status === "created" && name ? (
          <button
            type="button"
            className="nm-button nm-button-primary"
            onClick={() => onEdit(name)}
          >
            {t("names.manage.editRecords")}
          </button>
        ) : (
          <button
            type="submit"
            className="nm-button nm-button-primary"
            disabled={!canCreate || !name}
          >
            {name ? t("names.subdomain.action", { name }) : t("names.subdomain.title")}
          </button>
        )}
      </div>
      {error && (
        <p className="nm-problem" role="alert" id="nm-child-error">
          {error}
        </p>
      )}
      <RegistrationStatus status={status} name={name} hash={hash} />
    </form>
  );
}

function RegistrationStatus({
  status,
  name,
  hash,
}: {
  status: Status;
  name: string | null;
  hash?: Hash;
}) {
  const { t } = useTranslation();
  if (status !== "signing" && status !== "sent" && status !== "created") return null;
  const tx = hash && etherscanUrl("tx", hash);
  return (
    <p role="status" className="nm-step-status" data-tone={status === "created" ? "ok" : "busy"}>
      {status === "created"
        ? t("names.subdomain.created", { name })
        : t(hash ? "names.claim.waitingForTx" : "names.claim.confirmInWallet")}
      {tx && (
        <>
          {" "}
          <OutboundLink href={tx}>{t("names.claim.viewTx")}</OutboundLink>
        </>
      )}
    </p>
  );
}
