# Post-quantum security for Bitsocial Chain

Research snapshot, 2026-12-13. This assessment covers the naming POC, the interim Ethereum registry and the proposed L2. It records public specifications and open design questions. No cryptographic implementation was audited or benchmarked.

**Decision.** [Post-quantum security is a production requirement](PRINCIPLES.md). No candidate has demonstrated it end to end. Keep native rollups first for research, EEZ second and Spire Pylon third. Leave the signature scheme and migration mechanism open.

## TL;DR

- A user moves `alice.bso` and BSO to a quantum-resistant account. Tomorrow an attacker can forge signatures with the old key. Can they still change the name's record, spend an allowance, fill a signed order or redirect a withdrawal? **One working path defeats the migration.**
- Bitsocial inherits Ethereum's consensus and data security. Even a perfect L2 wallet cannot compensate for forged L1 finality or a broken bridge verifier. Ethereum's first opt-in accounts will address only part of the problem.
- The most useful work now is to trace every authority, specify how it expires and test migration before the old cryptography fails. No recovery committee can reliably distinguish two parties presenting equally valid signatures from a compromised key.

## 1. What Ethereum can supply

A sufficiently capable quantum computer running Shor's algorithm could recover private keys from exposed elliptic-curve public keys. [Ethereum's FAQ](https://pq.ethereum.org/faq/) reports no publicly known machine capable of this today. A long-lived chain must allow time to move assets and retire old rights while those signatures still establish ownership.

The [Ethereum post-quantum plan](https://pq.ethereum.org/plan/) targets **H1 2027**. The target is provisional. The roadmap separates several changes with very different implications for Bitsocial.

| Dependency | Direction under study | Evidence Bitsocial needs |
| --- | --- | --- |
| Account signatures (ECDSA) | [EIP-8141](https://eips.ethereum.org/EIPS/eip-8141) frame transactions allow programmable validation. | A user can adopt a reviewed scheme, rotate keys and permanently disable legacy authorization on both layers. |
| Validator signatures (BLS) | Hash-based leanXMSS signatures and aggregation, with the consensus design still under discussion. | A forged classical signature cannot finalize a conflicting deposit, state root or withdrawal. |
| Blob commitments (KZG) | Ethereum is researching hash-based data availability through leanDA. | A node can verify which batch data the chain accepted, including across a change of commitment scheme. |

[EIP-7702 delegation](https://eips.ethereum.org/EIPS/eip-7702) leaves the original ECDSA key in control. Two drafts address different ways that key could survive migration. [EIP-7851](https://eips.ethereum.org/EIPS/eip-7851) proposes disabling the account's original signing authority. [EIP-8151](https://eips.ethereum.org/EIPS/eip-8151) restricts the EVM's `ecRecover` precompile for migrated accounts. Applications can implement their own verification. Audit those paths separately.

The [native rollup timeline](RESEARCH_NATIVE_ROLLUPS.md#timeline) concerns another dependency. The [November Native Rollups Book](https://nativerollups.fyi/book/status.html#timeline) estimates 2028–2029 at the earliest for general proof aggregation through zkzkframes. The current [EIP-8288 draft](https://eips.ethereum.org/EIPS/eip-8288) describes leanSPHINCS signature aggregation but still rejects frames using the reserved `LEANSTARK_SCHEME`. Neither timetable sets a Bitsocial launch date.

## 2. Where authority lives today

### Name ownership and peer identity

In the [POC](SPEC.md#2-intent-transport), the [derivation node](node/src/derivation.ts) takes the authenticated actor from the L1 transaction's `from` address. The [state transition](protocol/src/state.ts) checks the owner for updates and transfers. The [public key check](protocol/src/publicKeys.ts) checks the shape of the destination stored in the record. An attacker who can sign as the owner can replace that destination even if the community's own key is safe.

Conversely, the [site's BSIP-10 parser](site/src/lib/names/key-address.ts) expects an Ed25519 peer identity in the `bitsocial` record. An attacker who can forge that identity can impersonate the destination while the name owner remains secure. A successor record format, verifiable key rotation and support in peer-to-peer clients require separate protocol work. Keep social content off-chain.

### Importing the interim registry

[BSIP-13's sunset rules](https://bsips.bitsocial.net/bsip-13#sunset-and-migration) give the [fee recipient Safe](https://bsips.bitsocial.net/bsip-13#fee-recipient) a one-time power to start a 30-day notice period. The successor BSIP must reach Last Call first. The import uses the frozen state at `sunsetAt`, including renewals and transfers during notice. It preserves eligible names, owners, expiry and records as specified, including active subdomains. The Safe's availability before sunset is a transition dependency. It has no role in the production design.

Rehearse the import with a contract wallet. Copying its address to L2 preserves the identifier but says nothing about the code, signers or recovery modules that can act there. The successor BSIP needs a way to verify control and rotate credentials without changing the imported owner by fiat. Also resolve what happens if the Safe disappears before notice or its signers become vulnerable. The current rules provide no permissionless sunset.

### BSO and economic activity

[BSO's immutable supply](DESIGN.md#why-bso-and-not-eth) can remain unchanged. Trace who can spend a balance, including approved spenders and their controllers. A wallet migration can leave a vulnerable spender authorized. Check future AgoraSwap orders, session keys, relayers, recovery modules and any signed approvals. [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) lets a contract validate signatures. Its implementation determines which signatures pass.

Trace a deposit from the L1 reserve through L2 gas payment and back to an L1 withdrawal. A forged state proof could drain the reserve without forging a single user's signature. Include forced exits and any optional privacy system that can create claims on the same reserve.

## 3. How the candidates compare

| Candidate | Useful evidence | What still blocks a post-quantum claim |
| --- | --- | --- |
| [Native rollups](RESEARCH_NATIVE_ROLLUPS.md#following-or-pinning-l1s-evm-eip-8357) | [EIP-8357](https://eips.ethereum.org/EIPS/eip-8357) would let an immutable contract follow Ethereum's current execution verification key. | The devnet uses mock proofs. Following L1 requires working provers at every fork. Pinning leaves a historical key usable even after a weakness is found. Neither choice migrates application signatures. |
| [EEZ](RESEARCH_EEZ.md#follow-up-2026-11-23) | [EEZ demonstrated](https://eez.io/blog/monthly-update---october-devcon-mumbai) a Falcon signature verified on a rollup to authorize an Ethereum action. | The reviewed devnet used ECDSA batch attestations. A threshold of classical signers still relies on classical signatures. Assess the full replacement proof system when available. |
| [Spire Pylon](RESEARCH_SPIRE.md#what-happens-if-spire-disappears) | The [Pylon FAQ](https://docs.spire.dev/pylon/faqs) describes how nodes handle parent-chain reads. | The parent L2 and coordinator add dependencies. Require independent verification of injected results, continued operation under censorship and a quantum-resistant path all the way to Ethereum. |

For every design, inspect the entire proof, including commitments, recursive aggregation, any final proof wrapper and the verifier deployed on L1. A hash-based inner proof can still end in a vulnerable pairing-based check. Document the security margin of the actual parameters and obtain independent review.

## 4. What to prototype

**Use two reference signatures.** [NIST's ML-DSA-44](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf) uses a lattice-based design with 2,420-byte signatures. [SLH-DSA-SHA2-128s](https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.205.pdf) uses a stateless hash-based design with 7,856-byte signatures. These are signature sizes alone. Measure wallet signing, verification, batch bytes, proving time, memory and the BSO cost of a tip or forced exit. Repeat without the fastest aggregator. If only one provider can afford to prove a block, the design fails the walkaway test.

[ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) establishes shared secrets. It cannot authorize a transfer. Assess confidentiality separately wherever encrypted data could be collected today and decrypted later.

**Rehearse a migration.** Following [NIST's guidance on cryptographic agility](https://csrc.nist.gov/pubs/cswp/39/final), inventory the algorithms and dependent software first. Then test this proposed sequence.

1. While the old key is trustworthy, bind a replacement key or recovery commitment to the account. Bind signed messages to the chain, contract, action, version, nonce and expiry. [EIP-712](https://eips.ethereum.org/EIPS/eip-712) supports domain separation. The application must enforce replay protection.
2. If a transition requires hybrid signatures, require **both** during that phase. Allowing either signature lets an attacker choose the weaker one. Test loss of either key and the move to post-quantum-only control.
3. Retire obsolete authorization under public, deterministic rules. Reject new actions using old keys, proofs or queued messages while preserving the ability to verify finalized history. Check in-flight withdrawals for loss and double payment.
4. Before the old scheme weakens, commit to the finalized state and historical batch data under the new scheme. Rebuild from independent archives after [Ethereum's blob retention window](https://ethereum.org/roadmap/dencun/). Verify the archived inputs against that commitment and reproduce the state. Test a forged alternative history and a missing archive provider.

**Dormant accounts remain the hardest open question.** A holder who never committed a successor key may return after classical signatures become forgeable. Accepting the old key enables theft. Disabling it could strand the holder. Specify the evidence such a holder can present, the treatment of unclaimed balances and names, and the consequences for the bridge before launch. A discretionary recovery key would violate the principles.

## 5. When to revisit

Reassess when Ethereum ships account retirement, consensus or data changes, when a candidate replaces mock proofs or attestations, and before a successor naming BSIP reaches Last Call. Publish reproducible results from independent operators for a fork, a prover outage, a censored user and an attempted downgrade. Until those results cover every path above, the post-quantum requirement remains open.
