<img src="public/hindsight-logo.svg" alt="Hindsight logo" width="72">

# Hindsight

**Playbooks that learn from every ticket.** A Jira app for software teams, built on Atlassian Forge.

While interning, we noticed that similar problems kept coming back on on-call tickets. Someone had usually solved them already, but the fix was buried in the comments of an old ticket.

Hindsight turns that fix into a short playbook. When a similar ticket arrives, the playbook appears on it. If it doesn't help, the engineer adds what was different about their ticket, a reviewer approves it, and the next person gets the better version.

**[Install Hindsight on your Jira site][install]** · [Try it in five minutes](#try-it-in-jira) · [Privacy policy](https://gist.github.com/yashenv/15a8565eafb9aeb8de2e4fd7e4fc4546)

## What it does

- **Suggests playbooks on the ticket.** The Hindsight panel compares a playbook's matching words with the ticket's summary and labels, and shows which words matched.
- **Guides you one step at a time.** Answer the yes/no checks, follow the step you land on, and record **Helped**, **Didn't help** or **Not applicable**.
- **Grows from real tickets.** A correction adds a new check in front of the step that fell short. Nothing that worked before is lost.
- **Keeps people in charge.** Every new playbook and correction waits in **Review** until someone approves it.
- **Shows its history.** Each version keeps its source ticket, the reason for the change and how often it helped.
- **Works outside the panel.** Ask the Hindsight agent in Rovo, or connect a coding tool over MCP. Both can search playbooks before a ticket even exists.

## Try it in Jira

You need a Jira Cloud site where you can install apps, and a project where you are a **project admin**. Please use a test project.

1. [Install Hindsight][install], then create a ticket called `Photo export stuck at 0%`.
2. Open the ticket and find the **Hindsight** panel. Go to **Playbooks** and select **Load fictional demo playbooks**. This button only appears in a project with no playbooks yet. It also turns on **demo mode**, so one person can try the whole loop.
3. Go back to **This ticket**. "Exports stuck at 0%" is suggested because it matched *export* and *stuck*. Select **Open playbook**, then **Start on this ticket**.
4. Record **Didn't help**, then select **Propose a correction**. For example:
   - Question: `Is the worker picking up jobs?`
   - If "Yes": `Inspect individual job errors before restarting the worker.`
   - What the ticket told you: `The worker was healthy, so restarting it did not help.`
5. Open **Review** and select **Approve and publish**. In demo mode you can approve your own change.
6. Create a second ticket, `Export stuck after a deploy`. The same playbook now starts with your new check.

**Demo mode is only for trying the app.** Normally, the person who proposed a change can't approve it. Select **Review → Turn off demo mode** to switch that rule back on.

## How playbooks branch

You never have to fill in a whole decision tree. **You only write the side you saw.**

- **A new playbook is one step:** what fixed your ticket. You can add a yes/no check, but only do that if you already know both sides.
- **A correction starts from the step you ended on.** You write a yes/no question that is true for your ticket, and the step that worked for you.
- **"Yes" leads to your new step. "No" keeps the step that was already there,** written by whoever hit that case earlier. All other branches stay the same.

For example, take a playbook for clipped text in an invoice preview. Version 2 has one check:

```mermaid
flowchart TD
  A{"Is the text clipped only on mobile?"}
  A -- No --> B["Compare against the PDF page size"]
  A -- Yes --> C["Check the mobile CSS breakpoint"]
```

An engineer gets a ticket about iPhone Safari. They answer "Yes" and check the breakpoint, but it's fine. The real cause is how Safari clips lines. They add one question and one step, which becomes version 3:

```mermaid
flowchart TD
  A{"Is the text clipped only on mobile?"}
  A -- No --> B["Compare against the PDF page size"]
  A -- Yes --> D{"Does it happen only in Safari?"}
  D -- "No (step kept from version 2)" --> C["Check the mobile CSS breakpoint"]
  D -- "Yes (new)" --> E["Check the line-clamp and overflow rules"]
```

They didn't have to write the "No" side. An earlier engineer already had.

## Use it from Rovo

The app includes a Rovo agent called **Hindsight**. On a site with Rovo, open **Ask Rovo**, open the agent list, search for "Hindsight" and select it. Then try:

- `What does Hindsight say about this ticket?`
- `Draft a playbook from this ticket`
- `The playbook didn't help here. Draft a correction`
- `I don't have a ticket yet. In project MOBL, invoice text is cut off in Safari. Is there a playbook?`

The agent is told to show you each draft and wait for your yes before sending it to **Review**. It has no action that can publish. To draft a correction, first run the playbook on that ticket in the panel and record how it went, so the correction attaches to the right step.

## Use it from your coding tool (MCP)

Hindsight has its own MCP server, so you can find and draft playbooks without opening Jira. It uses Forge's `rovo:mcp` module, which is in Preview.

**1. A site admin turns the tools on.** In [Atlassian Administration](https://admin.atlassian.com), go to **Apps → Sites → your site → Connected apps → Hindsight**. On the **Details** page, find **Tools** and select **Enable tools**.

**2. Connect your tool** to this address, using HTTP transport:

```text
https://mcp.atlassian.com/forge/a9a9a507-3d4f-42ae-a002-3675e05a310a
```

In Claude Code:

```bash
claude mcp add --transport http hindsight https://mcp.atlassian.com/forge/a9a9a507-3d4f-42ae-a002-3675e05a310a
```

Then run `/mcp`, choose **hindsight** and sign in with your Atlassian account.

The address isn't tied to one tool. Others that support remote MCP servers with sign-in, such as Cursor, Codex and VS Code, should be able to use it too. We have only tested Claude Code.

**3. Ask in plain words,** for example `Is there a Hindsight playbook in MOBL for invoice text cut off in Safari?`

Rovo and MCP share the same seven tools:

| Tool | What it does |
| --- | --- |
| `hindsight-find-playbooks` | Finds playbooks that match a ticket |
| `hindsight-search-playbooks` | Searches a project from a description, with no ticket needed |
| `hindsight-get-playbook` | Shows a playbook's steps, history and outcomes |
| `hindsight-read-ticket` | Reads a ticket and its recent comments before drafting |
| `hindsight-similar-playbooks` | Lists existing playbooks that may cover the same problem |
| `hindsight-draft-playbook` | Sends a new playbook to Review |
| `hindsight-draft-correction` | Sends a correction to Review |

## How it works

```mermaid
flowchart LR
  P["Jira issue panel<br>Next.js, React"] --> F
  R["Rovo agent"] --> F
  M["Coding tools over MCP"] --> F
  F["Forge functions<br>check Jira permissions"] --> E["Rust engine<br>WebAssembly"]
  F --> K[("Forge storage")]
```

- **One set of rules.** Matching, branching, review and outcome counts live in a Rust engine compiled to WebAssembly. The panel, Rovo, MCP and the local demo all use it.
- **Your own Jira permissions.** The app asks for two scopes, `read:jira-work` and `storage:app`. It reads Jira as you, so you can't use it to reach a ticket or project you can't already see.
- **Project admins review.** A Jira admin who isn't also an admin of that project doesn't get the review buttons.
- **No overwritten changes.** Every save is a new record. If two people save at once, the second is asked to refresh.
- **No outside servers.** The app stores its data in Forge storage and makes no calls to servers of ours.

| Folder | Contents |
| --- | --- |
| `engine/` | Rust engine |
| `pages/`, `styles/` | Panel interface |
| `src/` | Forge functions, and the tools shared by Rovo and MCP |
| `rovo/` | Instructions for the Rovo agent |
| `tools/`, `test/` | Build scripts, local demo server and tests |
| `manifest.yml` | Forge modules, tools and permissions |

## Run it locally

The local demo uses made-up tickets and needs no Jira account. You need Node.js 22 or later and [Rust](https://rustup.rs).

```bash
npm ci
rustup target add wasm32-unknown-unknown
npm run build:demo
npm start
```

Open http://127.0.0.1:3000. Use the **Role** menu to switch between responder and reviewer. This server is only for the demo: it has no real sign-in, so don't host it publicly. Rovo and MCP aren't part of the local demo.

Run the tests after building:

```bash
npm test
npm run typecheck
CHROMIUM_PATH=/path/to/chrome npm run test:browser
```

## Deploy your own copy

You need the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), signed in to your own Atlassian account. Do the local setup above first, then run:

```bash
forge register "Hindsight"
npm run build:forge
forge lint
forge deploy
forge install
```

`forge register` replaces the app ID in `manifest.yml` with your own. Your MCP address ends with that new ID.

## Good to know

- **Matching is simple on purpose.** One matching word is enough to suggest a playbook, and those with more matches come first. The panel doesn't use AI to match.
- **Playbooks need a refresh.** After 90 days without an approved change, a playbook is marked **Review overdue** and is no longer suggested.
- **Outcomes are self-reported.** With fewer than five reports, treat the numbers as a hint.
- **Hindsight never runs anything on your systems.** It only shows steps for a person to follow.
- **Approved playbooks are visible to everyone who can see the project's tickets.** Keep customer details and secrets out of them.
- **There is a size limit.** Each project can hold up to 300 saved changes or about 200 KB of data. At the limit the app stops saving instead of deleting history.

[install]: https://developer.atlassian.com/console/install/a9a9a507-3d4f-42ae-a002-3675e05a310a?signature=AYABeBTDa1mRBnhaXt50PdDUPQgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAANUevKkU7rJiDfzGpZeuX7%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJp3%2BVo8G3bVW6h9IR9UU86hw%2FKz1cUzhprDGGj1JVN%2BhYFclplaVeE5S8cCt7n4ccuqHiMRMmUq3uC7rufmb56xes%3D&product=jira
