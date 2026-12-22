<img src="public/hindsight-logo.svg" alt="Hindsight logo" width="72">

# Hindsight

**Playbooks that learn from every ticket.** A Jira app for software teams, built on Atlassian Forge.

While interning, we noticed that similar problems kept coming back on on-call tickets. Someone had usually solved them already, but the fix was buried in the comments of an old ticket.

Hindsight turns that fix into a short playbook and shows it on the next similar ticket. If it doesn't help, the engineer adds what was different, a reviewer approves it, and the next person gets the better version.

**[Watch the 3-minute demo](https://youtu.be/6-TbmqIyy6s)** · **[Install Hindsight on your Jira site][install]** · [Privacy policy](https://gist.github.com/yashenv/15a8565eafb9aeb8de2e4fd7e4fc4546)

## What it does

- **Suggests playbooks** on a ticket and shows which words matched.
- **Guides you one step at a time,** then asks whether it helped.
- **Grows from real tickets.** A correction adds a new check and keeps the steps that were already there.
- **Keeps people in charge.** Nothing is published until someone approves it.
- **Works outside the panel,** in Rovo and in coding tools over MCP, even before a ticket exists.

## Try it in Jira

Use a test project where you're a project admin, with no Hindsight playbooks in it yet.

1. **Set up.** [Install Hindsight][install], create a ticket called `Photo export stuck at 0%` and open the Hindsight panel on it.
2. **Turn on demo mode.** In the panel, open **Playbooks** and select **Load fictional demo playbooks**. This adds sample playbooks and turns demo mode on.
3. **Follow the playbook.** Go back to **This ticket**, select **Open playbook**, then **Start on this ticket**. Record **Didn't help**.
4. **Improve it.** Select **Propose a correction**, add a yes/no question, the step that worked and why, then send it for review. Open **Review** and select **Approve and publish**.
5. **See what changed.** Create another ticket called `Export stuck after a deploy`. The same playbook now starts with your question.

### What is demo mode?

Normally, someone else has to approve your change. Demo mode lets you approve your own, so one person can try everything.

- **Turn it on:** select **Load fictional demo playbooks**. There's no separate switch. The button only shows to project admins, while the project has no playbooks. If a proposal has already been sent for review, use a new project.
- **Check it's on:** **Review** says "Demo mode is on."
- **Turn it off:** select **Turn off demo mode** in **Review**. You can't turn it back on in that project.

## How playbooks branch

**You only write the side you saw.** A new playbook can be just one step. A correction adds a yes/no question in front of the step that didn't help: "Yes" leads to your new step, and "No" keeps the old one.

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

**2. Connect your tool** to this address, using HTTP transport. It's the same for everyone:

```text
https://mcp.atlassian.com/forge/a9a9a507-3d4f-42ae-a002-3675e05a310a
```

In Claude Code:

```bash
claude mcp add --transport http hindsight https://mcp.atlassian.com/forge/a9a9a507-3d4f-42ae-a002-3675e05a310a
```

Then run `/mcp`, choose **hindsight**, sign in with your Atlassian account and pick your site. You only see what your Jira account already allows.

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
  P["Jira panel<br>Next.js, React"] --> F
  R["Rovo agent"] --> F
  M["Coding tools over MCP"] --> F
  F["Forge functions<br>check Jira permissions"] --> E["Rust engine<br>WebAssembly"]
  F --> K[("Forge storage")]
```

The Rust engine decides what matches, how playbooks branch and who can approve. The panel, Rovo and MCP all use it, so the rules are the same everywhere. The app keeps its data in Forge storage and makes no calls to servers of ours.

## Good to know

- Hindsight only shows steps. It never runs anything on your systems.
- One matching word is enough to suggest a playbook. The panel doesn't use AI to match.
- A playbook stops being suggested after 90 days without an approved change.
- Everyone who can see the project's tickets can see its approved playbooks, so keep secrets and customer details out.
- Each project can hold up to 300 saved changes or about 200 KB of data.

[install]: https://developer.atlassian.com/console/install/a9a9a507-3d4f-42ae-a002-3675e05a310a?signature=AYABeBTDa1mRBnhaXt50PdDUPQgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAANUevKkU7rJiDfzGpZeuX7%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJp3%2BVo8G3bVW6h9IR9UU86hw%2FKz1cUzhprDGGj1JVN%2BhYFclplaVeE5S8cCt7n4ccuqHiMRMmUq3uC7rufmb56xes%3D&product=jira
