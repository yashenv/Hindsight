# Hindsight • Next.js + Rust

**Turn hindsight into the next responder's first check.** Formerly "Memory Box."

A Jira-friendly playbook: capture the guidance that worked, practice it, and let a second responder review corrections. Both the local demo and the Forge app call the same Rust engine. There is no dependency on an external API or hosting provider.

## Try it

This ZIP already includes the compiled Rust WebAssembly engine and the built Next.js demo. With Node.js 22+:

```bash
npm start
```

Visit **http://127.0.0.1:3000**. No npm dependency install, Rust compiler, or Jira sign-in is needed for this prebuilt demo. If you rebuild, see below. The demo binds only to localhost, saves fictional state to `.demo-state.json`, and has a reset button. The demo role switcher is not production authentication.

1. On OPS-31, open the export playbook, start live guidance, record **Didn’t help**, and propose a correction. Try **Is the worker picking up jobs?**, **No jobs are being picked up** (keep the original step), and **Jobs are being picked up** (inspect individual job errors first). Explain why the original step did not help.
2. Open **Review** and change the demo role to **Reviewer**. Approve and publish. Switch back to **Responder**, then open **OPS-32**. The same playbook now starts with the new check.
3. Walk the new branch and record an outcome. Try **Playbooks → Practise this playbook** to confirm that practice uses the correction but does not enter the live metrics. OPS-33 is a deliberate no-match.

## Stack and layout

| Layer | Implementation |
| --- | --- |
| Frontend | Next.js Pages Router, React, TypeScript, CSS; static export for embedding in a Jira issue panel |
| Backend logic | Rust: command validation, matching, revision rules, practice, outcomes, and metrics |
| Local transport/storage | Small localhost HTTP adapter and local JSON file; the adapter invokes compiled Rust |
| Forge transport/storage | A thin JS resolver verifies current Jira issue access and reviewer permissions, then invokes the same Rust engine; storage uses Forge KVS with conditional writes |

The engine is under `engine/`, the Next UI is in `pages/`, Forge wiring is in `src/index.js`, and the Node/Wasm bridge is `src/engine.cjs`. `demo-out/` is the self-contained local UI; `out/` is the separately built Forge UI. Do not deploy the localhost demo server as a public service. Its identities and tickets are fictional.

## Rebuild and test

Requires Node 22+, current stable Rust, and the WebAssembly target:

```bash
npm ci
rustup target add wasm32-unknown-unknown
npm run build:demo
npm test
npm run typecheck
CHROMIUM_PATH=/path/to/chromium npm run test:browser
npm run build:forge
```

The generated `src/engine-bytes.cjs` embeds the Wasm program so the Forge backend does not load an executable from an external service. A source rebuild replaces it. If port 3000 is busy, set `PORT` and open that port on localhost.

## Install on an approved Jira Cloud test site

No app was registered, deployed, or published. A clean install and a two-account test are still required.

1. Use the latest Forge CLI, log in with your own account, and run `forge register "Hindsight"` in this directory. This adds your app ID to the manifest. Don't paste credentials into chat or the project.
2. Run `npm ci`, `npm run build:forge`, `forge lint`, and `forge deploy`. For a separate site, try [`forge install --demo-site`](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/). Avoid company production Jira for prototype testing.
3. Add two fictional tickets with “Photo export jobs stuck at 0%” and one unrelated ticket. A reviewer with Jira project-admin permissions can load synthetic playbooks from **Playbooks** on a fresh installation. Loading them turns on **demo mode**: a project admin can approve their own correction (marked "demo self-review"), so one person can walk the whole loop. **Review → Turn off demo mode** restores the second-reviewer rule. With demo mode off and distinct test accounts, verify that a responder can propose but not approve, a second reviewer can publish, and the new branch appears on the next issue. Verify practice does not change live counts, and the unrelated issue abstains.
4. If submitting to Codegeist, [deploy to Forge production and enable external Sharing](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) to generate the judge install link. Show the flow using synthetic data.

## Interpretation and limits

Matching is deliberately deterministic: all of a card's signal words or phrases must appear in the issue summary and labels. The prototype is not an incident remediation runner. It treats stale playbooks as no match, preserves past evidence against its original version, and reports measurements per version. **Median guided time** is start-to-reported-mitigation time only. It is not overall incident resolution time. Outcomes are self-reported, and the UI includes coverage counts, applicability, separate practice totals, and a small-sample warning.

This app stores project-level guidance. Share only wording safe for the entire participating Jira project. It does not ingest raw comments, attachments, or credentials. The resolver checks issue access and verifies source visibility; reviewers still need to vet anything they publish. The immutable Forge storage approach has a small prototype limit and intentionally stops instead of overwriting history.
