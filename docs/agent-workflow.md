# Agent workflow in Orca

This project is developed in Orca with supervised agents. Load the installed, version-matched guides with `orca skills get orca-cli` and `orca skills get orchestration` before acting; the recovery path in `orca skills get orchestration --reference references/recovery-and-cleanup.md` applies when a worker fails or stops.

## Roles

- **Codex coordinates.** It scopes the task, plans, researches with web/image tools, handles complex implementation, dispatches work and reports the exact head and checks.
- **OpenCode/Nebius implements routine work.** Its web tools stay disabled; it uses the repository, prepared instructions and approved local tooling only.
- **Codex reviews independently.** The reviewer must not be the implementing writer. It inspects the diff, tests and requirements, and reports findings at the exact head.

Reuse existing sign-ins and approved source/example paths. Do not relay routine worker questions to the human when the task supplies the answer, and never start helper workers unless the task asks for them.

## Worktree and writing rules

Use one Orca-managed worktree and one active writer per task. The writer confirms the branch, starting head and any prepared uncommitted files before editing, and leaves files outside its authorized scope alone. Keep logs, generated reports and local dependency output outside Git.

After dispatch, the coordinator ends its turn so Orca can deliver the worker's result. Workers ask, escalate or report completion through native Orca messages; they do not steer another agent through its terminal.

## Tests and delivery

Install locked dependencies with `npm ci --ignore-scripts` and the pinned browser with `npm exec --no -- playwright install chromium`. Run `./dev check --fast` during work and the full `./dev check` before delivery from the checkout or worktree root.

Use real Playwright assertions and behavioral tests. Do not weaken a required check or add fake tests to make a gate pass. Report failures and skipped checks explicitly with the exact commit and file scope; a failing required check means the task is not accepted.

The coordinator publishes the branch and opens the App-authored PR. An independent Codex reviewer may submit approval through the existing delegated GitHub owner identity; the coordinator merges only after required CI and independent review pass for the exact head. Keep branch protections. Deployment, cloud work, unrelated destructive actions, missing requirements and unavailable GitHub access remain separate decisions.

## Recovery

Recover on the same task, worktree and branch. Preserve pending changes and the recorded head; do not create a replacement worktree, reset the branch, force-push, or reset Orca coordination state to hide a failure.

With OpenCode 1.18.5, a message to a completed worker accepted input without a confirmed new turn. Start corrections with a fresh supervised worker in the same worktree once the previous assignment has settled. Give it a self-contained brief and launch with the project model configured in `opencode.json`. Use native `send` for messages to active workers.

Before replacing a worker, prove the predecessor stopped with `orca orchestration worker-list` and `worker-show`. Silence, a timeout, or unverifiable liveness does not prove exit. Retry a failed or stopped worker once on the same task and worktree with `worker-start --task <task-id> --retry-of <dispatch-id>`, then escalate to Codex. Follow the installed recovery guide for guarded stop, release or abandonment; only the explicit user may reopen a Task after the retry circuit breaker.

If a correction was accepted but its turn is unconfirmed, inspect that dispatch with `worker-show`. When authorized to cancel it, use `worker-stop --dispatch <dispatch-id>` and confirm it stopped before retrying the same task in the same worktree. Keep a single active writer and use the installed Orca commands for recovery.

## Mobile client

Orca Mobile is a companion for checking agents, reviewing changes and starting tasks away from the desk; it is not a second writer. A phone pairs to a running desktop Orca with `orca pair --mobile`. Pairing is LAN/tailnet-only unless Relay is enabled, and Relay needs a signed-in desktop app; a phone cannot create pairing offers.

The paired phone is a client of the same running Mac, not a second writer or separate execution host. Tasks, tests and merges execute on that Mac, which must stay awake and reachable for the phone to direct them under the same project rules: one active writer, required checks, independent review and branch protections.
