# Bitsocial Chain principles

**Bitsocial Chain MUST be fully decentralized, maximally censorship-resistant and post-quantum secure from its first production block.** It must be able to outlive its creators and every organization involved in building it.

## The walkaway test

Suppose every original contributor disappears tomorrow. Every Bitsocial server goes offline. The organizations dissolve, the domains expire and the official repositories vanish. Can independent users still recover the chain, verify it, produce blocks, transact and withdraw without anyone's permission?

The answer **MUST** be yes. The model is the independence of Bitcoin, BitTorrent and Bitsocial's own peer-to-peer protocol. For an Ethereum L2, this assumes Ethereum remains live and secure, independent participants retain the necessary data and someone is willing to pay the cost of operation. No protocol can guarantee those conditions forever.

## Non-negotiable production requirements

These rules apply to the chain and every dependency required to use it, including settlement, data availability, bridges and exits. **MUST** and **MUST NOT** are launch conditions. A **SHOULD** calls for a documented reason for any exception. No exception can waive a MUST.

1. **No owner.** There MUST NOT be admin keys. No person, company, foundation, multisig, security council, DAO or other group may upgrade contracts, pause the chain, freeze or seize assets, reassign names or change monetary rules at its discretion. A timelock cannot make that authority acceptable. Stage 2 is a minimum. Bitsocial Chain MUST introduce no additional trusted party beyond Ethereum L1.

2. **Open participation.** Anyone MUST be able to obtain the rules and software, run a node, verify history and state, submit transactions, compete to produce blocks and independently generate, submit or challenge proofs as the design requires. No allowlist, official service, proprietary prover or exclusive operator may be required. If only one operator or a closed group can afford to perform an essential role, the design fails this test. Multiple independent client implementations SHOULD demonstrate agreement using public test vectors.

3. **Censorship resistance.** A user who can get a transaction onto Ethereum MUST have a permissionless route to force a valid transaction through to settlement and to exit with their assets. This MUST work both when operators disappear and when they keep serving everyone except that user. Publish and test the worst-case delays, costs and assumptions. An inbox that nobody else can advance fails this test.

4. **Independent recovery.** A new node MUST be able to reconstruct and verify state and history without trusting an official RPC, indexer, snapshot signer or archive. The design MUST provide for independent replication beyond Ethereum's temporary blob availability window. A verified snapshot can accelerate startup. Preserving the inputs for historical replay is a separate obligation.

5. **BSO is money.** BSO MUST be the gas token. Preserve its [immutable contract, fixed 210 million supply and community distribution](DESIGN.md#why-bso-and-not-eth). The chain MUST NOT create unbacked BSO, hold an ICO, reserve allocations for the team, investors or other insiders, or give holders governing power over the protocol. Buying a majority of BSO must never buy control of the chain. Any canonical bridge MUST preserve backing across deposits and withdrawals.

6. **Economic independence.** Operation MUST be sustainable without a sponsor, grant, discretionary treasury or permanent subsidy. Account for Ethereum fees, proving, data retention and the cost of inclusion and exits under low demand. After dormancy, independent users MUST be able to resume activity at their own expense without a project-funded operator.

7. **Post-quantum security.** Accounts, names, settlement, data commitments, proofs, bridges and exits MUST withstand a quantum adversary under documented cryptographic assumptions. A supported post-quantum wallet is insufficient while a vulnerable key or proof can still authorize the same action. The chain MUST support verifiable migration and retirement of obsolete cryptography without an administrator. See the [post-quantum assessment](RESEARCH_POST_QUANTUM.md).

## How the rules can evolve

The protocol can apply transitions fixed in advance, including a specified rule for following Ethereum forks. Users can independently choose new software or opt into a successor protocol. Maintainers MUST NOT be able to impose a migration, redirect balances or select a new verifier. A fork alone cannot release assets locked in an old bridge. Demonstrate how users retain control throughout each transition.

## Before production

For each [candidate architecture](README.md#production-architecture-open), publish evidence against every requirement. Identify dependencies and failure modes. Have independent operators repeat the walkaway test from public data, including selective censorship, a prolonged outage and a cryptographic transition. **An unmet or unverified MUST blocks production.** Promising to remove privileged roles later fails this standard.

No candidate has demonstrated compliance yet. The [naming POC](SPEC.md) and [interim Ethereum registry](https://bsips.bitsocial.net/bsip-13) have narrower scopes. Neither grants an exception to these rules.
