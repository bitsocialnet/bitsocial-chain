# Creator tokens: Vitalik Buterin's creator-DAO design as a starting point

Research snapshot, 2026-11-30. Trigger: Vitalik Buterin's post [*How I would do creator coins*](https://x.com/VitalikButerin/status/2017956762347835488) (2026-02-01), read in full through the X API. Reactions and later projects were checked through X search only. That search found coverage and commentary, but no live implementation of the design as of 2026-11-30. Companion docs: [ECONOMICS_DISCUSSION.md](ECONOMICS_DISCUSSION.md) (settled constraints and open questions, cited below as "round N" and "question N"), [RESEARCH_INTERFOLD_CRISP.md](RESEARCH_INTERFOLD_CRISP.md) (secret ballots), [DESIGN.md](DESIGN.md).

**Status: research, not a design or a commitment.** Nothing here changes BSO, the `.bso` registry or the community-token work. No owner is assigned.

## TL;DR

- **Creator tokens have no design yet.** The tokenization order in the master plan is communities, then creators, then companies ([Tom Casaburi, 2026-10](https://x.com/tomcasaburi/status/2106422744262881766)). ECONOMICS_DISCUSSION.md covers community tokens only. This doc records one candidate model for creators so the community-token template work can keep it in mind.
- **The model.** Small, opinionated creator collectives that have no token, in the mold of Protocol Guild, vote members in and out. Anyone can launch a creator coin. When a collective admits a creator, part of the collective's revenue burns that creator's coin. Speculators make money by predicting which creators the collectives will admit, and the final call stays with good creators rather than with the market.
- **Why it fits.** Value comes from outside revenue and is burned when it is paid, as rounds 2 and 4 already require. It does not come from speculation feeding on itself, which round 7 rejected in The Standard Reserve. It also answers "who decides" without making the protocol a judge. The collective is a named participant spending its own revenue, not an oracle in the token's trust path.
- **What it is missing.** A revenue source: the model assumes Substack-style paid reading, and Bitsocial content is public by design. It also needs a way to keep collective revenue from pooling into a treasury (round 4), an answer to front-running by members who know votes early, a rule on whether coin creation is open or gated (round 3), and legal review (question 6).
- **Recommendation.** No build. Treat this as the candidate starting point for a creator-token template, after community-token template v1. The curation half can be tested now without Bitsocial Chain or a creator token, using contracts on an existing EVM chain: a creator collective as a Bitsocial community with member-gated posting and a fee on tips. If no collective earns revenue, the token half has nothing to burn.

---

## 1. The proposal

Buterin's diagnosis: ten years of crypto creator incentives (Bihu, Steemit, BitClout, Zora, tipping in decentralized social) have mostly failed because the problem changed. "In the 20s, there's plenty of content, AI can generate an entire metaverse full of it for like $10. The problem is quality. And so your goal is not *incentivizing content*, it's *surfacing good content*." He argues that the top creator coins on Zora and BitClout belong to "people who already have very high social status", while Substack raised writers who would not otherwise have been seen. It did that through hands-on curation, not mechanism alone: it seeded the platform deliberately and gave selected writers revenue guarantees.

His mechanism has two parts:

1. **Creator DAOs that have no token.** "There are N members, and they can (anonymously) vote new members in and out. If N gets above ~200, consider auto-splitting it." Each one is deliberately opinionated about format and style, with a hand-picked initial set, "larger than one creator and can accumulate a public brand and collectively bargain to seek revenue opportunities, but at the same time small enough that internal governance is tractable."
2. **Creator coins as a prediction market on admission.** "Anyone can become a creator and create a creator coin, and then, if they get admitted to a creator DAO, a portion of their proceeds from the DAO are used to burn their creator coins." Speculators become "predictors of what new creators the high-value creator DAOs will be willing to accept", and in doing so they surface candidates for the DAOs.

The underlying idea is a pattern he expects to recur: a crowd of people and bots trading in a market, with the outcome decided by a small, capture-resistant set of humans who are aligned with the mission.

## 2. Fit with the settled constraints

Taken against the "Settled" list in ECONOMICS_DISCUSSION.md:

| Constraint | Fit |
| --- | --- |
| Burn is the default sink | Yes. Admission routes revenue into burning the creator coin. |
| No treasury in the value path | Partial. The collective's revenue is a pool until it is spent. See "Keep the discretion binary" below. |
| Monetary rules freeze per token | Yes. A creator coin's supply and burn rules can be fixed at deployment. Only admission is discretionary, and admission is not a token parameter. |
| No mechanism that needs a judge | The judge sits outside the protocol. See below. |
| BSO is the common routing asset | Yes. Burn purchases buy the creator coin through its BSO pair, so every admission becomes BSO flow. |
| Fair launch by auction | Compatible. Creator coins can use the round 7 launch template: single-sided genesis liquidity and a Dutch-auctioned opening. |

**The judge question.** Round 5 rules out any mechanism that must identify a class of actor, and round 7 says issuance to curators "needs a judge and fails". Buterin's model does contain a judge, but in a place the rule does not cover:

- The token contract stays judge-free. Anyone can pay into a coin's burn, and nothing in the contract asks whether a creator is good.
- The judgment is a spending decision by a named group about its own revenue. That is the same as an advertiser choosing which community to buy ads in, not a protocol oracle.
- Holders know they are betting on the judge. That bet is the product, and the collective's membership and admission record are public.

The rule exists so that no protocol trust path depends on discretion. This model keeps that property and confines the discretion to one participant whose identity is known.

**Keep the discretion binary.** The cleanest version limits the collective's discretion to one yes/no decision: who is a member. The money then follows a fixed rule. A share of the collective's settled revenue streams to burn its members' coins, split by a formula fixed when the collective is created (equal per member, or pro rata to the revenue each member's posts brought in). Members vote on membership only, never on payouts. That shrinks the treasury problem to a pass-through and keeps payouts away from any vote, as round 4 asks.

## 3. What is missing

**A revenue source.** Substack's revenue comes from paid reading. Bitsocial posts are public by design, and any client or AI can read all of them, so there is no paywall to sell. Without revenue the burn is zero, and creator coins fall back into the speculation Buterin criticizes. Candidate sources, none of them tested for this:

- the community fee on tips to members' posts, through [tipping-challenge](https://github.com/bitsocialnet/tipping-challenge), which already verifies ERC-20, ERC-721 and native-coin tips. The tip itself goes from wallet to wallet to the post's author, so only the fee is the collective's. This interacts with tip coupling (question 15).
- community ad revenue, the source the chain narrative already burns at settlement.
- paid rights to reply or post in the collective, on the [mintpass](https://github.com/bitsocialnet/mintpass) pass pattern. This sells participation, not reading.
- sponsorships and patronage, which happen off-chain and would only show up as settled payments.

This is the blocking question. A creator-token template should not be designed before at least one collective earns revenue.

**Open or gated coin creation.** Buterin wants anyone to be able to create a coin, because the prediction market needs newcomers to price. Round 3's PvE thesis wants the number of assets to track real activity, and question 11 leans toward gating issuance by settled-revenue history. The two conflict, because a newcomer has no revenue history. Current lean: open creation, with no liquidity subsidy and a Dutch-auctioned launch. Admission is the gate on value, not on existence, and coins that are never admitted are simply never burned. Whether that brings back round 3's "victim-hunting machine" for tiny coins is unresolved.

**Front-running by members.** Members know how a vote is going before the market does. They can buy a candidate's coin before admission, and they can sell it before a removal vote. Side wallets make a holding ban unenforceable (round 5). Secret ballots with a public tally ([RESEARCH_INTERFOLD_CRISP.md](RESEARCH_INTERFOLD_CRISP.md)) narrow the window to the vote itself, and starting the burn at the moment the tally is revealed narrows it further, but neither removes it. Record this as a permanent cost of the model, not a solvable bug.

**Capture of the curators.** Once admission moves prices, creators and holders have a reason to bribe or lobby members. Voting by membership cannot be bought by accumulating tokens, which avoids round 4's BONK-style attack. Receipt-free ballots weaken covert vote buying. Open lobbying stays, and the collective's reputation is the only check on it. Splitting at about 200 members keeps each collective small enough for that reputation to mean something.

**Collective lifecycle.** Splitting, removal and dissolution each need a fixed rule for the revenue stream. A removed member's coin stops being burned, and holders must be able to see that in advance. A split needs a fixed rule for which revenue follows which half.

**Legal shape.** A coin burned from a group's revenue because of that group's decisions looks like an expectation of profit from the efforts of others. It needs the same review as the community-token design (question 6), and probably a stricter one, because the token is tied to a person.

## 4. What can be tested without Bitsocial Chain

The curation half needs no creator token and no Bitsocial Chain, and it is the half Buterin says matters. It does need an existing EVM chain, which holds the membership contract, the votes and the tips:

- **The collective as a community.** A Bitsocial community whose posting is limited to members, using [evm-contract-challenge](https://github.com/bitsocialnet/evm-contract-challenge) to read an `isMember` call on a membership contract, or a soulbound pass as 5chan Pass does. Anyone can read and reply in a linked open community.
- **Membership votes.** A small contract where members vote members in and out. Secret ballots can wait.
- **Revenue.** tipping-challenge pays each tip straight to the author of the tipped post, so tips measure what members earn, not what the collective earns. The collective's revenue is the community fee that tipping-challenge charges on top of each tip and sends to `tipping/v1/feeRecipient`. The test sets that fee and measures it on-chain from the first day. For the test the recipient can be a plain address. In a token design it has to be a contract that pays the fee out by the formula fixed at creation, or it becomes the pool section 2 warns about. Under question 11, that fee history is also the costly signal a later token template could gate on.

If a collective like this curates well and earns revenue, the token half has something to burn and real data to design against. If it does not, the token half would not have saved it.

## 5. Disposition

- Record Buterin's model as the candidate starting point for a creator-token template. Do not design it before community-token template v1 (blocking item 3), and do not design it before one collective has real revenue.
- Keep its discretion binary: membership only, with payouts set by a formula fixed at creation.
- Carry the open questions below into the failure-mode registry (question 17).

## Open questions

1. **Revenue:** which source can fund a public-content collective without a paywall, and how much must settle before burns move a coin's price?
2. **Payout formula:** equal per member, pro rata to revenue each member brought in, or another rule fixed at creation? How should a removed member's burn stream end?
3. **Creation:** open creation with no subsidy, or gating by revenue history (question 11)? What does open creation cost in round 3's terms?
4. **Front-running:** how much do secret ballots and burns that start at the reveal shrink insider gains, and is the remainder acceptable?
5. **Splits:** how does a collective that splits at about 200 members divide its revenue stream and its members' burn streams by rule?
6. **Legal:** does tying the token to a person rather than a community change the legal analysis (question 6)?
