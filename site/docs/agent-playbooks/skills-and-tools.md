# Site agent tooling

The Git repository root holds the skill and agent files that Codex and Claude
Code discover when launched there. The app's instructions, scripts, and Yarn
project live in `site/`. Use the root as the agent workspace and run Yarn commands
from `site/`.

Edit shared skills in `.agents/skills/` and role prompts in `.agents/roles/`.
Run the following from `site/` and commit the generated Claude skills and
Codex/Claude agent definitions alongside their sources.

```sh
corepack yarn ai-workflow:sync
corepack yarn ai-workflow:check
corepack yarn ai-workflow:test
```

Use the translation skill for locale changes and the browser-check role for
assigned UI flows. The [Jev translation helper](../../scripts/jev/translation-README.md)
adds optional meaning checks after deterministic validation. Site CI runs its
offline tests.

The Codex and Claude edit hooks format JavaScript and TypeScript files under
`site/` with the installed project formatter. They require native project trust
and hook approval where applicable. The hooks skip a fresh checkout without
dependencies and do not install packages or run tests. The chain code outside
`site/` is outside the formatter hook's scope.
