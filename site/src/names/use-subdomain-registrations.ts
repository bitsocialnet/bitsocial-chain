import { useState } from "react";
import type { Hash } from "viem";
import { registerNewSubdomain } from "@/lib/names/subdomain";
import { describeError, type TransactionProblem } from "@/lib/names/wallet";
import type { ConnectedWallet } from "@/names/ClaimSection";

type Status =
  | "idle"
  | "signing"
  | "sent"
  | "stopped"
  | "created"
  | "exists"
  | "pending"
  | TransactionProblem;
export type Registration = { status: Status; hash?: Hash; sentAt?: number; background?: boolean };

type Registrations = Record<string, Registration>;

// The parent lookup hides the form while refreshing. Keep both the selected
// label and pending transactions in ClaimSection, scoped to the parent and
// account that started them. Late receipts update only their original scope.
export function useSubdomainRegistrations(
  scope: string,
  parent: string | null,
  wallet: ConnectedWallet | null,
  onCreated: (fullName: string, block: bigint) => void,
) {
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [byScope, setByScope] = useState<Record<string, Registrations>>({});
  const input = inputs[scope] ?? "";
  const setInput = (value: string) => setInputs((all) => ({ ...all, [scope]: value }));
  const registrations = byScope[scope] ?? {};
  const setRegistrations = (change: (entries: Registrations) => Registrations) =>
    setByScope((all) => ({ ...all, [scope]: change(all[scope] ?? {}) }));

  async function register(label: string) {
    if (!parent || !wallet) return;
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

  return { input, setInput, registrations, register, stopWaiting };
}
