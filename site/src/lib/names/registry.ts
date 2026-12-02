import {
  type Address,
  type Chain,
  createPublicClient,
  decodeEventLog,
  defineChain,
  encodeAbiParameters,
  fallback,
  type Hex,
  http,
  isAddressEqual,
  keccak256,
  parseAbi,
  toEventSelector,
  toHex,
  zeroAddress,
} from "viem";
import { mainnet } from "viem/chains";
import { namehash } from "viem/ens";
import { BSO_FEE_SAFE_ADDRESS } from "@/lib/site";
import { RECORD_KEY } from "./key-address";

export { RECORD_KEY };

/**
 * The BSIP-13 registry on Ethereum mainnet: its address and the block it was deployed in, where
 * event lookups (`Transfer`, `TextChanged`) start reading.
 */
const DEPLOYED_REGISTRY: { address: Address; fromBlock: bigint } | null = {
  address: "0x85085e9074542F7608D6B54F1151448f0f54b011",
  fromBlock: 26_527_619n,
};

const BLOCKSCOUT_ORIGIN = "https://eth.blockscout.com";
const TEXT_CHANGED_TOPIC0 = toEventSelector("TextChanged(bytes32,string,string,string)");

// The dev server can point the page at a local test chain instead (see site/README.md,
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
        http("https://eth.drpc.org"),
        http("https://eth.llamarpc.com"),
      ]),
});

/** The upstream NameNFT functions and events the page uses, plus the fork's opening gate (BSIP-13). */
export const REGISTRY_ABI = parseAbi([
  "function records(uint256 tokenId) view returns (string label, uint256 parent, uint64 expiresAt, uint64 epoch, uint64 parentEpoch)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function balanceOf(address owner) view returns (uint256)",
  "function getFullName(uint256 tokenId) view returns (string)",
  "function text(uint256 tokenId, string key) view returns (string)",
  "function resolve(uint256 tokenId) view returns (address)",
  "function getPremium(uint256 tokenId) view returns (uint256)",
  "function commitments(bytes32 commitment) view returns (uint256)",
  "function commit(bytes32 commitment)",
  "function reveal(string label, bytes32 secret) payable returns (uint256)",
  "function renew(uint256 tokenId) payable",
  "function setText(uint256 tokenId, string key, string value)",
  "function setAddr(uint256 tokenId, address addr)",
  "function openAt() view returns (uint256)",
  "function SEED_END() view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed id)",
  "event TextChanged(bytes32 indexed node, string indexed indexedKey, string key, string value)",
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

export function nodeForFullName(fullName: string): Hex {
  const normalized = fullName.endsWith(".bso") ? fullName : `${fullName}.bso`;
  return namehash(normalized);
}

export function tokenIdForFullName(fullName: string): bigint {
  return BigInt(nodeForFullName(fullName));
}

export function tokenIdFor(label: string): bigint {
  return tokenIdForFullName(label);
}

export type NameState =
  | { status: "available"; premium: bigint }
  | { status: "premium"; premium: bigint; releasedAt: number }
  | { status: "grace"; owner: Address; expiresAt: number }
  | {
      status: "taken";
      owner: Address;
      expiresAt: number;
      record: string;
      resolvedAddress: Address;
    };

export type TextRecordEntry = {
  key: string;
  value: string;
};

export type OwnedName = {
  tokenId: bigint;
  fullName: string;
  /** Top-level label without `.bso`, or null when this token is a subname. */
  topLevelLabel: string | null;
  status: "active" | "grace";
  expiresAt: number | null;
};

export type ManagedNameDetails = {
  fullName: string;
  tokenId: bigint;
  owner: Address;
  expiresAt: number | null;
  isSubname: boolean;
  record: string;
  resolvedAddress: Address;
};

// Keys written via `setText` during this tab session, so newly created custom records show up on
// chain immediately without waiting for Blockscout's log indexer to catch up to the latest block.
const recentlyWrittenKeys = new Map<string, Set<string>>();

export function rememberCustomTextKey(fullName: string, key: string) {
  if (!key || key === RECORD_KEY) return;
  const normalized = fullName.endsWith(".bso") ? fullName : `${fullName}.bso`;
  let set = recentlyWrittenKeys.get(normalized);
  if (!set) {
    set = new Set();
    recentlyWrittenKeys.set(normalized, set);
  }
  set.add(key);
}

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

async function resolveReadBlock(
  minBlock?: bigint,
): Promise<{ blockNumber: bigint; tries: number }> {
  let head = await publicClient.getBlockNumber();
  let tries = 0;
  for (; minBlock !== undefined && head < minBlock && tries < CATCH_UP_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, CATCH_UP_MS));
    head = await publicClient.getBlockNumber({ cacheTime: 0 });
  }
  return { blockNumber: minBlock !== undefined && minBlock > head ? minBlock : head, tries };
}

/** `lookupName`, with the block it read at, so a later read of the name can stay at or above it. */
export async function lookupNameAt(
  label: string,
  minBlock?: bigint,
): Promise<{ state: NameState; block: bigint }> {
  const registry = requireRegistry();
  const tokenId = tokenIdFor(label);
  // One block for every read below: left at "latest", each call could be answered at a different
  // head, and the block reported back could be older than the state that was read.
  const resolved = await resolveReadBlock(minBlock);
  const { blockNumber } = resolved;
  let { tries } = resolved;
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

  const [value, resolvedAddress] = await Promise.all([
    publicClient.readContract({
      ...read,
      functionName: "text",
      args: [tokenId, RECORD_KEY],
    }),
    publicClient.readContract({
      ...read,
      functionName: "resolve",
      args: [tokenId],
    }),
  ]);
  return {
    state: { status: "taken", owner, expiresAt, record: value, resolvedAddress },
    block: block.number,
  };
}

/**
 * Reads an active `.bso` name (top-level or subname) for the record editor. Returns null when the
 * name does not exist or is inactive (expired, grace, or reclaimed subname).
 */
export async function lookupFullName(
  fullName: string,
  minBlock?: bigint,
): Promise<ManagedNameDetails | null> {
  const registry = requireRegistry();
  const normalized = fullName.endsWith(".bso") ? fullName : `${fullName}.bso`;
  const tokenId = tokenIdForFullName(normalized);
  const { blockNumber } = await resolveReadBlock(minBlock);
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber } as const;
  const [[storedLabel, parent, expiresAtRaw], block] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "records", args: [tokenId] }),
    publicClient.getBlock({ blockNumber }),
  ]);
  if (!storedLabel) return null;

  const isSubname = parent !== 0n;
  const expiresAt = isSubname ? null : Number(expiresAtRaw);
  if (expiresAt !== null && Number(block.timestamp) > expiresAt) return null;

  const [owner, record, resolvedAddress] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "ownerOf", args: [tokenId] }),
    publicClient.readContract({ ...read, functionName: "text", args: [tokenId, RECORD_KEY] }),
    publicClient.readContract({ ...read, functionName: "resolve", args: [tokenId] }),
  ]);
  if (resolvedAddress === zeroAddress) return null;

  return {
    fullName: normalized,
    tokenId,
    owner,
    expiresAt,
    isSubname,
    record,
    resolvedAddress,
  };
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

type BlockscoutLog = {
  data: Hex;
  topics: (Hex | null)[];
};

type BlockscoutLogsResponse = {
  status?: string;
  message?: string;
  result?: BlockscoutLog[] | string;
};

type BlockscoutNftAttribute = {
  trait_type?: string;
  value?: string | number;
};

type BlockscoutNftInstance = {
  id: string;
  metadata?: {
    name?: string;
    attributes?: BlockscoutNftAttribute[];
  } | null;
};

type BlockscoutNftPage = {
  items?: BlockscoutNftInstance[];
  next_page_params?: Record<string, unknown> | null;
};

const MAX_BLOCKSCOUT_PAGES = 20;

/**
 * Extracts `unique_token` as an exact decimal string from raw JSON text. Blockscout encodes 256-bit
 * ERC-721 token IDs in `next_page_params.unique_token` as unquoted JSON integers, which
 * `JSON.parse()` rounds to IEEE-754 floats and breaks page 2+ pagination.
 */
export function extractBlockscoutNextUniqueToken(rawJson: string): string | null {
  const block = /"next_page_params"\s*:\s*(\{[^}]+\})/.exec(rawJson)?.[1];
  if (!block) return null;
  return /"unique_token"\s*:\s*"?(\d+)"?/.exec(block)?.[1] ?? null;
}

async function discoverTextKeysViaBlockscout(
  registry: { address: Address; fromBlock: bigint },
  node: Hex,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const params = new URLSearchParams({
    module: "logs",
    action: "getLogs",
    address: registry.address,
    fromBlock: registry.fromBlock.toString(),
    toBlock: "latest",
    topic0: TEXT_CHANGED_TOPIC0,
    topic1: node,
    topic0_1_opr: "and",
  });
  const response = await fetch(`${BLOCKSCOUT_ORIGIN}/api?${params.toString()}`, { signal });
  if (!response.ok) throw new Error(`Blockscout logs returned ${response.status}.`);
  const payload = (await response.json()) as BlockscoutLogsResponse;
  if (!Array.isArray(payload.result)) {
    throw new Error(typeof payload.result === "string" ? payload.result : "Invalid logs response.");
  }

  const keys = new Set<string>();
  for (const entry of payload.result) {
    const topics = entry.topics.filter((topic): topic is Hex => typeof topic === "string");
    if (topics.length === 0) continue;
    try {
      const decoded = decodeEventLog({
        abi: REGISTRY_ABI,
        eventName: "TextChanged",
        data: entry.data,
        topics: topics as [Hex, ...Hex[]],
      });
      const key = decoded.args.key;
      if (key && key !== RECORD_KEY) keys.add(key);
    } catch {
      // Ignore malformed log entries rather than failing the whole read.
    }
  }
  return keys;
}

/**
 * Custom text records (every non-`bitsocial` text key currently set to a non-empty value on chain).
 * On Ethereum mainnet, candidate keys come from Blockscout's public logs API (free public RPCs
 * block archive/wide-range `eth_getLogs`) merged with any keys written in this session; on local
 * dev chains, `eth_getLogs` reads directly from the node. Every candidate key's live value is then
 * verified on chain via `text(tokenId, key)` so cleared or previous-epoch records never show up.
 */
export async function readCustomTextRecords(
  fullName: string,
  options?: { minBlock?: bigint; signal?: AbortSignal },
): Promise<TextRecordEntry[]> {
  const registry = requireRegistry();
  const normalized = fullName.endsWith(".bso") ? fullName : `${fullName}.bso`;
  const node = nodeForFullName(normalized);
  const tokenId = BigInt(node);
  const { blockNumber } = await resolveReadBlock(options?.minBlock);

  let keys: Set<string>;
  if (NAMES_CHAIN.id === mainnet.id) {
    keys = await discoverTextKeysViaBlockscout(registry, node, options?.signal);
  } else {
    const logs = await publicClient.getContractEvents({
      address: registry.address,
      abi: REGISTRY_ABI,
      eventName: "TextChanged",
      args: { node },
      fromBlock: registry.fromBlock,
      toBlock: blockNumber,
    });
    keys = new Set<string>();
    for (const log of logs) {
      const key = log.args.key;
      if (key && key !== RECORD_KEY) keys.add(key);
    }
  }

  const recent = recentlyWrittenKeys.get(normalized);
  if (recent) {
    for (const key of recent) keys.add(key);
  }

  if (keys.size === 0) return [];
  options?.signal?.throwIfAborted();

  const sortedKeys = [...keys].sort((a, b) => a.localeCompare(b));
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber } as const;
  const values = await Promise.all(
    sortedKeys.map((key) =>
      publicClient.readContract({ ...read, functionName: "text", args: [tokenId, key] }),
    ),
  );

  const entries: TextRecordEntry[] = [];
  for (let i = 0; i < sortedKeys.length; i++) {
    const value = values[i];
    if (value) entries.push({ key: sortedKeys[i], value });
  }
  return entries;
}

async function inspectOwnedTokenOnChain(
  registry: { address: Address },
  owner: Address,
  tokenId: bigint,
  blockNumber: bigint,
  now: number,
): Promise<{ owned: boolean; item: OwnedName | null }> {
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber } as const;
  try {
    const [currentOwner, record, fullName] = await Promise.all([
      publicClient.readContract({ ...read, functionName: "ownerOf", args: [tokenId] }),
      publicClient.readContract({ ...read, functionName: "records", args: [tokenId] }),
      publicClient.readContract({ ...read, functionName: "getFullName", args: [tokenId] }),
    ]);
    if (!isAddressEqual(currentOwner, owner)) return { owned: false, item: null };
    const [storedLabel, parent, expiresAtRaw] = record;
    if (!storedLabel || !fullName) return { owned: true, item: null };

    if (parent === 0n) {
      const expiresAt = Number(expiresAtRaw);
      if (now > expiresAt + GRACE_PERIOD) return { owned: true, item: null };
      return {
        owned: true,
        item: {
          tokenId,
          fullName,
          topLevelLabel: storedLabel,
          status: now > expiresAt ? "grace" : "active",
          expiresAt,
        },
      };
    }

    const resolved = await publicClient.readContract({
      ...read,
      functionName: "resolve",
      args: [tokenId],
    });
    if (resolved === zeroAddress) return { owned: true, item: null };
    return {
      owned: true,
      item: {
        tokenId,
        fullName,
        topLevelLabel: null,
        status: "active",
        expiresAt: null,
      },
    };
  } catch {
    return { owned: false, item: null };
  }
}

function sortOwnedNames(items: OwnedName[]): OwnedName[] {
  return items.sort((a, b) => {
    if (a.topLevelLabel !== null && b.topLevelLabel === null) return -1;
    if (a.topLevelLabel === null && b.topLevelLabel !== null) return 1;
    return a.fullName.localeCompare(b.fullName);
  });
}

async function readOwnedNamesViaBlockscout(
  registry: { address: Address },
  owner: Address,
  signal?: AbortSignal,
): Promise<OwnedName[]> {
  const instances: BlockscoutNftInstance[] = [];
  let nextUniqueToken: string | null = null;

  for (let page = 0; page < MAX_BLOCKSCOUT_PAGES; page++) {
    signal?.throwIfAborted();
    const params = new URLSearchParams({ holder_address_hash: owner });
    if (nextUniqueToken) params.set("unique_token", nextUniqueToken);
    const url = `${BLOCKSCOUT_ORIGIN}/api/v2/tokens/${registry.address}/instances?${params.toString()}`;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Blockscout NFT instances returned ${response.status}.`);
    const raw = await response.text();
    const data = JSON.parse(raw) as BlockscoutNftPage;
    if (Array.isArray(data.items)) instances.push(...data.items);
    if (!data.next_page_params) break;
    nextUniqueToken = extractBlockscoutNextUniqueToken(raw);
    if (!nextUniqueToken) break;
  }

  if (instances.length === 0) return [];

  const now = Math.floor(Date.now() / 1000);
  const found: OwnedName[] = [];
  const unresolvedIds: bigint[] = [];
  const seen = new Set<string>();

  for (const instance of instances) {
    if (!instance.id || seen.has(instance.id)) continue;
    seen.add(instance.id);
    const tokenId = BigInt(instance.id);
    const metaName = instance.metadata?.name;

    // Freshly minted tokens (metadata not indexed yet) or "[Expired]"/"[Invalid]" tokens are
    // checked live on chain so grace-period names keep their real label.
    if (!metaName || metaName.startsWith("[") || !metaName.endsWith(".bso")) {
      unresolvedIds.push(tokenId);
      continue;
    }

    const attrs = instance.metadata?.attributes ?? [];
    const isSubdomain =
      attrs.some((a) => a.trait_type === "Type" && a.value === "Subdomain") ||
      metaName.slice(0, -4).includes(".");

    if (isSubdomain) {
      found.push({
        tokenId,
        fullName: metaName,
        topLevelLabel: null,
        status: "active",
        expiresAt: null,
      });
      continue;
    }

    const expiresAttr = attrs.find((a) => a.trait_type === "Expires");
    const expiresAt = expiresAttr !== undefined ? Number(expiresAttr.value) : NaN;
    if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
      unresolvedIds.push(tokenId);
      continue;
    }
    if (now > expiresAt + GRACE_PERIOD) continue;

    found.push({
      tokenId,
      fullName: metaName,
      topLevelLabel: metaName.slice(0, -4),
      status: now > expiresAt ? "grace" : "active",
      expiresAt,
    });
  }

  if (unresolvedIds.length > 0) {
    signal?.throwIfAborted();
    const head = await publicClient.getBlockNumber();
    const block = await publicClient.getBlock({ blockNumber: head });
    const checked = await Promise.all(
      unresolvedIds.map((tokenId) =>
        inspectOwnedTokenOnChain(registry, owner, tokenId, head, Number(block.timestamp)),
      ),
    );
    for (const entry of checked) {
      if (entry.owned && entry.item) found.push(entry.item);
    }
  }

  return sortOwnedNames(found);
}

/**
 * Names held by `owner`. On Ethereum mainnet, queries Blockscout's public NFT instances API (public
 * RPCs restrict archive/wide-range `eth_getLogs`) with exact 256-bit token pagination and falls
 * back to live on-chain reads for any unindexed or expired/grace metadata. On local dev chains,
 * reads `Transfer` events directly from the node.
 */
export async function readOwnedNames(owner: Address, signal?: AbortSignal): Promise<OwnedName[]> {
  const registry = requireRegistry();

  if (NAMES_CHAIN.id === mainnet.id) {
    return readOwnedNamesViaBlockscout(registry, owner, signal);
  }

  const head = await publicClient.getBlockNumber();
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber: head } as const;
  const [balance, block] = await Promise.all([
    publicClient.readContract({ ...read, functionName: "balanceOf", args: [owner] }),
    publicClient.getBlock({ blockNumber: head }),
  ]);
  if (balance === 0n) return [];

  const logs = await publicClient.getContractEvents({
    address: registry.address,
    abi: REGISTRY_ABI,
    eventName: "Transfer",
    args: { to: owner },
    fromBlock: registry.fromBlock,
    toBlock: head,
  });

  const ids: bigint[] = [];
  const seen = new Set<bigint>();
  for (let i = logs.length - 1; i >= 0; i--) {
    const id = logs[i].args.id;
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  const now = Number(block.timestamp);
  const checked = await Promise.all(
    ids.map((tokenId) => inspectOwnedTokenOnChain(registry, owner, tokenId, head, now)),
  );
  const found: OwnedName[] = [];
  for (const entry of checked) {
    if (entry.owned && entry.item) found.push(entry.item);
  }
  return sortOwnedNames(found);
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

export function etherscanUrl(kind: "address" | "tx", value: string): string | null {
  if (NAMES_CHAIN.id !== mainnet.id) return null;
  return `https://etherscan.io/${kind}/${value}`;
}
