# @appolabs/appo

Turn the website you already have into iOS and Android apps, and publish them
on the App Store and Google Play, from your terminal or your AI agent.

This is the command-line client of [Appo](https://goappo.io). Nothing is
rebuilt: the app loads your site, and Appo publishes it and keeps it live in the
stores. Trying the app on your phone is free; you pay when you publish.

## Quick start

```bash
npx @appolabs/appo new example.com
```

`new` signs you in (or up) in the browser and asks a few questions. It ends with
an install link and a QR code to open the app on your phone, or, if Appo adapts
the site first, with when to check again.

When `appo status <id>` says the app is ready for the stores (`appo apps list`
shows the id), `ship <id>` shows what will be published and `ship <id> --yes`
publishes it:

```bash
npx @appolabs/appo ship <id>
npx @appolabs/appo ship <id> --yes
```

Publishing needs a plan for the app, and the App Store needs your own Apple
developer account; Appo guides you through it.

Working with an AI agent? Connect it to Appo and ask it to make an app from your
site:

```bash
npx @appolabs/appo mcp
```

This registers the Appo connector, `https://apps.goappo.io/mcp`, on Claude Code
and Codex, and prints the setup for Cursor, Windsurf and VS Code. See
[appo mcp](#appo-mcp).

> Looking for the JavaScript bridge your site uses inside the app (push,
> Face ID, camera)? That is
> [`@appolabs/sdk`](https://www.npmjs.com/package/@appolabs/sdk). Versions of
> this package below 3.0.0 were that bridge; they are deprecated on npm and
> their notice points to `@appolabs/sdk`. Docs: <https://goappo.io/docs>.

## Install

Requires Node 18 or newer. `npx @appolabs/appo <command>` runs any command
without installing anything. To type `appo` instead, install it globally:

```bash
npm install -g @appolabs/appo
```

The examples below use the short form `appo`. Check the version with:

```bash
appo --version   # prints: appo/<version> node/<version>
```

## appo new

```bash
appo new <url> [--name <n>]
```

Creates an app from a website address and starts the guided session. A bare
domain gets `https://` in front. Without `--name`, the name comes from the
hostname: leading `www.` removed, first label, capitalized
(`www.pizza-mario.it` -> `Pizza-mario`).

Creating an app needs an Appo account. On a terminal without a login, `new` asks
whether you have one and opens the sign-up page or the login page in the
browser. Without a terminal it prints `Not authenticated. Run: appo login` and
exits `1`.

The session first asks for consent, in two answers: the website is yours or you
may publish it (`--owner-authorized`), and you accept the
[Terms of Service](https://goappo.io/en/terms) (`--accept-tos`). Then, in the
order the server decides, it asks who adapts the website, which phone you
install it on, how an iPhone installs the app, and whether Appo's team helps
with the next step. On a terminal each option shows its steps, its pros and
cons, and how long it takes.

Every question has a flag, so a script or an agent can answer up front:

```bash
appo new <url> --owner-authorized --accept-tos --fix self --phone android
appo start <url> --fix appo --phone iphone --start install --iphone direct --appo-help no
```

| Flag | Values | Question |
| --- | --- | --- |
| `--fix` | `self`, `appo` | Who adapts the website to the app |
| `--phone` | `iphone`, `android` | Which phone you install it on |
| `--start` | `appo_app`, `install` | How an iPhone starts the app: at once in the Appo app, or by installing your own app (asked on a terminal only when both are offered) |
| `--iphone` | `direct`, `testflight` | How an iPhone installs the app: `direct` registers the iPhone once, then installs it directly; `testflight` installs it through Apple's TestFlight app, with no registration, usually within a day or two |
| `--appo-help` | `yes`, `no` | Whether Appo's team helps with the next step |

On a terminal the session ends with the install link, a QR code and a wait for
Enter while you open the app on your phone (`NO_COLOR` turns the colour off).
After a `--fix self` answer, if `claude` or `codex` is on your `PATH`, it asks
whether that agent should make the fixes and, on yes, registers the Appo
connector for it (see [appo mcp](#appo-mcp)).

Without a terminal, or with `--json`, a question that still needs an answer is
not asked. The command prints an `input_required` envelope (on stdout with
`--json`, on stderr otherwise) and exits `2`. The envelope has
`error: "input_required"` and a `code`:

- `decision_required`: one pending question; `details.answers` lists each answer
  with the flags that give it.
- `attestation_required`: the two consent flags are missing; nothing is created
  and no request is sent.

An agent asks the user, then runs the command again with the flags named in the
envelope. It does not choose them itself.

Exit codes: `0` the session reached its end, or a state that only time changes;
`1` runtime or API error, or consent refused; `2` an answer is still needed, or
the arguments are invalid.

### appo start

```bash
appo start [url|id]
```

Resumes the guided session of an existing app, by address or id, and creates
the app when the address is new. On an iPhone it asks whether to open the app
at once in the Appo app or to install your own app, when both are offered. The flags are those of `appo new`. Without an
argument it uses your only app, or shows a picker on a terminal. `appo` with no
arguments does the same for your only app; with none or several it prints a
short help. `--json` prints the last server response. On a terminal the session
ends with the command that repeats the same answers next time.

### appo install

```bash
appo install [url|id]
```

Installs your own app, with your name and icon, on your phone. It is the same
session as `appo start`, stopped at the link: it prints how to open the app on
a phone and does not wait. It does not ask how an iPhone starts the app: the
verb already states that you want to install it.

## appo ship

```bash
appo ship <id>          # shows what would be published; nothing is sent
appo ship <id> --yes    # publishes
```

Publishes the app on the stores. Appo builds it and submits it for review; you
do not configure a build. The same command republishes an app and resubmits it
after a rejection.

Without `--yes` (alias `--confirm`), `ship` prints what it would publish and
exits `3`. `--stores <list>` narrows the target stores, comma-separated. The
accepted values are `apple` and `google`, or the equivalent tokens
`apple_appstore` and `google_playstore`; any other value is a usage error
(exit `2`) and nothing is sent. Without it, both stores. `--json` prints one
`{steps, final_state}` object instead of the live output, with `final_state`
one of `shipped`, `gated`, `blocked`.

Publishing needs a plan for the app. When something is missing, `ship` reports
the app as blocked and names the next step. Store review then takes 1-7 days at
Apple and 1-3 days at Google. Follow it with `appo status <id>`.

Exit codes: `0` shipped, `1` blocked, `2` usage error, `3` gated (nothing sent;
run again with `--yes`).

## appo status

```bash
appo status <id>
```

Prints where the app stands, in sentences: name and address, the publication
state, the next step, the pending question if there is one, and the install
message from the server. While the app is not ready it lists what can be done
meanwhile and when to check again; once it is ready it prints the install link.
`--json` prints the raw v1 response body.

## appo apps

```bash
appo apps list
appo apps show <id>
appo apps check <id>
appo apps update <id> [--name <n>] [--url <u>] [--icon <https-url>] [--permission <name>=<on|off>] [--prepare on|off [--owner-authorized --accept-tos]]
```

`apps list` prints id, name, publication state and address for each app.
`apps show` prints the overview of one app. `apps check` reads the website again
and prints the findings, and whether they keep the install link and publishing
closed.

`apps update` changes only the fields you pass, and needs at least one:

- `--name`, `--url`: the app name and its address.
- `--icon`: an https image URL, which Appo fetches and sets as the app icon.
- `--permission <name>=<on|off>`: a native permission, repeatable. `name` is one
  of `tracking`, `camera`, `microphone`, `nfc`. Permissions you do not pass stay
  as they are.
- `--prepare on|off`: `on` hands the website adaptation to Appo (with
  `--owner-authorized` and `--accept-tos`), `off` takes it back.

When several are given, the name and address change first, then the icon, then
the permissions. `--json` prints `null` for a name or address change alone, and
otherwise an object with the parts that ran: `icon_url`, `permissions`,
`preparation`.

### appo apps remove

```bash
appo apps remove <id> [--confirm]
```

Removes an app that was never published. Without `--confirm` it prints what
would happen and exits `3`. Appo refuses to remove a published app. Exit codes:
`0` removed, `1` refused, `2` bad arguments, `3` dry run.

## Adapting the website

### appo suggest

```bash
appo suggest <id>
```

Prints what Appo found on the site, with the fix for each finding, followed by
the web view contract: device safe areas, when injected code runs, and policy.
Run it before `appo customize`. `--json` prints the full contract. Exit codes:
`0` printed, `1` API error, `2` missing or invalid id.

### appo customize

```bash
appo customize <id> [--css <c>|--css-file <p|->] [--js <j>|--js-file <p|->] [--preset <name>] [--out <dir>] [--confirm]
```

Reads or writes your block of the CSS and JavaScript the app injects into the
site. Appo's own part of that code stays as it is.

- Without code flags it prints your current block.
- `--out <dir>` writes the block to `appo-assistant.css` and `appo-assistant.js`
  in that directory. If a file exists with different content, nothing is
  written.
- With code flags it prints a dry run (what changes, size against the limit)
  and exits `3`; `--confirm` writes it.
- `--css-file -` and `--js-file -` read from standard input. An empty value
  removes that part of the block.

The edit loop:

```bash
appo customize 7 --out ./appo
appo customize 7 --css-file ./appo/appo-assistant.css
appo customize 7 --css-file ./appo/appo-assistant.css --confirm
```

Exit codes: `0` read or written, `1` refused by Appo, `2` bad arguments, `3` dry
run.

## Rejections

### appo rejection

```bash
appo rejection <id>
```

Shows the active App Store rejection: its status and the required action. With
no active rejection it says so and exits `1`. `--json` prints the raw envelope.

### appo fix-recipe

```bash
appo fix-recipe <id>
```

Shows the fix recipe for the rejection: slug, fix type, the steps for an agent,
and limitations. `--json` prints the raw envelope. After the fix,
`appo ship <id> --yes` resubmits.

## appo push

```bash
appo push <id> --title <t> --body <b> [--target-url <u>] [--image-path <p>] [--scheduled-at <when>] [--confirm]
```

Sends a push notification to the app's users. On a terminal it asks for a
missing title or body, shows what it will send and asks before sending.
Elsewhere, without `--confirm`, it prints the dry run and exits `3`. The number
of devices reached is reported after the send, not before.

## Test versions

### appo testflight

```bash
appo testflight <id> [--confirm]
```

Starts a new iPhone build for TestFlight. On a terminal it asks first;
elsewhere, without `--confirm`, it prints a dry run and exits `3`.
`appo status <id>` shows when it is ready. Exit codes: `0` started, `1` API
error or refused, `2` bad arguments, `3` dry run.

### appo devices

```bash
appo devices list          # your registered iPhones
appo devices register      # registration link and QR code, to open on the iPhone
```

The `direct` way of installing on an iPhone uses test versions signed for your
registered devices, with no Apple developer account and no Apple login.
`devices register` prints a link valid for 24 hours and a QR code. Open it on
the iPhone and follow the prompt; each device registers once. `devices list`
shows your devices, with shortened identifiers. When direct install is not
available for the account, `devices register` says so and exits `1`;
`appo install <app>` installs your app another way.

## appo mcp

```bash
appo mcp [--agent-instructions]
```

Registers the remote Appo MCP connector, `https://apps.goappo.io/mcp`, on every
supported agent CLI found on your `PATH`. With `--env` or `--api` it uses that
host plus `/mcp` instead. It runs the same commands you would type by hand:

```bash
claude mcp add --transport http --scope user appo https://apps.goappo.io/mcp
```

```bash
codex mcp add appo --url https://apps.goappo.io/mcp
```

For Cursor, Windsurf and VS Code it prints the `.mcp.json` entry,
`{ "mcpServers": { "appo": { "url": "https://apps.goappo.io/mcp" } } }`. When no
agent CLI is found, it also prints the `npx mcp-remote <url>` bridge for
clients that accept only stdio servers.
You sign in through the browser the first time the agent uses Appo; there is no
key to configure. Exit code `0` when at least one agent was registered, `1`
otherwise.

`appo mcp` replaces the retired `@appolabs/appo-mcp` package.

Without a terminal (from an agent's shell tool, or in CI), the command does not
wait for the browser sign-in that Codex's `mcp add` opens. The connector is
registered, and you complete the sign-in later with `codex mcp login appo`.

On a terminal, `appo mcp` asks, for each agent it registers, whether to add a
short Appo section to that agent's user-level instructions file. An empty answer
means yes; `n` skips it. Without a terminal, or with `--json`, the section is
written only with `--agent-instructions`; registration and exit code are the
same either way. The files are `~/.claude/CLAUDE.md` for Claude Code (or
`$CLAUDE_CONFIG_DIR/CLAUDE.md`) and `~/.codex/AGENTS.md` for Codex (or
`$CODEX_HOME/AGENTS.md`).

The section exists because an agent may load MCP tools only on demand. Without
it, "what is the status of my app" can read as a question about the working
directory; the section tells the agent that the app lives in Appo. It sits
between `<!-- appo-start -->` and `<!-- appo-end -->`. Text outside the markers
is left untouched, a new run replaces the section in place, and you can edit or
remove it freely.

## Account and environments

### appo init

```bash
appo init                  # browser login, then a readiness report
appo init --token <pat>    # first login without a browser, for CI and agents
```

Creates the config in `~/.appo/config.json` (readable only by you) and performs
the first login. If the active environment already has a token, it reports that
environment and writes nothing. On success it prints the active environment,
the API base and the next step.

### Auth

```bash
appo login                 # authenticate in the browser (device flow)
appo login --token <pat>   # authenticate with a personal access token
appo logout                # revoke the token on the server and remove it locally
appo whoami                # active environment, API base and app count
```

`appo login` prints a link and a short code and opens your browser. Sign in or
register, approve the connection, and the CLI receives its token. The token is
stored in `~/.appo/config.json` and never printed.

`appo login --token <pat>` checks a personal access token against the API before
storing it; a rejected token is not written. Create the token in the dashboard.

`appo logout` revokes the token on the server, then removes it locally even if
the revocation fails. `appo whoami` reports the environment, the API base and
your app count, which also shows the token works. It never prints the token.

When apps of an earlier Appo account with the same email are waiting to be
recovered, `appo whoami`, `appo init` and `appo apps list` add a `recover` line
with their count, the expiry date and the dashboard address where you decide.

### Environments

```bash
appo env list              # configured environments; * marks the active one
appo env use <name>        # switch the active environment
```

Each environment is a named profile in `~/.appo/config.json`, with its own token
and API base. Logging in to a new one (`appo login --env staging`) adds a
profile and leaves the others alone. Select an environment per command with
`--env <name>` or `APPO_ENV`.

### CI and agents

Authenticate without the browser:

```bash
export APPO_TOKEN=<pat>    # used for this run, never written to disk
```

```bash
appo login --token <pat>   # stored in the active profile
```

| Variable | Purpose |
| --- | --- |
| `APPO_TOKEN` | Token for this run; takes precedence and is never written to disk |
| `APPO_ENV` | Active environment (overridden by `--env`) |
| `APPO_API_BASE` | API base URL (overridden by `--api`) |

The default API base is `https://apps.goappo.io`. Override it with `--api` or
`APPO_API_BASE`, for example `http://localhost:8002` for local development.

## appo upgrade

```bash
appo upgrade               # npm install -g @appolabs/appo@latest
```

Updates a global install and reports the result. Once a day the CLI also checks
for a newer version and prints a one-line notice on stderr when there is one.
The check is skipped under `--json`, and network errors are ignored.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success |
| `1` | Runtime or API error, including a failed login (run `appo login`) |
| `2` | Usage error: missing or invalid arguments, or a question still waiting for an answer |
| `3` | Confirmation required: a write was requested without `--confirm`; dry run shown, nothing written |

`appo ship` maps its final state onto these codes; see [appo ship](#appo-ship).

## Kept for scripts

Three older forms still work and are left out of `appo --help`:

- `appo run [id]` is `appo start [id]`.
- `appo apps create --name <n> --url <u> [--owner-authorized --accept-tos]`
  creates an app without starting the session.
- `appo publish <id> [--stores <list>] [--confirm]` is the publish step that
  `appo ship` wraps. On a terminal it asks before publishing; elsewhere, without
  `--confirm`, it prints a dry run and exits `3`.

## Library usage

The API core ships as importable modules next to the CLI, so other tools can use
the same calls, token resolution and profiles instead of keeping their own
client:

```js
import { getInstall, listApps } from "@appolabs/appo/ops";
import { resolveApiBase, activeProfileName, storedToken } from "@appolabs/appo/config";

const env = activeProfileName();
const apiBase = resolveApiBase(undefined, env);
const install = await getInstall(apiBase, 128, env);
```

Token resolution matches the CLI: `APPO_TOKEN` first, then the active profile's
token from `appo login`. The exported modules (`./ops`, `./api`, `./config`)
never print or exit. Errors are thrown with the v1 envelope attached
(`err.status`, `err.envelope`). Type declarations ship as `.d.mts` next to each
module.

## Development

```bash
npm ci
npm run lint
npm run typecheck
npm test
```

The CLI has no runtime dependencies. New behaviour comes with a test in
`test/unit/` or `test/integration/`.

## Releasing

Every push to `master` runs `.github/workflows/release.yml`: lint, type check,
tests, then `npm publish` with provenance through npm trusted publishing (no
token stored). If the version in `package.json` already has a tag, the workflow
bumps the patch version first. To release a specific version, commit it in
`package.json` before pushing, by convention as `chore(release): X.Y.Z`.

## License

MIT, see [LICENSE](LICENSE).
