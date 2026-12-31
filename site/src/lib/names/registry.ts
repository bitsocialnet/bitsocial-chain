import {
  type Address,
  BaseError,
  type Chain,
  ContractFunctionRevertedError,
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

const transport = devRpcUrl
  ? http(devRpcUrl)
  : fallback([
      http("https://ethereum-rpc.publicnode.com"),
      http("https://eth.drpc.org"),
      http("https://eth.llamarpc.com"),
    ]);

export const publicClient = createPublicClient({ chain: NAMES_CHAIN, transport });

// Listing a wallet's names reads four values per name. Where the chain has Multicall3 (mainnet),
// those reads go out in a few batched calls instead of one request each; a local test chain may
// not have it deployed.
const ownedNamesClient = NAMES_CHAIN.contracts?.multicall3
  ? createPublicClient({
      chain: NAMES_CHAIN,
      transport,
      batch: { multicall: { batchSize: 16_384 } },
    })
  : publicClient;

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
  "function registerSubdomain(string label, uint256 parentId) returns (uint256)",
  "error NotParentOwner()",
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

/**
 * Runs `read` at one block no older than `minBlock`. After a transaction, the node that serves the
 * read can lag the one that reported the head, so a failed read gets what is left of the same wait
 * before it is reported, as in `lookupNameAt`.
 */
async function readAtCaughtUpBlock<T>(
  minBlock: bigint | undefined,
  read: (blockNumber: bigint) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const resolved = await resolveReadBlock(minBlock);
  let { tries } = resolved;
  for (;;) {
    try {
      return await read(resolved.blockNumber);
    } catch (error) {
      if (minBlock === undefined || tries >= CATCH_UP_TRIES || signal?.aborted) throw error;
      tries++;
      await new Promise((resolve) => setTimeout(resolve, CATCH_UP_MS));
    }
  }
}

/**
 * A re-registered parent starts a new epoch. The previous child's raw label
 * survives in records(), but getFullName() returns "" for that stale lineage.
 */
export async function hasCurrentSubdomain(tokenId: bigint, at?: bigint | "pending") {
  const read = {
    address: requireRegistry().address,
    abi: REGISTRY_ABI,
    functionName: "getFullName",
    args: [tokenId],
  } as const;
  const name =
    typeof at === "bigint"
      ? await readAtCaughtUpBlock(at, (blockNumber) =>
          publicClient.readContract({ ...read, blockNumber }),
        )
      : await publicClient.readContract({ ...read, blockTag: at ?? "latest" });
  return name !== "";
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
  return readAtCaughtUpBlock(minBlock, async (blockNumber) => {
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
  });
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
  topics?: (Hex | null)[] | null;
};

type BlockscoutLogsResponse = {
  status?: string;
  message?: string;
  result?: BlockscoutLog[] | string;
};

type BlockscoutNftPage = {
  items?: { id?: string }[];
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
    const topics = (entry.topics ?? []).filter((topic): topic is Hex => typeof topic === "string");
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
  // Blockscout is not pinned to a block, so only the node's reads below retry while it catches up.
  const indexedKeys =
    NAMES_CHAIN.id === mainnet.id
      ? await discoverTextKeysViaBlockscout(registry, node, options?.signal)
      : null;

  return readAtCaughtUpBlock(
    options?.minBlock,
    async (blockNumber) => {
      let keys: Set<string>;
      if (indexedKeys) {
        keys = new Set(indexedKeys);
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
    },
    options?.signal,
  );
}

/**
 * The listing for a token `owner` holds, from its on-chain reads, or null when it is not a name
 * `owner` can manage or renew: held by someone else, gone, a top-level name past its grace period,
 * or a subname that no longer resolves because its parent expired or was registered again.
 */
export function ownedNameFrom(token: {
  tokenId: bigint;
  owner: Address;
  holder: Address;
  label: string;
  parent: bigint;
  expiresAt: number;
  fullName: string;
  resolved: Address;
  now: number;
}): OwnedName | null {
  const { tokenId, label, fullName, expiresAt, now } = token;
  if (!isAddressEqual(token.holder, token.owner) || !label || !fullName) return null;
  if (token.parent !== 0n) {
    if (token.resolved === zeroAddress) return null;
    return { tokenId, fullName, topLevelLabel: null, status: "active", expiresAt: null };
  }
  if (now > expiresAt + GRACE_PERIOD) return null;
  return {
    tokenId,
    fullName,
    topLevelLabel: label,
    status: now > expiresAt ? "grace" : "active",
    expiresAt,
  };
}

async function inspectOwnedToken(
  registry: { address: Address },
  owner: Address,
  tokenId: bigint,
  blockNumber: bigint,
  now: number,
): Promise<OwnedName | null> {
  const read = { address: registry.address, abi: REGISTRY_ABI, blockNumber } as const;
  try {
    const [holder, [label, parent, expiresAt], fullName, resolved] = await Promise.all([
      ownedNamesClient.readContract({ ...read, functionName: "ownerOf", args: [tokenId] }),
      ownedNamesClient.readContract({ ...read, functionName: "records", args: [tokenId] }),
      ownedNamesClient.readContract({ ...read, functionName: "getFullName", args: [tokenId] }),
      ownedNamesClient.readContract({ ...read, functionName: "resolve", args: [tokenId] }),
    ]);
    return ownedNameFrom({
      tokenId,
      owner,
      holder,
      label,
      parent,
      expiresAt: Number(expiresAt),
      fullName,
      resolved,
      now,
    });
  } catch (error) {
    // `ownerOf` reverts for a burned or never-minted token. Any other failure is a read that did
    // not happen, which must not pass for "not held": it fails the list so the visitor can retry.
    if (
      error instanceof BaseError &&
      error.walk((e) => e instanceof ContractFunctionRevertedError)
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Checks each candidate token on chain at one block, no older than `minBlock`, and lists the ones
 * `owner` holds. Like `lookupNameAt`, it waits for a lagging node instead of reading the state from
 * before the transaction that changed the list.
 */
async function inspectOwnedTokens(
  registry: { address: Address },
  owner: Address,
  tokenIds: bigint[],
  minBlock?: bigint,
): Promise<OwnedName[]> {
  if (tokenIds.length === 0) return [];
  const checked = await readAtCaughtUpBlock(minBlock, async (blockNumber) => {
    const block = await publicClient.getBlock({ blockNumber });
    return Promise.all(
      tokenIds.map((tokenId) =>
        inspectOwnedToken(registry, owner, tokenId, block.number, Number(block.timestamp)),
      ),
    );
  });
  return checked
    .filter((item): item is OwnedName => item !== null)
    .sort((a, b) => {
      if (a.topLevelLabel !== null && b.topLevelLabel === null) return -1;
      if (a.topLevelLabel === null && b.topLevelLabel !== null) return 1;
      return a.fullName.localeCompare(b.fullName);
    });
}

async function ownedTokenIdsViaBlockscout(
  registry: { address: Address },
  owner: Address,
  signal?: AbortSignal,
): Promise<bigint[]> {
  const ids: bigint[] = [];
  const seen = new Set<string>();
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
    for (const item of data.items ?? []) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      ids.push(BigInt(item.id));
    }
    if (!data.next_page_params) break;
    nextUniqueToken = extractBlockscoutNextUniqueToken(raw);
    if (!nextUniqueToken) break;
  }
  return ids;
}

/**
 * Names held by `owner`. On Ethereum mainnet, Blockscout's public NFT instances API (public RPCs
 * restrict archive/wide-range `eth_getLogs`) lists the candidate tokens, with exact 256-bit token
 * pagination; on local dev chains, the node's `Transfer` events do. `alsoCheck` adds tokens this
 * tab just registered, which Blockscout may not have indexed yet, and `minBlock` is the block their
 * transaction was mined in. Every candidate is then checked on chain, since Blockscout's metadata
 * goes stale after a renewal or a parent's expiry.
 */
export async function readOwnedNames(
  owner: Address,
  options: { signal?: AbortSignal; alsoCheck?: readonly bigint[]; minBlock?: bigint } = {},
): Promise<OwnedName[]> {
  const { signal, alsoCheck = [], minBlock } = options;
  const registry = requireRegistry();
  const withRecent = (ids: bigint[]) => [...new Set([...ids, ...alsoCheck])];

  if (NAMES_CHAIN.id === mainnet.id) {
    const ids = await ownedTokenIdsViaBlockscout(registry, owner, signal);
    signal?.throwIfAborted();
    return inspectOwnedTokens(registry, owner, withRecent(ids), minBlock);
  }

  // The balance and the logs come from one block no older than `minBlock`, and an empty balance
  // only skips the log scan: the recent tokens are still checked below.
  const { blockNumber } = await resolveReadBlock(minBlock);
  const balance = await publicClient.readContract({
    address: registry.address,
    abi: REGISTRY_ABI,
    functionName: "balanceOf",
    args: [owner],
    blockNumber,
  });
  const logs =
    balance === 0n
      ? []
      : await publicClient.getContractEvents({
          address: registry.address,
          abi: REGISTRY_ABI,
          eventName: "Transfer",
          args: { to: owner },
          fromBlock: registry.fromBlock,
          toBlock: blockNumber,
        });
  const ids = logs.flatMap((log) => (log.args.id === undefined ? [] : [log.args.id]));
  signal?.throwIfAborted();
  return inspectOwnedTokens(registry, owner, withRecent(ids), minBlock);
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
