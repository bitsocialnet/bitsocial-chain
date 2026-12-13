# Spire Labs, based sequencing and liquidity for AgoraSwap

Research snapshot, 2026-12-13. This evaluation covers Spire's public documentation, example contracts and archived rollup code. It does not include a live deployment, a security audit or performance measurements.

**Candidate ranking.** [Native rollups](RESEARCH_NATIVE_ROLLUPS.md) remain first for Ethereum verification. The [Ethereum Economic Zone](RESEARCH_EEZ.md) ranks second for its demonstrated access to L1 liquidity. Spire's Pylon ranks third. Its current deployment model depends on a parent L2 and a coordinator, which falls short of [Bitsocial Chain's trust requirement](README.md#production-architecture-open).

## TL;DR

- **Keep the architecture open.** Pylon can read a price from a parent chain while executing a trade locally. AgoraSwap needs to know whether an order can actually consume BSO liquidity on Ethereum and settle both sides in one transaction.
- **Study two mechanisms independently.** Spire's Based Stack prototype auctions block proposal rights. Its BaiBai exchange raises fees on aging quotes and rejects expired ones. Both inform [economics questions 4 and 7](ECONOMICS_DISCUSSION.md#open-questions) without requiring Pylon.
- **Keep the interim [.bso registry](https://bsips.bitsocial.net/bsip-13) on Ethereum.** The naming plan and the strategy of building portable EVM contracts can proceed independently of the chain choice.

## 1. What Spire offers

| Component | Role | Relevance to Bitsocial |
|---|---|---|
| [Pylon](https://www.spire.dev/pylon) | Appchains that coordinate execution with a parent chain | Fast local blocks and synchronous reads, with additional trust assumptions |
| [Based Stack](https://github.com/spire-labs/based-stack) | Earlier open-source framework for Ethereum L2s | Sequencer elections and their tradeoffs. GitHub records the archive date as June 8, 2026. The [README](https://github.com/spire-labs/based-stack/blob/e610cfb47c945b98c1d6d9f2eec6248a5c91cca7/README.md#L11) warns that the code is unaudited and unready for production. |
| [BaiBai](https://docs.baibai.cx/overview/architecture) | Exchange on Base with programmable market-maker quotes | A way for independent makers to compete on price and limit exposure to stale quotes |
| [DA Builder](https://docs.spire.dev/da-builder) and [Full Send](https://www.spire.dev/fullsend) | Ethereum transaction aggregation and submission | Optional infrastructure for sending transactions to L1 |

In a **based** rollup, the parent chain's proposers determine transaction ordering. In a **native** rollup, Ethereum verifies execution with its own EVM proof program. A chain can use both designs. The archived Based Stack's election design and Pylon's current operating model need separate evaluations.

## 2. What Pylon can do today

Spire's [homepage](https://www.spire.dev/) advertises composability with Ethereum L1 and L2s. The [setup guide](https://docs.spire.dev/pylon/chain-setup) lists Base mainnet, Celo mainnet and Optimism Sepolia as settlement options. A chain on those networks is an L3. Spire reports a one-second default block period and testing down to 500 ms. That measures local block production. Ethereum finality takes longer. Pylon [advertises custom gas tokens](https://docs.spire.dev/pylon/based-appchains), but the reviewed examples do not establish an ownerless BSO bridge and fee burn.

### Reading a price and filling an order

Pylon's [coordinator](https://docs.spire.dev/pylon/architecture) detects a call to a settlement contract, obtains the result and inserts it into a local port contract in a transaction ahead of the user's call. The application can use the answer immediately. The [capability list](https://docs.spire.dev/pylon/synchronous-composability) puts reads in the current release and writes to the parent chain under future work.

Two examples show where the state changes happen.

- **Identity.** The [Human NFT demo](https://github.com/spire-labs/self-pylon-demo/blob/9287a71bacf4c6eab14014abe2163d15c7070970/README.md#L11-L28) reads a Self attestation from Celo and mints an NFT on the appchain.
- **Trading.** Spire's [oracle adapter](https://github.com/spire-labs/base-eas-contracts/blob/05c9d3182d4ab1852d51040ef5a088d529e155ee/src/AppchainOracleConnector.sol#L76-L93) reads a rate from Base. [SettlementDex.swap](https://github.com/spire-labs/base-eas-contracts/blob/05c9d3182d4ab1852d51040ef5a088d529e155ee/src/SettlementDex.sol#L52-L81) checks the trader's attestation and transfers both tokens on the appchain. The contract needs local inventory to pay the trader.

For AgoraSwap, reading a BSO price still leaves the maker responsible for inventory and hedging. An L1 fill would let a solver use the proposed deep BSO/stable market on Ethereum directly. [EEZ's CoW Swap demo](https://eez.io/blog/monthly-update---october-devcon-mumbai) filled an order from Rollup X against Ethereum mainnet liquidity and returned the proceeds in the same transaction. Rollup X was a testnet, and [EEZ still lists real-time ZK proving as planned](https://eez.io/).

### What happens if Spire disappears?

The [Pylon FAQ](https://docs.spire.dev/pylon/faqs) says anyone can run a standard node and describes fraud proofs for the chain. It also says one node runs all appchain sequencers in a group sharing a coordinator and parent chain. If the coordinator fails, local functionality can continue, but new cross-chain calls stop. Spire describes trusted hardware proofs for the injected results as work in progress.

For Bitsocial, permission to run a node only answers part of the question. We would also need to verify cross-chain results from Ethereum data and to include transactions and exit without relying on Spire or a parent L2 operator. The reviewed material does not establish those properties.

## 3. Auctioning block proposal rights

Under plain based sequencing, Ethereum builders can capture value from transaction ordering, a source of maximal extractable value (MEV). Spire's [election design](https://docs.spire.dev/based-stack/based-sequencing) sells tickets in a Dutch auction. Eligible Ethereum proposers get priority, and the elected party has exclusive block proposal rights. Configurable fallback rules can eventually open proposals to anyone. The [revenue hypothesis](https://docs.spire.dev/based-stack/sequencing-revenue-mev-retention) is that competition among bidders returns some expected ordering value to the application.

**What carries over.** A Bitsocial variant could charge BSO for tickets and burn the proceeds by contract. That would be a separate flow from base fees and swap fees. Spire's [auction contract](https://github.com/spire-labs/based-stack/blob/e610cfb47c945b98c1d6d9f2eec6248a5c91cca7/packages/contracts-bedrock/src/L1/BlockDutchAuction.sol#L94-L138) accepts native currency and lets an owner change the start price, discount rate and duration. An ownerless BSO implementation would need different payment and parameter rules.

**What could go wrong.** A thin auction could repeatedly sell exclusivity to one bidder. A fallback for an empty ticket pool says little about an elected winner who keeps producing blocks while excluding one user. Any proposal needs a bounded route for that user through L1. Fast promises of inclusion also need separate enforcement. Spire's [preconfirmation notes](https://docs.spire.dev/based-stack/preconfirmations) leave collateral, delegation and slashing to other protocols.

## 4. How BaiBai handles stale quotes

BaiBai's [v2.2 taker guide](https://docs.baibai.cx/takers/overview) and [Base deployments](https://docs.baibai.cx/takers/deployments) describe immutable per-maker vaults. Anyone can create a vault and traders can use it directly. The upgradeable router compares up to four governance-approved vaults per pair. For AgoraSwap, relying on that router would give its governors control over which makers reach users.

The useful rule is in the quote itself. A quote records its inclusion block. After a grace period the vault applies a fee increase and a configurable surcharge per additional block. Once the quote exceeds `maxAgeBlocks`, the vault rejects the swap. This limits how long a disconnected maker's old quote can execute. It cannot detect a price move within a block, and a delayed update may already be stale when it lands.

For AgoraSwap, let independent makers risk their own inventory alongside the passive pool. Test fixed expiry and age-based fees against uniform-price batch clearing at the same block cadence. The [round 8 comparison](ECONOMICS_DISCUSSION.md#round-8-spire-and-agoraswap-december-13-2026) includes the cost to traders when quotes disappear. No evidence here establishes competitive spreads on 12-second blocks.

## 5. Optional L1 submission

Spire [reported use by Aztec provers](https://paragraph.com/@spire/dabuilder-aztec) in April 2026. DA Builder combines compatible Ethereum submissions to share execution overhead. Blob gas still applies. The [pricing guide](https://docs.spire.dev/da-builder/cost-structure) gives no fixed service percentage or latency guarantee.

Of [DA Builder's two authorization modes](https://docs.spire.dev/da-builder/faqs), `TrustedProposer` trusts Spire with execution and `TrustlessProposer` requires the account owner to authorize each delegated call. If repeated L1 submissions become expensive, benchmark `TrustlessProposer` against direct submission. Preserve a direct fallback so a service outage or an empty GasTank cannot halt the chain.

## 6. When to reconsider Pylon

Reopen the comparison if a public deployment demonstrates all three properties.

1. **Ethereum settlement and verification.** An independent node can reconstruct the chain and verify remote results from L1 data without trusting a coordinator, hardware attestation or another L2's governance.
2. **Independent inclusion and exit.** With the operator offline or censoring a user, that user can still force inclusion and withdraw through L1. No upgrade key can override balances, bridge rules or BSO fee handling.
3. **An atomic L1 trade.** A reproducible example consumes liquidity in an Ethereum pool and returns the proceeds on the appchain, with both legs reverting on failure. Compare total fees and settlement latency with the EEZ example.

The sequencing and quote experiments can proceed independently of those conditions. Neither mechanism has been adopted.
