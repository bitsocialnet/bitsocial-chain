# Bitsocial Chain

Proof of concept for **Bitsocial Chain**, the proposed Ethereum L2 economic layer for [Bitsocial](https://bitsocial.net) apps ([Phase 3 of the master plan](https://bitsocial.net/#master-plan-phase-3)).

> **[Non-negotiable production requirements](PRINCIPLES.md)**
>
> Bitsocial Chain must be fully decentralized, maximally censorship-resistant and post-quantum secure. If every contributor and every official service disappeared, independent users must still be able to recover the chain, verify it, produce blocks, transact and withdraw.

Bitsocial Chain is meant to host `.bso` names, tipping and payments, community tokens, and AgoraSwap. This POC implements exactly one primitive: **decentralized `.bso` names** whose registry state is derived deterministically from Ethereum L1 history, in the spirit of [Ethscriptions](https://github.com/ethscriptions-protocol) and [Facet](https://github.com/0xFacet).

> **This is not production Stage 2; this is a Stage-2-shaped proof of concept for .bso naming.**

## What this POC proves

- A `.bso` name (e.g. `alice.bso`) can be registered, updated, transferred, and revoked using **plain Ethereum L1 transactions** — no sequencer, no admin keys, no contract.
- Registry state is a **pure function of L1 history**: anyone can run the derivation node and reconstruct byte-identical state (the demo and tests verify matching state hashes across independent derivation runs).
- A name resolves to a **Bitsocial public key or community address**. Today [`@bitsocial/bso-resolver`](https://github.com/bitsocialnet/bso-resolver) reads that key from the `bitsocial` text record in the [BSIP-13 registry](https://bsips.bitsocial.net/bsip-13) on Ethereum. The prototype exposes the same resolver API for names derived from L1 history.
- Social content stays peer-to-peer: nothing social goes on-chain. Names are a locator/ownership primitive, not a data layer.
- The long-term posture is **transparent by default, privacy-compatible by design**: this POC does not shield activity, but future tipping/payment schemas should avoid forced linkage between social identity and wallet history, and should leave room for external privacy systems such as shielded pools, stealth addresses, relayers, and zero-knowledge proofs. See [DESIGN.md](DESIGN.md#privacy-compatibility-is-a-design-requirement).

## What it does not prove

- No production proof system, fault proofs, or challenge rules — derived state is verified by re-derivation, not by proofs.
- No mainnet deployment, no audited code, no economics or pricing, no governance.
- No post-quantum protection. The POC relies on Ethereum transaction authentication. See the [post-quantum assessment](RESEARCH_POST_QUANTUM.md) for the separate risks to name owners and peer identities.
- No built-in privacy system: `.bso` ownership and intent transactions are public in this POC. Privacy is a compatibility requirement for future economic features, not an implemented feature here.
- See [POC_LIMITATIONS.md](POC_LIMITATIONS.md) for the full honest list.

## Production architecture (open)

This POC proves the `.bso` naming primitive and an L1-derived pattern that suits it. It does not settle the architecture for the rest of the chain. Community tokens, payments at scale, and AgoraSwap need batching, cheap data availability, full EVM execution, and a sequencing decision that L1-calldata derivation does not provide (see [ECONOMICS_DISCUSSION.md](ECONOMICS_DISCUSSION.md)).

The [production requirements](PRINCIPLES.md) apply to every candidate. Stage 2 is the minimum. The chain must use BSO for gas and introduce no trusted party beyond Ethereum L1. Even a time-delayed admin upgrade or a security council with limited powers would violate these rules. **No candidate has demonstrated compliance yet.**

The following design choices remain open.

- **Native rollups (leading candidate).** Ethereum would verify L2 blocks with its own EVM proof program. BSO could serve as gas, with the L2 base fee burned. The [timeline](RESEARCH_NATIVE_ROLLUPS.md#timeline) puts one prerequisite, zkzkframes, at **2028–2029 at the earliest**. No fork is scheduled for native rollups and the [devnet](https://nativerollups.fyi/) still uses mock proofs.
- **Ethereum Economic Zone (second candidate):** a rollup framework that needs no hard fork and lets L2 contracts call L1 contracts in the same transaction, so an L2 order can fill against L1 liquidity. Its contracts are upgradeable and unaudited, proofs are ECDSA attestations rather than ZK, and the first production network (Gnosis Chain, 2027) launches with a centralized sequencer. See [RESEARCH_EEZ.md](RESEARCH_EEZ.md).
- **Spire Pylon (third candidate).** Pylon supports synchronous reads from a parent L2. Its coordinator and the lack of a demonstrated atomic fill against Ethereum liquidity keep it behind EEZ. [Spire's research](RESEARCH_SPIRE.md) suggests testing auctions for block proposal rights and expiry rules for market-maker quotes independently of Pylon.
- **Sequencing.** Plain based sequencing, auctioned proposal rights and a sequencer with preconfirmations and forced inclusion have different implications for censorship and AgoraSwap execution. See [economics questions 4 and 7](ECONOMICS_DISCUSSION.md#open-questions).
- **EVM upgrades:** a native rollup either follows L1's EVM through the EIP-8357 verification key registry or pins one version, and an ownerless rollup contract fixes that choice at deployment. Following is the recommended direction; it needs provers ready at every L1 fork.
- **Names.** [BSIP-13](https://bsips.bitsocial.net/bsip-13) specifies an interim `.bso` registry on Ethereum mainnet, an ownerless, non-upgradeable fork of the [.gwei name service](https://github.com/lucadonnoh/gwei-names) with expiring, renewable names seeded from ENS. A fixed multisig receives fees and can trigger the [one-time sunset](https://bsips.bitsocial.net/bsip-13#sunset-and-migration) for migration. Those privileges end with the interim registry. The successor would replace this POC's rules and burn name fees or buy back and burn BSO by contract. The mechanism remains open ([economics question 21](ECONOMICS_DISCUSSION.md#open-questions)).
- **Privacy:** transparent by default, with a private-payments lane; Aztec is the leading candidate (see [RESEARCH_AZTEC_VS_FACET.md](RESEARCH_AZTEC_VS_FACET.md)).
- **Cryptographic migration.** How can users retire old keys and verifiers without an administrator or a loss of access to names and funds? See [RESEARCH_POST_QUANTUM.md](RESEARCH_POST_QUANTUM.md).

## How it works

```
        register / update / transfer / revoke intents
        (calldata: data:application/vnd.bso.intent+json,{...}
         sent to the inbox address 0x…b50b50)
                            │
                            ▼
 ┌──────────────────────────────────────────────────────┐
 │                    Ethereum L1                       │
 │   (the only source of truth; POC runs a local chain) │
 └──────────────────────────────────────────────────────┘
                            │  blocks + transactions, in order
                            ▼
 ┌──────────────────────────────────────────────────────┐
 │   derivation node  (node/)        — anyone can run   │
 │   deterministic state transition over L1 history     │
 │   → .bso registry + state hash, persisted locally    │
 └──────────────────────────────────────────────────────┘
                            │  read API (HTTP/JSON)
                            ▼
 ┌──────────────────────────────────────────────────────┐
 │   resolver SDK  (resolver/)                          │
 │   alice.bso → { owner, publicKey, metadataUri, … }   │
 └──────────────────────────────────────────────────────┘
                            │
                            ▼
        Bitsocial clients (Seedit, 5chan, flagship app, …)
        use the public key to find communities/identities
        over the existing P2P protocol — content stays off-chain
```

There is deliberately **no L1 contract** in the intent path: an intent is any transaction to the designated inbox address whose calldata carries the documented data URI. Validity is decided entirely by the open derivation rules in [SPEC.md](SPEC.md), so there is nothing on L1 to upgrade, censor, or seize. (An immutable Solidity inbox emitting events was the considered alternative; see [DESIGN.md](DESIGN.md).)

## Repository layout

| Directory   | Package                           | What it is |
| ----------- | --------------------------------- | ---------- |
| `protocol/` | `@bitsocial/bso-chain-protocol` | Deterministic core: intent calldata codec, name normalization, state transition rules, canonical state hash |
| `node/`     | `@bitsocial/bso-chain-node`     | Derivation node: follows L1 over JSON-RPC, applies the protocol, persists state, serves the read API, handles reorgs |
| `resolver/` | `@bitsocial/bso-chain-resolver` | Minimal resolver SDK, shape-compatible with `@bitsocial/bso-resolver` |
| `demo/`     | `@bitsocial/bso-chain-demo`     | Runnable end-to-end demo on a local L1 dev chain |

[`site/`](site) holds the landing site served at [chain.bitsocial.net](https://chain.bitsocial.net). It is a standalone Yarn project outside the npm workspaces above, so the root `npm` commands never touch it; see [site/README.md](site/README.md).

Docs: [PRINCIPLES.md](PRINCIPLES.md) (production requirements) · [SPEC.md](SPEC.md) (POC protocol rules) · [DESIGN.md](DESIGN.md) (rationale and roadmap fit) · [POC_LIMITATIONS.md](POC_LIMITATIONS.md) (shortcuts taken).

Research: [RESEARCH_NATIVE_ROLLUPS.md](RESEARCH_NATIVE_ROLLUPS.md) (production architecture candidate and a `.gwei` fork for names) · [RESEARCH_EEZ.md](RESEARCH_EEZ.md) (Ethereum Economic Zone, synchronous composability with L1) · [RESEARCH_SPIRE.md](RESEARCH_SPIRE.md) (Pylon, sequencing auctions and BaiBai) · [RESEARCH_POST_QUANTUM.md](RESEARCH_POST_QUANTUM.md) (accounts, names, settlement and migration) · [RESEARCH_AZTEC_VS_FACET.md](RESEARCH_AZTEC_VS_FACET.md) (privacy lane) · [RESEARCH_INTERFOLD_CRISP.md](RESEARCH_INTERFOLD_CRISP.md) (sealed-bid auctions, secret ballots) · [RESEARCH_CREATOR_TOKENS.md](RESEARCH_CREATOR_TOKENS.md) (creator coins burned on admission to a creator collective) · [ECONOMICS_DISCUSSION.md](ECONOMICS_DISCUSSION.md) (burn vs. liquidity, AgoraSwap, community tokens).

## Setup

Requires Node.js >= 22 (see `.nvmrc`).

```bash
git clone https://github.com/bitsocialnet/bitsocial-chain.git
cd bitsocial-chain
npm install
npm run build
```

## Run the tests

```bash
npm test
```

Covers name normalization, the intent codec, every state transition rule (valid/duplicate registration, unauthorized/authorized updates, transfer, revoke, invalid intents), resolver behavior, and — against a real local L1 — end-to-end derivation, deterministic replay (two clean derivations produce the same state hash), persistence/resume, and reorg detection.

## Run the demo

```bash
npm run demo
```

The demo starts a local Ethereum L1 (Hardhat node), runs a derivation node against it, then walks the full lifecycle with plain L1 transactions: register `alice.bso` → resolve it → rejected hijack attempts (duplicate registration, non-owner update) → update → transfer → revoke. It finishes by re-deriving the registry from genesis with a second, fresh node and asserting both nodes computed the same state hash.

## Run a node yourself

```bash
# terminal 1: any local Ethereum dev chain
npx hardhat node

# terminal 2: the derivation node
node node/dist/cli.js --rpc-url http://127.0.0.1:8545 --port 4150

# optional: persist state in a local Turso Database file instead of JSON
node node/dist/cli.js --rpc-url http://127.0.0.1:8545 --store turso --db .bso-chain-data/state.db

# resolve a name over the read API
curl http://127.0.0.1:4150/v1/names/alice.bso
curl http://127.0.0.1:4150/v1/status
```

The default store is the original atomic JSON file. `--store turso` uses Turso Database as an embedded SQLite-compatible local database; in this POC it still persists the canonical node state as one blob, with indexed tables left for future node work.

## Resolver usage

```ts
import { BsoChainResolver } from "@bitsocial/bso-chain-resolver";

const resolver = new BsoChainResolver({ endpoint: "http://127.0.0.1:4150" });

resolver.canResolve({ name: "alice.bso" }); // true
await resolver.resolve({ name: "alice.bso" });
// {
//   name: "alice.bso",
//   owner: "0xf39f…",
//   publicKey: "12D3KooWN5rLmRJ8fWMwTtkDN7w2RgPPGRM4mtWTnfbjpi1Sh7zR",
//   metadataUri: "ipfs://…",   // optional
//   version: 1
// }
await resolver.destroy();
```

`canResolve` / `resolve({ name, abortSignal })` / `destroy()` mirror the existing BSO Resolver, so a Bitsocial client can stack this resolver alongside (or behind) the BSIP-13 registry resolver in the same `nameResolvers` list.

## How this relates to Bitsocial apps

Bitsocial communities and identities are controlled by keys and addressed by public-key hashes; apps, RPCs, discovery, and hosting are all replaceable. What `.bso` names add is a durable, human-readable, **ownable** locator for those keys that no registrar, DNS provider, or platform can seize — because the registry rules live in open derivation code over Ethereum history rather than in any operator's database. Posts, votes, moderation, and feeds never touch the chain; a client resolves `alice.bso` to a public key once, then talks to the P2P network exactly as it does today.

This repo shows the L1-derived pattern works for names. Whether the rest of Bitsocial Chain (tipping, payments, community tokens, AgoraSwap) uses the same pattern or a full rollup is open; see [Production architecture (open)](#production-architecture-open). Either way, social content never goes on-chain.

## Stage 2 disclaimer

This POC follows Stage-2-shaped design targets — no sequencer required for correctness, state derived from L1 only, anyone can run the node, no admin keys in the core rules — but **it is not production Stage 2**. There is no proof system, no challenge game, no exit mechanism, and no security review. [POC_LIMITATIONS.md](POC_LIMITATIONS.md) and the "Path to a real Stage 2" section of [DESIGN.md](DESIGN.md) spell out what is missing.

## License

This repository holds code under two licenses:

- Everything outside `site/` (the proof of concept and the research docs): [GPL-3.0-or-later](LICENSE).
- The landing site in `site/`: [AGPL-3.0-only](site/LICENSE), the license it had in bitsocialnet/bitsocial-web.
