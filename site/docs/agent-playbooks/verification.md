# Site verification

Start with the affected flow and choose checks by impact in [site instructions](../../AGENTS.md).
For a browser check, use the existing compatible server and the
[Playwright skill](../../../.agents/skills/playwright-cli/SKILL.md). Keep browser runs
sequential through the machine-wide session wrapper.

- Check the affected route and interaction in Chrome. Cover mobile layout, RTL,
  or another browser when the change affects those behaviors.
- For localized copy, check the relevant language with `?lang=<locale>` and
  verify that dynamic values render and the copy fits.
- Verify the observed result, including relevant error and empty states. Record
  the tested route, browser and viewport, and any states you could not exercise.
- For React changes, use `corepack yarn doctor:check` and `corepack yarn perf:check`
  from `site/`. Browser assertions cover behavior and performance checks measure
  rendering. Both can use the existing site commands.
