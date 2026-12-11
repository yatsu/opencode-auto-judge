# AGENTS.md

Guidance for coding agents working on opencode-auto-judge.

## What this is

An opencode server plugin. It registers a `permission.evaluate` hook that sends permission requests
that would otherwise prompt to a separate judge model, and rewrites the effect to `allow`, `ask` or
`deny`. User-facing behavior is documented in `README.md`.

Target: opencode v2.5 (types from `@opencode/plugin`; tested on macOS).
Keep the code platform-neutral. The plugin uses
`ctx.experimental.generate.text`, which opencode marks experimental.

## Layout

| File | Role |
| --- | --- |
| `index.ts` | Thin adapter to the plugin API: reads `ctx.options`, registers the hook, writes the log file |
| `lib.ts` | All decision logic. Pure; it must not import opencode at runtime |
| `lib.test.ts` | `bun test` unit tests for `lib.ts` |
| `README.md` | User documentation: install, options, decision steps, messages, security notes |

## Commands

```sh
bun install          # dev only; the plugin needs no node_modules at runtime
bun test
bun run typecheck
```

Both must pass before every commit.

## Invariants

These are security properties. Do not weaken them, and keep a test for each.

- Never loosen an incoming `deny`, including on internal errors.
- An incoming `allow` (user rules, saved approvals) passes through without calling the judge.
- Fail closed: judge errors, timeouts, unparseable output and unreadable session messages become
  `ask`. The hook must never throw.
- Never fall back to the working model when no judge is configured.
- The judge input is reasoning-blind: user message text (no synthetic messages, no attachments) plus
  the pending call. Never add assistant text or tool output.
- Judge data goes inside per-request random delimiters, and every field of the pending call is
  JSON-encoded.
- Never truncate `resources`; over the limit the request goes to a human. Truncated metadata turns a
  judge `allow` into `ask`.
- The per-turn cache key covers everything the judge sees (agent, action, resources, metadata).
- The inline code check (`findInlineCode`, `alwaysAsk`) can only turn a judge `allow` into `ask`,
  never the other way. When unsure, it returns true.
- `ask` becomes `deny` for agents in `unattendedAgents`.
- The log never contains user message text.
- `@opencode/plugin` stays a type-only dependency (`import type`). `Plugin.define` is an identity
  function, so `index.ts` default-exports the plugin object directly.

## Changing behavior

- Write the failing test first, then the fix.
- A newly found bypass gets a test that reproduces it.
- Update `README.md` in the same change when options, defaults, decision steps, messages or what is
  sent to the judge change.
- Keep code, comments, commit messages and documentation in English.

## Commit messages

Write the first line in [Conventional Commits](https://www.conventionalcommits.org/) form:
`<type>(<optional scope>): <summary>`, lowercase summary, no trailing period.

- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `build`, `ci`.
- Use `fix(security)` for bypasses and other security fixes, and `docs(readme)` for README-only
  changes.
- Explain what changed and why in the body.

## Testing against real opencode

Unit tests do not cover the plugin loader or real models. For end-to-end checks:

- Use a throwaway directory with dummy secrets. Never point a test at real keys or real data.
- `opencode run --standalone` starts a private server. A non-interactive run auto-rejects every
  `ask` and prints `permission requested: ... auto-rejecting`; that line is how an `ask` shows up.
- Server plugin console output is not captured anywhere. Read the decision log instead:
  `~/.local/share/opencode/log/opencode-auto-judge.log`, or the `logFile` option.
- To check that the plugin loaded, open `/plugins` in the TUI or look for the `loaded (judge=...)` log
  line. `opencode plugin list` is unreliable: with `--standalone` it may report no plugins, without it
  the background service may show a stale list after a change, and local plugins need `--builtin`.
- `opencode plugin remove` leaves the downloaded copy in `~/.cache/opencode/npm/git-opencode-auto-judge-*`.
  Delete it for a clean reinstall from GitHub.
- Register the plugin once. A second registration (auto-discovery under `plugins/`, or the same plugin
  in global and project config) judges every call twice.
- The background `opencode serve --service` reloads the plugin when its files change.

## Releases

The plugin is distributed from GitHub only (`opencode plugin add github:yatsu/opencode-auto-judge`);
`package.json` stays `"private": true` and nothing is published to npm.

1. Bump `version` in `package.json` and commit.
2. Wait for the post-commit security review (see `CLAUDE.md` for Claude Code). Fix and recommit until
   it reports nothing.
3. Only then create the annotated tag `vX.Y.Z`, push `main` and the tag, and create the GitHub Release
   with notes.

Never tag in the same step as the commit it points at.
