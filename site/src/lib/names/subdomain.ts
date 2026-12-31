import type { Address, Hash } from "viem";
import {
  hasCurrentSubdomain,
  NAMES_CHAIN,
  REGISTRY,
  tokenIdForFullName,
} from "@/lib/names/registry";
import { sendRegistryCall, type WalletOption } from "@/lib/names/wallet";

export function stripParentSuffix(input: string, parent: string) {
  const value = input.trim();
  const suffix = `.${parent}`;
  return value.toLowerCase().endsWith(suffix) ? value.slice(0, -suffix.length) : input;
}

// registerSubdomain can also replace a child and clear all its records. This UI only
// creates new names. Keep the lock through confirmation, including across tabs.
const pending = new Set<bigint>();
const confirmedAt = new Map<string, bigint>();

// A tab taking the lock just after confirmation may read from a lagging RPC.
// Keep a local fallback for browsers that block storage.
function confirmationBlock(key: string) {
  const local = confirmedAt.get(key);
  try {
    const value = window.localStorage.getItem(key);
    if (value && /^[1-9]\d{0,15}$/.test(value)) {
      const stored = BigInt(value);
      if (local === undefined || stored > local) return stored;
    }
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return local;
}

export async function registerNewSubdomain(
  wallet: WalletOption,
  account: Address,
  parent: string,
  label: string,
  onSent: (hash: Hash) => void,
) {
  const id = tokenIdForFullName(`${label}.${parent}`);
  const key = `bso-subdomain-${NAMES_CHAIN.id}-${REGISTRY?.address.toLowerCase()}-${id}`;
  const register = async () => {
    if (await hasCurrentSubdomain(id, confirmationBlock(key))) return "exists" as const;

    const receipt = await sendRegistryCall(
      wallet,
      account,
      {
        functionName: "registerSubdomain",
        args: [label, tokenIdForFullName(parent)],
      },
      onSent,
    );
    confirmedAt.set(key, receipt.blockNumber);
    try {
      window.localStorage.setItem(key, receipt.blockNumber.toString());
    } catch {
      // The write succeeded on chain regardless of local storage availability.
    }
    return receipt.blockNumber;
  };
  if (pending.has(id)) return "pending";
  pending.add(id);
  try {
    if (!navigator.locks) return await register();
    return await navigator.locks.request(key, { ifAvailable: true }, (lock) =>
      lock ? register() : Promise.resolve("pending" as const),
    );
  } finally {
    pending.delete(id);
  }
}
