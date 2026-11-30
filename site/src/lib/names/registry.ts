import {
  type Address,
  type Chain,
  createPublicClient,
  defineChain,
  encodeAbiParameters,
  fallback,
  type Hex,
  http,
  keccak256,
  parseAbi,
  toHex,
  zeroAddress,
} from "viem";
import { mainnet } from "viem/chains";
import { namehash } from "viem/ens";
import { BSO_FEE_SAFE_ADDRESS } from "@/lib/site";
import { checkSpelling } from "./spelling";

/**
 * The BSIP-13 registry on Ethereum mainnet: its address and the block it was deployed in, where
 * the activity feed starts reading.
 */
const DEPLOYED_REGISTRY: { address: Address; fromBlock: bigint } | null = {
  address: "0x85085e9074542F7608D6B54F1151448f0f54b011",
  fromBlock: 26_527_619n,
};

// The dev server can point the page at a local test chain instead (see chain/README.md,
// "Testing the Names Page Against a Local Chain").
const env = import.meta.env;
const devRpcUrl = import.meta.env.DEV ? env.VITE_NAMES_RPC_URL : undefined;
const devRegistry = import.meta.env.DEV ? env.VITE_NAMES_REGISTRY : undefined;

export const NAMES_CHAIN: Chain = devRpcUrl
  ? defineChain({
      id: Number(env.VITE_NAMES_CHAIN_ID ?? 31337),
      name: "Local test chain",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [devRpcUrl] } },
    })
  : mainnet;

export const REGISTRY = devRegistry
  ? { address: devRegistry as Address, fromBlock: BigInt(env.VITE_NAMES_FROM_BLOCK ?? 0) }
  : DEPLOYED_REGISTRY;

export const publicClient = createPublicClient({
  chain: NAMES_CHAIN,
  transport: devRpcUrl
    ? http(devRpcUrl)
    : fallback([
        http("https://ethereum-rpc.publicnode.com"),
        http("https://eth.llamarpc.com"),
        http("https://eth.drpc.org"),
      ]),
});

/** The upstream NameNFT functions the page uses, plus the fork's opening gate (BSIP-13). */
export const REGISTRY_ABI = parseAbi([
  "function records(uint256 tokenId) view returns (string label, uint256 parent, uint64 expiresAt, uint64 epoch, uint64 parentEpoch)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function text(uint256 tokenId, string key) view returns (string)",
  "function resolve(uint256 tokenId) view returns (address)",
  "function getPremium(uint256 tokenId) view returns (uint256)",
  "function commitments(bytes32 commitment) view returns (uint256)",
  "function commit(bytes32 commitment)",
  "function reveal(string label, bytes32 secret) payable returns (uint256)",
  "function renew(uint256 tokenId) payable",
  "function setText(uint256 tokenId, string key, string value)",
  "function openAt() view returns (uint256)",
  "function SEED_END() view returns (uint256)",
  "event NameRegistered(uint256 indexed tokenId, string label, address indexed owner, uint256 expiresAt)",
  "error Expired()",
  "error Unauthorized()",
  "error InsufficientFee()",
  "error AlreadyCommitted()",
  "error CommitmentTooNew()",
  "error CommitmentTooOld()",
  "error AlreadyRegistered()",
  "error CommitmentNotFound()",
  "error InvalidName()",
  "error InvalidLength()",
  "error NotOpen()",
  "error Frozen()",
  "error LabelTooShort()",
]);

const SAFE_ABI = parseAbi([
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
]);

export const DAY = 86_400;
export const YEAR = 365 * DAY;
export const GRACE_PERIOD = 90 * DAY;
export const MIN_COMMITMENT_AGE = 60;
export const MAX_COMMITMENT_AGE = DAY;
export const RECORD_KEY = "bitsocial";

const ETHER = 10n ** 18n;

/**
 * Price per 365 days by length in Unicode code points, as the registry's `getFee` computes it
 * (BSIP-13 change 5).
 */
export function feeForLength(codePoints: number): bigint {
  if (codePoints === 1) return ETHER / 2n;
  if (codePoints === 2) return ETHER / 10n;
  if (codePoints === 3) return ETHER / 20n;
  if (codePoints === 4) return ETHER / 100n;
  return ETHER / 2000n;
}

export function tokenIdFor(label: string): bigint {
  return BigInt(namehash(`${label}.bso`));
}

export type NameState =
  | { status: "available"; premium: bigint }
  | { status: "premium"; premium: bigint; releasedAt: number }
  | { status: "grace"; owner: Address; expiresAt: number }
  | { status: "taken"; owner: Address; expiresAt: number; record: string };

/**
 * A name's state at the latest block, but no older than `minBlock` (a transaction's block, or the
 * block of an earlier read): the public RPCs are load balancers, and the node answering the read
 * can be a block behind the one that returned the receipt or answered last time.
 */
export async function lookupName(label: string, minBlock?: bigint): Promise<NameState> {
  return (await lookupNameAt(label, minBlock)).state;
}

const CATCH_UP_TRIES = 6;
const CATCH_UP_MS = 2_000;

/** `lookupName`, with the block it read at, so a later read of the name can stay at or above it. */
export async function lookupNameAt(
  label: string,
  minBlock?: bigint,
): Promise<{ state: NameState; block: bigint }> {
  const registry = requireRegistry();
  const tokenId = tokenIdFor(label);
  // One block for every read below: left at "latest", each call could be answered at a different
  // head, and the block reported back could be older than the state that was read.
  let head = await publicClient.getBlockNumber();
  // The node answering can be a block behind the one that returned a receipt. Asking it for a
  // block it doesn't have yet fails the lookup, so give it a block's time to catch up first.
  let tries = 0;
  for (; minBlock !== undefined && head < minBlock && tries < CATCH_UP_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, CATCH_UP_MS));
    head = await publicClient.getBlockNumber({ cacheTime: 0 });
  }
  const blockNumber = minBlock !== undefined && minBlock > head ? minBlock : head;
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber } as const;
  const readAll = () =>
    Promise.all([
      publicClient.readContract({ ...read, functionName: "records", args: [tokenId] }),
      publicClient.readContract({ ...read, functionName: "getPremium", args: [tokenId] }),
      publicClient.getBlock({ blockNumber }),
    ]);
  // After a transaction, the node that reads the block can lag the one that reported the head,
  // so these reads get what is left of the same wait before the lookup is reported as failed.
  let result: Awaited<ReturnType<typeof readAll>> | undefined;
  while (!result) {
    try {
      result = await readAll();
    } catch (error) {
      if (minBlock === undefined || tries >= CATCH_UP_TRIES) throw error;
      tries++;
      await new Promise((resolve) => setTimeout(resolve, CATCH_UP_MS));
    }
  }
  const [record, premium, block] = result;
  const [storedLabel, , expiresAtRaw] = record;
  const now = Number(block.timestamp);
  const expiresAt = Number(expiresAtRaw);

  if (!storedLabel || now > expiresAt + GRACE_PERIOD) {
    const state: NameState =
      premium > 0n
        ? { status: "premium", premium, releasedAt: expiresAt + GRACE_PERIOD }
        : { status: "available", premium };
    return { state, block: block.number };
  }

  const owner = await publicClient.readContract({
    ...read,
    functionName: "ownerOf",
    args: [tokenId],
  });
  if (now > expiresAt) return { state: { status: "grace", owner, expiresAt }, block: block.number };

  const value = await publicClient.readContract({
    ...read,
    functionName: "text",
    args: [tokenId, RECORD_KEY],
  });
  return { state: { status: "taken", owner, expiresAt, record: value }, block: block.number };
}

/**
 * A subname such as chat.alice.bso, given as its labels from the left. Subnames have no expiry of
 * their own and are active only while their parent is and has not reclaimed them (BSIP-13), which
 * the registry's `resolve` reports by returning the zero address. Null if it was never registered.
 */
export async function lookupSubname(
  labels: string[],
): Promise<{ owner: Address; active: boolean; record: string } | null> {
  const registry = requireRegistry();
  const tokenId = BigInt(namehash(`${labels.join(".")}.bso`));
  const read = { address: registry.address, abi: REGISTRY_ABI } as const;
  const [storedLabel] = await publicClient.readContract({
    ...read,
    functionName: "records",
    args: [tokenId],
  });
  if (!storedLabel) return null;
  const [owner, resolved, record] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "ownerOf", args: [tokenId] }),
    publicClient.readContract({ ...read, functionName: "resolve", args: [tokenId] }),
    publicClient.readContract({ ...read, functionName: "text", args: [tokenId, RECORD_KEY] }),
  ]);
  return { owner, active: resolved !== zeroAddress, record };
}

/**
 * When public registration opens: `openAt` once the last seed sets it, or `SEED_END`, whichever
 * comes first (BSIP-13, Seeding). Throws when either can't be read, so an unknown opening is never
 * mistaken for an open registry.
 */
export async function readOpening(): Promise<number> {
  const registry = requireRegistry();
  const read = { address: registry.address, abi: REGISTRY_ABI } as const;
  const [openAt, seedEnd] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "openAt" }),
    publicClient.readContract({ ...read, functionName: "SEED_END" }),
  ]);
  return Number(openAt > 0n && openAt < seedEnd ? openAt : seedEnd);
}

/** When a commitment was mined, from the registry's own record, or null if it isn't on chain. */
export async function readCommitmentTime(commitment: Hex): Promise<number | null> {
  const registry = requireRegistry();
  const committedAt = await publicClient.readContract({
    address: registry.address,
    abi: REGISTRY_ABI,
    functionName: "commitments",
    args: [commitment],
  });
  return committedAt > 0n ? Number(committedAt) : null;
}

export type Registration = {
  tokenId: bigint;
  label: string;
  owner: Address;
  registeredAt: number;
  txHash: Hex;
};

const LOG_WINDOW = 50_000n;

/**
 * The newest registrations, read backwards from the head in windows public RPCs accept. A
 * superseded refresh aborts `signal`, which stops the scan at the next window.
 */
export async function readRecentRegistrations(
  limit: number,
  signal?: AbortSignal,
): Promise<Registration[]> {
  const registry = requireRegistry();
  const head = await publicClient.getBlockNumber();
  const found: Registration[] = [];

  for (let to = head; to >= registry.fromBlock && found.length < limit; to -= LOG_WINDOW) {
    signal?.throwIfAborted();
    const from =
      to - LOG_WINDOW + 1n > registry.fromBlock ? to - LOG_WINDOW + 1n : registry.fromBlock;
    const logs = await publicClient.getContractEvents({
      address: registry.address,
      abi: REGISTRY_ABI,
      eventName: "NameRegistered",
      fromBlock: from,
      toBlock: to,
    });
    for (const log of logs.reverse()) {
      const { tokenId, label, owner, expiresAt } = log.args;
      if (tokenId === undefined || !label || !owner || expiresAt === undefined) continue;
      // A subname (seeded at launch, or created by its parent's holder) has no expiry, and its
      // event carries only its own label, so the feed lists top-level names only.
      if (expiresAt === 0n) continue;
      // The registry does not enforce ENS normalization (BSIP-13 leaves it to clients), so a
      // direct call can register a look-alike of another name or a label with control
      // characters. Apps never resolve such a name, and the feed leaves it out.
      const spelling = checkSpelling(label);
      if (!spelling?.ok || spelling.label !== label) continue;
      // Every top-level registration runs 365 days, so its time needs no block lookup.
      found.push({
        tokenId,
        label,
        owner,
        registeredAt: Number(expiresAt) - YEAR,
        txHash: log.transactionHash,
      });
    }
    if (from === registry.fromBlock) break;
  }
  return found.slice(0, limit);
}

export async function readFeeSafe(): Promise<{ threshold: number; owners: number }> {
  const read = { address: BSO_FEE_SAFE_ADDRESS, abi: SAFE_ABI } as const;
  const [threshold, owners] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "getThreshold" }),
    publicClient.readContract({ ...read, functionName: "getOwners" }),
  ]);
  return { threshold: Number(threshold), owners: owners.length };
}

/**
 * The commitment `reveal` checks: keccak256(abi.encode(label, owner, secret)), computed here
 * rather than through `makeCommitment` so the label never reaches an RPC before it is committed.
 */
export function makeCommitment(label: string, owner: Address, secret: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes" }, { type: "address" }, { type: "bytes32" }],
      [toHex(new TextEncoder().encode(label)), owner, secret],
    ),
  );
}

export function randomSecret(): Hex {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

function requireRegistry() {
  if (!REGISTRY) throw new Error("The .bso registry is not deployed yet.");
  return REGISTRY;
}

export function etherscanUrl(kind: "address" | "tx" | "token", value: string): string | null {
  if (NAMES_CHAIN.id !== mainnet.id) return null;
  return `https://etherscan.io/${kind}/${value}`;
}
