import type { Address, Hash } from "viem";
import { publicClient, REGISTRY, REGISTRY_ABI, tokenIdForFullName } from "./registry";
import { sendRegistryCall, type WalletOption } from "./wallet";

export function stripParentSuffix(input: string, parent: string) {
  const value = input.trim();
  const suffix = `.${parent}`;
  return value.toLowerCase().endsWith(suffix) ? value.slice(0, -suffix.length) : input;
}

// registerSubdomain can also replace a child and clear all its records. This UI only
// creates new names. Keep the lock through confirmation, including across tabs.
const pending = new Set<bigint>();
const created = new Set<bigint>();

export async function registerNewSubdomain(
  wallet: WalletOption,
  account: Address,
  parent: string,
  label: string,
  onSent: (hash: Hash) => void,
) {
  const id = tokenIdForFullName(`${label}.${parent}`);
  const register = async () => {
    if (!REGISTRY) throw new Error("Missing registry");
    if (created.has(id)) return "exists" as const;
    const [existing] = await publicClient.readContract({
      address: REGISTRY.address,
      abi: REGISTRY_ABI,
      functionName: "records",
      args: [id],
    });
    if (existing) return "exists" as const;

    const receipt = await sendRegistryCall(
      wallet,
      account,
      {
        functionName: "registerSubdomain",
        args: [label, tokenIdForFullName(parent)],
      },
      onSent,
    );
    // A public RPC can still be behind the receipt when the visitor tries again.
    created.add(id);
    return receipt.blockNumber;
  };
  if (pending.has(id)) return "pending";
  pending.add(id);
  try {
    if (!navigator.locks) return await register();
    return await navigator.locks.request(`bso-subdomain-${id}`, { ifAvailable: true }, (lock) =>
      lock ? register() : Promise.resolve("pending" as const),
    );
  } finally {
    pending.delete(id);
  }
}
