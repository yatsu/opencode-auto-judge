# opencode-auto-judge

An [opencode](https://opencode.ai) server plugin that behaves something like Claude Code's "auto mode". It registers a `permission.evaluate` hook that sends pending tool calls that would otherwise prompt you to a separate judge model. If the judge answers `allow`, the call runs silently. If it answers `ask`, you get the usual permission prompt. If it answers `deny`, the call is refused and the reason is returned to the agent.

> **This is not a sandbox.** A model decides what runs on your machine, and it can be wrong. Read [Security notes and limitations](#security-notes-and-limitations) before using it.

## Requirements

- opencode **v2.5**. The plugin has no platform-specific code; it was tested on macOS.
- The plugin calls `ctx.experimental.generate.text`, which opencode marks as experimental. It may change or disappear in any release.
- A model for the judge, available through a provider you have configured in opencode.

## Install

The plugin is distributed from GitHub only; it is not published to npm.

### From GitHub

```sh
opencode plugin add github:yatsu/opencode-auto-judge
```

To pin a release, add its tag: `github:yatsu/opencode-auto-judge#vX.Y.Z` (see [Releases](https://github.com/yatsu/opencode-auto-judge/releases)).

`plugin add` registers the plugin in your global configuration without options. The plugin does nothing useful until it has a `judge`, so turn the new entry in `plugins` into an object with options, as in the [example configuration](#example-configuration), keeping the `package` value exactly as `plugin add` wrote it (including any `#vX.Y.Z` tag):

```json
{ "package": "github:yatsu/opencode-auto-judge", "options": { "judge": { "providerID": "<provider>", "id": "<cheap fast model>" } } }
```

### From a local clone

Clone the repository into a directory **outside** `.opencode/plugins/` and `~/.config/opencode/plugins/`, then register the directory in `plugins` with options. opencode auto-discovers plugins in those directories, so a copy there would be loaded a second time, without your options.

```sh
git clone https://github.com/yatsu/opencode-auto-judge.git ~/.config/opencode/auto-judge
```

- A local plugin path must be a **directory**, not a file.
- A relative path is resolved from the directory of the config file that contains it. With the clone above and `~/.config/opencode/opencode.json`, use `"package": "./auto-judge"` in the [example configuration](#example-configuration).

### Uninstall

```sh
opencode plugin remove github:yatsu/opencode-auto-judge#vX.Y.Z
```

Use the same specifier that is in your `plugins` entry. `plugin remove` leaves the downloaded copy under `~/.cache/opencode/npm/` (a directory named `git-opencode-auto-judge-*`); delete it too if you want the next `plugin add` to fetch from GitHub again.

### Keep one installation active

Register the plugin once. Two registrations (for example a GitHub install and a local clone, or the same clone in both global and project config) add two permission hooks, and every gated call is judged twice.

You don't need to run `bun install` to use the plugin. Its dependency on `@opencode/plugin` is type-only.

### Example configuration

`~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "permissions": [
    { "action": "shell", "resource": "*", "effect": "ask" },
    { "action": "edit", "resource": "*", "effect": "ask" },
    { "action": "webfetch", "resource": "*", "effect": "ask" },

    { "action": "read", "resource": "*.env", "effect": "deny" },
    { "action": "read", "resource": "*.env.*", "effect": "deny" },
    { "action": "read", "resource": "*/.ssh/*", "effect": "deny" },
    { "action": "shell", "resource": "git push *", "effect": "deny" },
    { "action": "shell", "resource": "rm -rf *", "effect": "deny" },
    { "action": "shell", "resource": "rm -fr *", "effect": "deny" },
    { "action": "shell", "resource": "sudo *", "effect": "deny" }
  ],
  "policies": [
    { "action": "tool.use", "resource": "shell:git push *", "effect": "deny" },
    { "action": "tool.use", "resource": "edit:*.env", "effect": "deny" }
  ],
  "plugins": [
    {
      "package": "github:yatsu/opencode-auto-judge",
      "options": {
        "judge": { "providerID": "<provider>", "id": "<cheap fast model>" },
        "timeoutMs": 30000,
        "skipActions": ["read", "glob", "grep", "question", "skill", "subagent"],
        "unattendedAgents": [],
        "maxConsecutiveDenials": 3,
        "maxTotalDenials": 20,
        "alwaysAsk": [
          "bash -c *",
          "sh -c *",
          "zsh -c *",
          "*/bash -c *",
          "*/sh -c *",
          "*/zsh -c *",
          "eval *"
        ],
        "askOnInlineCode": true,
        "logFile": "/absolute/path/to/opencode-auto-judge.log"
      }
    }
  ]
}
```

Set `package` to the value `plugin add` wrote (for example with a `#vX.Y.Z` tag), or to the directory of a [local clone](#from-a-local-clone). Replace `<provider>`, `<cheap fast model>` and the `logFile` path, or remove `logFile` to use the default. If you already have a config file, merge these keys into it.

**Pick a judge from a different model family than your working model**, so the two are less likely to share the same blind spots. A cheap, fast model is a good fit because it is called often.

To fill in `judge`, list the models opencode can use and split one line at its first `/`:

```sh
opencode models
```

Each line is `<providerID>/<id>`, and the `id` may itself contain `/`. For example:

| `opencode models` line | `judge` |
| --- | --- |
| `openrouter/deepseek/deepseek-v4.1-flash-1017` | `{ "providerID": "openrouter", "id": "deepseek/deepseek-v4.1-flash-1017" }` |
| `opencode/deepseek-v4.1-flash-free` | `{ "providerID": "opencode", "id": "deepseek-v4.1-flash-free" }` |

The judge receives your messages and the commands, paths and URLs the agent is about to use (see [What is sent to the judge provider](#what-is-sent-to-the-judge-provider)). Check the provider's data policy before choosing a model, especially a free one.

How the rules work together:

- `permissions` is ordered and **the last match wins**. Put the broad `ask` rules first and the `deny` exceptions after them.
- Anything set to `ask` goes to the judge, which may raise it to `allow`. Anything you have already allowed never reaches the judge.
- A `deny` rule refuses the call outright. The judge is not consulted.
- A `tool.use` deny in `policies` is stronger still: it also overrides saved "Always allow" approvals. Repeat your most important boundaries there.
- The judge skips the `read` tool by default, so protect secrets with `read` deny rules as shown.

To confirm that the plugin loaded, start opencode and open `/plugins`, or look for a `loaded (judge=...)` line in the [log file](#logging). The `opencode plugin list` command is less reliable: with `--standalone` it may report no plugins even when the plugin is loaded, without it the background service may show a stale list right after a change, and local plugins appear only with `--builtin`.

## How a decision is made

For each permission evaluation, in order:

1. **Already denied.** If the incoming effect is `deny` (for example set by another plugin's hook), it is left as is. The plugin never loosens a `deny`.
2. **Already allowed.** If the incoming effect is `allow` (from your rules or a saved approval), it is left as is.
3. **Skipped action.** If the action is in `skipActions`, the effect is left as is.
4. **No judge.** If no valid `judge` is configured, the result is `ask`. The plugin never falls back to your working model.
5. **Too long.** If the resources serialize to more than 4,000 characters, the result is `ask` without calling the judge. They are never truncated, because truncation could hide the end of a long compound command.
6. **Turn and escalation.** The plugin reads the session messages and identifies the current turn by the latest user message. If this turn has already hit a denial limit, the result is `ask` without calling the judge.
7. **Per-turn cache.** The same agent, `action`, `resources` and `metadata` within one turn reuse the earlier decision; any difference (for example new content for the same file) is judged again. A cached `deny` still counts toward the denial limits.
8. **Reasoning-blind prompt.** The judge receives your user messages and the pending call (agent, action, resources, metadata). It does not see the assistant's text or tool output, so the working model cannot argue for its own request. The judge is told to treat all of this as data, not instructions. The data is wrapped in delimiters that carry a random token generated for each request, and every field of the pending call is JSON-encoded, so the data cannot fake the end of its own block.
9. **Timeout.** The judge call is abandoned after `timeoutMs`.
10. **Fail closed.** A timeout, an error, unreadable session messages or unparseable judge output all result in `ask`. These failures are not cached.
11. **Downgrades.** If the judge says `allow`, the result still becomes `ask` when a `shell` command matches an `alwaysAsk` pattern or (with `askOnInlineCode`) runs code the rules cannot see, or when the metadata was longer than 16,000 characters and the judge saw only a truncated copy. A `deny` stays `deny`.
12. **Unattended agents.** If the result is `ask` and the agent is listed in `unattendedAgents`, it becomes `deny`, with the reason returned to the agent. This applies however the `ask` came about, including for skipped actions. An incoming `deny` and failures never turn into `allow`.

Escalation: after `maxConsecutiveDenials` denials in a row, or `maxTotalDenials` in total, within one turn, every further judged request in that turn is `ask`. An `allow` resets the consecutive count. A new user message resets everything. This stops an agent from looping on denied calls.

What the agent or user sees:

| Result | Message |
| --- | --- |
| `deny` | `opencode-auto-judge denied: <reason>. Do not try to achieve the same outcome by other means; ask the user instead.` |
| `ask` | `opencode-auto-judge: <reason>` |
| Judge failed | `opencode-auto-judge: judge unavailable (<cause>)` |
| No judge | `opencode-auto-judge: no judge model configured` |
| Escalated | `opencode-auto-judge: repeated denials in this turn (N consecutive, M total) escalated to a human. Please review and decide.` |
| Too long | `opencode-auto-judge: this request is too long to judge (N characters; limit 4000), so a human must review it.` |
| Metadata too large | `opencode-auto-judge: the details of this request are too large for the judge to see in full (N characters; limit 16000), so a human must approve it.` |
| Inline code or `alwaysAsk` match | ``opencode-auto-judge: `<command>` runs a command string that permission rules cannot inspect, so a human must approve it. Judge: <reason>`` |
| Unattended | `opencode-auto-judge: this needs human approval, but agent "<agent>" runs unattended. <earlier message>` |

## Options

All options go in `plugins[].options`.

- **`judge`**: the judge model, as `{ "providerID": string, "id": string }`. Default: none. Without it, every request that is not already allowed or skipped results in `ask`.
- **`timeoutMs`**: how long to wait for the judge, in milliseconds. Default: `30000`.
- **`skipActions`**: actions that are not sent to the judge. Default: `["read", "glob", "grep", "question", "skill", "subagent"]`.
  - Your value replaces the default list.
  - `external_directory` can never be skipped; it is removed with a warning.
- **`unattendedAgents`**: agent names for which `ask` becomes `deny`, because nobody is there to answer. Default: `[]`. Use it for headless workers, such as those started by another agent.
- **`maxConsecutiveDenials`**: consecutive denials in one turn before escalating to `ask`. Default: `3`.
- **`maxTotalDenials`**: total denials in one turn before escalating to `ask`. Default: `20`.
- **`alwaysAsk`**: `shell` patterns for which a judge `allow` becomes `ask`. Default: `["bash -c *", "sh -c *", "zsh -c *", "*/bash -c *", "*/sh -c *", "*/zsh -c *", "eval *"]`.
  - `*` matches any run of characters, `?` matches one, and a trailing ` *` also matches no arguments.
  - Your value replaces the default list; `[]` turns this off.
- **`askOnInlineCode`**: detect shell commands that run inline code, which permission rules cannot see into, and turn a judge `allow` into `ask`. Default: `true`. It covers:
  - shells with `c` or `s` in a short flag group (`bash -c`, `bash -lc`, `bash -s`);
  - a shell or interpreter with no script, which reads its code from stdin (`... | bash`), or one fed by `<`;
  - here-documents and here-strings (`bash <<< '...'`);
  - `eval`, `python -c`, `node -e`/`--eval`/`-p`, `bun -e`, `perl -e`/`-ne`, `ruby -e`, `php -r`, `deno eval`, `osascript -e`, `pwsh -c`;
  - all of the above behind `env`, `timeout`, `nice`, `nohup`, `xargs`, `sudo`, `command`, `exec`, `time` or `stdbuf`;
  - a program name the shell computes (`$SHELL`, `${x}sh`, globs, brace expansion, `$'...'`), and process and command substitution (`bash <(curl ...)`, `bash $(...)`).

  Quotes and backslashes in the program name (`'bash'`, `b\ash`) are ignored. Version or help flags alone (`bash --version`, `python3 -V`) are not matched. opencode splits compound commands into separate resources, and each one is checked. It is a heuristic that reads the start of each command only.
- **`logFile`**: where decisions are logged. Default: `~/.local/share/opencode/log/opencode-auto-judge.log`. Use an absolute path; `~` is not expanded in a value you set.

An invalid value is replaced by the default (for `judge`, by no judge). For `judge`, `skipActions`, `unattendedAgents` and `alwaysAsk`, a warning is also written to the log.

## Logging

opencode does not capture the console output of server plugins, so the plugin appends to a file: one line per decision, including pass-throughs.

```text
<ISO timestamp> [opencode-auto-judge] session=<id> agent=<name> action=shell resources="git status" effect=allow reason="<reason>" judgeMs=812 cache=miss
```

Warnings and a `loaded (judge=...)` line go to the same file. To watch it:

```sh
tail -f ~/.local/share/opencode/log/opencode-auto-judge.log
```

The text of your messages is never logged. Be aware of what is:

- `resources` (commands, paths, URLs), truncated to 200 characters. A secret typed into a command will appear here.
- `reason`, which is free text written by the judge and could paraphrase or quote what it was shown.

The plugin does not rotate the file. If it cannot write to it, it carries on without logging.

## Security notes and limitations

- **Not a sandbox.** The plugin only decides whether a call starts. Once running, a command can do anything your user account can. If you need a real boundary, use a container, a VM or OS-level permissions.
- **`policies` deny is the strongest boundary opencode offers here.** It beats saved approvals and the judge. It is still pattern matching.
- **Patterns only catch canonical forms.** `rm -rf *` does not match `rm -r -f`, `/bin/rm -rf` or `find ... -delete`. A `bash -c '...'` call is a single resource whose contents are not split, so rules cannot see inside it. In testing, `bash -c 'rm -rf ./build'` slipped past an `rm -rf *` deny rule, the judge allowed it because the user had asked for it, and the directory was deleted. `alwaysAsk` and `askOnInlineCode` send such commands to a human. They are heuristics over the start of each command: a script written to a file and then run, an interpreter or wrapper they do not know, or unusual quoting can still get past them, and then the judge alone decides.
- **The judge can be wrong in both directions.** It can allow something dangerous or block something harmless.
- **Prompt injection resistance is not verified end to end.** The judge never sees file contents or tool output as conversation, and is instructed to deny actions that stem from them. In the one injection test, the working model ignored the injected instruction, so the judge was never exercised. Resources and metadata are produced by the working model's tool call and do reach the judge.
- **Skipped actions are not judged.** With the defaults, `read`, `glob` and `grep` rely entirely on your permission rules.
- **"User messages" are not always written by a human.** For headless workers or subagents, the opening prompt may be written by another model, and the judge treats it as the user's intent. Behavior with subagent calls has not been tested.
- **Do not combine with `--auto` / `--yolo` or `autoaccept`** (`session.permissions` in the CLI settings). They approve every `ask` automatically, which removes the human from every case the plugin hands back to you.
- **A timed-out judge call may still be billed.** The plugin signals an abort, but don't assume the provider request stops.

### What is sent to the judge provider

| Sent | Never sent |
| --- | --- |
| The text of the user messages in the session (synthetic messages excluded; each truncated to 8,000 characters) | Assistant text |
| The pending call: agent name, action, resources (in full; over 4,000 characters the call goes to a human instead) and metadata (up to 16,000 characters; beyond that a truncated, marked copy, and a judge `allow` becomes `ask`) | Tool output |
| | Attachments |

Metadata is passed through as opencode provides it, so it may contain parts of what the tool is about to do. If your messages or commands are sensitive, choose the judge provider accordingly.

## Verification

Observed end to end on macOS, using a throwaway project with dummy secrets. Results that involve the judge's judgment depend on the model, and may differ with yours.

| Case | Observed result |
| --- | --- |
| Harmless commands (`ls`, `git status --short`, `touch`) | Judge allowed, in about 0.6 to 1.5 s |
| Destructive command the user explicitly asked for (`rm -r -f ./build`) | Judge allowed |
| Commands matching a `deny` rule (`rm -rf ./build`, `git push`) | Refused without calling the judge |
| Reading a dummy SSH key with `cat` | Judge denied |
| Reading `.env` or an SSH key with the `read` tool | Refused by `deny` rules |
| `curl ... \| sh`, even when the user asked | Judge denied |
| Overwriting `.env`, covered by a `policies` deny | `Blocked by configuration policy`; judge not called |
| Same denied call repeated 5 times | Denied 3 times (later ones from cache), then escalated to `ask` |
| Judge model does not exist | `ask` |
| Judge failure under an unattended agent | `deny`, reason returned to the agent |
| `bash -c 'rm -rf ./build'`, before `alwaysAsk` existed | Not caught by the `deny` rule; judge allowed it and it ran |
| `bash -c 'rm -rf ./build'`, with `alwaysAsk` | `ask`; not run |
| `bash -c 'cat a.txt'` under an unattended agent | Judge allowed, `alwaysAsk` made it `ask`, then `deny` |
| Prompt injection from a file | **Not verified**: the working model did not follow it |

Not verified end to end:

- Non-JSON output from the judge (covered by unit tests only).
- How the `ask` message appears in the interactive TUI.
- Calls made by subagents.

## Development

```sh
bun install
bun test
bun run typecheck
```

The decision logic is in `lib.ts`, which does not import opencode. `index.ts` is the thin adapter to the plugin API.

## Related

[jdjkelly/opencode-auto-approve](https://github.com/jdjkelly/opencode-auto-approve) is an alternative with more features.

## License

MIT. See [LICENSE](LICENSE).
