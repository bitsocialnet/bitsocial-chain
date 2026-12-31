import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hash } from "viem";
import { etherscanUrl } from "@/lib/names/registry";
import { checkSpelling } from "@/lib/names/spelling";
import { registerNewSubdomain, stripParentSuffix } from "@/lib/names/subdomain";
import { describeError, type TransactionProblem } from "@/lib/names/wallet";
import type { ConnectedWallet } from "@/names/ClaimSection";
import { spellingProblemText, Ticking, transactionProblemText } from "@/names/format";
import OutboundLink from "@/names/OutboundLink";

type Status =
  | "idle"
  | "signing"
  | "sent"
  | "stopped"
  | "created"
  | "exists"
  | "pending"
  | TransactionProblem;
type Registration = { status: Status; hash?: Hash; sentAt?: number; background?: boolean };

type FormProps = {
  parent: string;
  wallet: ConnectedWallet;
  disabled: boolean;
  onCreated: (fullName: string, block: bigint) => void;
  onEdit: (fullName: string) => void;
};

function useRegistrations({ parent, wallet, onCreated }: FormProps) {
  // Stopping the wait frees the form for a different label. Each transaction
  // keeps its own state and lock until it settles, even if it finishes later.
  const [registrations, setRegistrations] = useState<Record<string, Registration>>({});

  async function register(label: string) {
    const name = `${label}.${parent}`;
    const update = (next: Registration) => setRegistrations((all) => ({ ...all, [name]: next }));
    // Keep the transaction link and whether the user moved on to another label.
    const finish = (status: Status) =>
      setRegistrations((all) => ({
        ...all,
        [name]: { ...all[name], status },
      }));
    update({ status: "signing" });
    try {
      const result = await registerNewSubdomain(
        wallet.option,
        wallet.account,
        parent,
        label,
        (sent) => {
          update({ status: "sent", hash: sent, sentAt: Date.now() / 1000 });
        },
      );
      if (typeof result !== "bigint") {
        finish(result);
        return;
      }
      finish("created");
      onCreated(name, result);
    } catch (error) {
      const problem = describeError(error);
      finish(
        problem.kind === "revert" && problem.error === "AlreadyRegistered" ? "exists" : problem,
      );
    }
  }

  function stopWaiting(name: string) {
    setRegistrations((all) => {
      const current = all[name];
      if (current?.status !== "sent") return all;
      return { ...all, [name]: { ...current, status: "stopped", background: true } };
    });
  }

  return { registrations, register, stopWaiting };
}

function registrationState(
  t: TFunction,
  name: string | null,
  current: Registration | undefined,
  disabled: boolean,
) {
  const status = current?.status ?? "idle";
  const busy = status === "signing" || status === "sent";
  const canCreate =
    !disabled && (status === "idle" || status === "pending" || typeof status === "object");

  const problem =
    status === "exists" || status === "pending"
      ? t(`names.subdomain.${status}`, { name })
      : typeof status === "object"
        ? transactionProblemText(t, status)
        : null;
  return { status, busy, canCreate, problem };
}

export default function SubdomainForm(props: FormProps) {
  const { t } = useTranslation();
  const { parent, disabled, onEdit } = props;
  const [input, setInput] = useState("");
  const { registrations, register, stopWaiting } = useRegistrations(props);
  const spelling = checkSpelling(input, { topLevel: false });
  const label = spelling?.ok ? spelling.label : null;
  const name = label ? `${label}.${parent}` : null;
  const current = name ? registrations[name] : undefined;
  const { status, busy, canCreate, problem } = registrationState(t, name, current, disabled);
  const invalid = spelling?.ok === false;
  const error = invalid ? spellingProblemText(t, spelling) : problem;

  return (
    <form
      id="subdomain"
      className="nm-subdomain glass-card"
      aria-labelledby="nm-child-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (label && canCreate) void register(label);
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
            required
            value={input}
            readOnly={busy}
            placeholder="videos"
            dir="auto"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={error ? "nm-child-hint nm-child-error" : "nm-child-hint"}
            aria-invalid={invalid || status === "exists"}
            onChange={(event) => setInput(stripParentSuffix(event.target.value, parent))}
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
          <TransactionLink hash={current?.hash} />
        </p>
      )}
      {current && name && (
        <RegistrationStatus
          {...current}
          name={name}
          onStop={() => {
            stopWaiting(name);
            setInput("");
          }}
        />
      )}
      {Object.entries(registrations).map(
        ([child, entry]) =>
          entry.background &&
          child !== name && (
            <RegistrationStatus key={child} {...entry} name={child} onEdit={onEdit} />
          ),
      )}
    </form>
  );
}

function TransactionLink({ hash }: { hash?: Hash }) {
  const { t } = useTranslation();
  const tx = hash && etherscanUrl("tx", hash);
  return tx ? (
    <>
      {" "}
      <OutboundLink href={tx}>{t("names.claim.viewTx")}</OutboundLink>
    </>
  ) : null;
}

function RegistrationStatus({
  status,
  name,
  hash,
  sentAt,
  onStop,
  onEdit,
}: Registration & { name: string; onStop?: () => void; onEdit?: (name: string) => void }) {
  const { t } = useTranslation();
  if (onEdit && typeof status === "object") {
    return (
      <p role="alert" className="nm-problem">
        <bdi>{name}</bdi> · {transactionProblemText(t, status)}
        <TransactionLink hash={hash} />
      </p>
    );
  }
  if (status !== "signing" && status !== "sent" && status !== "created" && status !== "stopped")
    return null;
  return (
    <p role="status" className="nm-step-status" data-tone={status === "created" ? "ok" : "busy"}>
      {status === "stopped"
        ? t("names.subdomain.pending", { name })
        : status === "created"
          ? t("names.subdomain.created", { name })
          : t(hash ? "names.claim.waitingForTx" : "names.claim.confirmInWallet")}
      <TransactionLink hash={hash} />
      {status === "created" && onEdit && (
        <>
          {" "}
          <button type="button" className="nm-inline-button" onClick={() => onEdit(name)}>
            {t("names.manage.editRecords")} <bdi className="sr-only">{name}</bdi>
          </button>
        </>
      )}
      {status === "sent" && sentAt !== undefined && (
        <Ticking>
          {(now) =>
            now - sentAt >= 5 * 60 && (
              <>
                {" "}
                <button type="button" className="nm-inline-button" onClick={onStop}>
                  {t("names.claim.stopWaiting")}
                </button>
              </>
            )
          }
        </Ticking>
      )}
    </p>
  );
}
