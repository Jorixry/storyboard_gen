# AI Agent Handoff

[ITER-04 / G2 · 2026-12-28](reviews/2026-12-28-g2/README.md) supersedes the historical review queue. KAY YAN approved reaction v2 and confirmed all eight L4 entries. Medium v5 is an engineering proposal awaiting written review. The shared mannequin is unchanged. Keep both medium archives under `content/legacy-import`. The v3 file restores v2/v3 shots under D035 and the v4 file restores v4 only. Neither belongs in the preset list. The G3 trial remains external.

## Maintenance and acceptance

Use the [ITER-10 maintenance workflow](WORKFLOWS.md#gardener-review) for repository cleanup and verification. The [iteration plan](ITERATION_2026_10_PLAN.md) records the completed work. Review [open questions](OPEN_QUESTIONS.md) for external decisions. Prompt 9 remains the separate real-user study.

The [September and October handoff archive](archive/AI_AGENT_HANDOFF_2026-10.md) preserves acceptance results, branch reconciliation and old prompts. The [December 8 audit](reviews/2026-12-08-maintenance-audit.md) and [closeout ledger](reviews/2026-12-08-session-followup.md) cover ZIP and asset consistency. Keep the collaborator branch for reference. Paid calls still require the developer’s explicit authorization for each call.

## Roles

### zcode / OpenCode / GLM

Primary implementation writer. Execute one prompt from `docs/CODEX_PROMPTS.md` at a time, modify only the declared files, and return commands/results with the diff.

Use `zai/glm-5.3` with `high` for bounded implementation by default. In earlier work, `max` was useful for read-only architecture/audit reasoning but repeatedly stalled during tool-driven file editing; `high` completed structured implementation output more reliably. Use `max` for a difficult read-only design review, not by default for routine writes. Model effort never substitutes for tests.

### Codex acceptance task

Independent reviewer and release gate. Do not merely accept the implementer's summary. Inspect the actual diff, rerun checks, test negative cases, inspect browser/visual output and compare behavior with the required docs. Fix code only when the user explicitly assigns implementation; otherwise return findings and a pass/fail decision.

### Developer/user

Owns task ordering, credentials, provider spend, conflict resolution and final acceptance. Keeps one writer active per worktree and decides when an accepted packet is committed.

### Project initiator/director

Owns Director knowledge decisions and professional approval. Required next answers are listed in `docs/OPEN_QUESTIONS.md`. Only the Director can advance templates to `approved`.

## Safe context sent to zcode

For each task, send only the minimum allowlist:

- `AGENTS.md`;
- required documents named by that prompt, including the integration and two-week plans when relevant;
- `content/schema/`, relevant templates/rules/adapters and runtime reference images;
- relevant source, configuration and tests created by earlier accepted prompts;
- the exact task prompt and latest acceptance findings.

Never send or read for transmission:

- `.env*`, credentials, tokens or shell history;
- `.git/` configuration or object data;
- `aigc_project.rar`, its bundled virtual environments or ignored staging directories;
- unrelated personal files, editor state or raw handoff material not needed for the current task.

If a future provider task requires a credential, the human configures it locally/server-side. Do not paste the value into a prompt, log, fixture or chat.

## One-packet protocol

1. Create or select one clean branch/worktree from the last accepted baseline.
2. Read `AGENTS.md` and the prompt-specific documents.
3. State the implementation-plan task, expected changed files and MVP-boundary check.
4. Give zcode one bounded prompt; do not combine Prompt 1–8 into a single run.
5. Require zcode to run local deterministic checks and provide its actual diff.
6. Give the same commit/diff to the Codex acceptance task.
7. Codex checks implementation, negative tests, browser/visual evidence and documentation consistency.
8. If rejected, return only concrete findings to the same implementation task; do not start the next packet.
9. When accepted, record evidence and commit before moving on.

Do not have zcode and Codex edit the same working directory concurrently. Review can run in parallel only on an immutable commit or separate worktree.

## Required handoff record after every packet

Record in the task summary or a dated project note:

- prompt number and commit/branch;
- files changed;
- commands run and pass/fail/skip counts;
- visual artifacts inspected;
- adapter/provider calls made and cost (normally zero);
- open questions or Director decisions created;
- acceptance verdict and reviewer.
