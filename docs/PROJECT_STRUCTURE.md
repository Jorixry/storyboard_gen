# Project Structure and Module Boundaries

## Top-level map

```text
AGENTS.md                  Codex scope and implementation rules
README.md                  Human entry point
docs/                      Product, architecture, plans and prompts
docs/archive/              Superseded plans, early handoffs and completed checklists
docs/references/           Original submissions and collaboration receipts
handoff/director/          Shareable intake form, example and instructions
content/                   Director-authored runtime knowledge
public/reference-images/   Reference images available to the application
scripts/                   Content compilation and validation
src/domain/                Framework-independent canonical types/rules
src/content/               Compiled-content loader
src/features/              User-facing vertical features
src/adapters/              External image and prompt-provider boundaries
src/state/                 Canonical shot-state store
src/app/api/               Server-side adapter routes (enhanced-frame)
tests/                     Deterministic fixtures, unit and browser tests
.env.example               Documented names of server-side settings (no secrets)
```

Use the [director packet](../handoff/director/README.md) for new submissions. The [September archive](references/2026-09-06-director/README.md) preserves the two original returns. Runtime templates and their review status live under `content/`.

`aigc_project.rar` and `tmp/` are ignored local review inputs. Neither is a runtime, build, test or content dependency. A future checkout must be able to build without them.

Use `tmp/review/` for disposable runs and `tmp/delivery-<date>/` for current local packages. Unique local logs, screenshots and scripts can move to `tmp/archive/<date>/` after checking their consumers. Keep a relative-path and hash manifest there. This ignored folder stays on this machine. Keep durable evidence in the [documented review and approval paths](README.md). See [cleanup checks](WORKFLOWS.md#gardener-review).

### October iteration additions (2026-10-25)

```text
content/composites/                 composite presets (D046), shot-composite.schema.json
content/templates/composition/      format-2 templates with individual review status
content/legacy-import/              older template versions for session import
src/app/board/, src/app/edit/       creator board and shot editor routes
src/app/dev/studio/                 legacy v1 studio (Raw / full export, movement, enhanced frame behind ?enhanced=1)
src/app/dev/template-preview/       G2 preview harness
src/app/dev/migration-evidence/     D035 capture harness
src/features/storyboard-editor/     TopView, ShotEditor, AssetImage
src/features/storyboard-board/      BoardView (groups, reorder, roster)
src/features/creator-export/        creator ZIP builder, ExportPanel, montage/download helpers
src/features/storyboard-file/       .sbproj
tests/fixtures/legacy-templates/    byte copies of the last format-1 templates (migration evidence)
docs/reviews/                       review requests and generated review packages
docs/approvals/evidence/            generated approval evidence
```

## Dependency direction

```text
content files
    -> content loader
        -> domain
            -> state
                -> features/UI

domain
    -> prompt adapter interfaces
    -> image adapter interfaces

features/UI must not define domain truth
provider adapters must not mutate canonical state
```

## Feature responsibilities

### `shot-library`

- Display approved template cards.
- Explain purpose in plain language.
- Load a template as a new shot state.

### `simple-controls`

- Convert novice-friendly choices into typed domain commands.
- Never append prompt strings directly.
- Enforce template safe ranges.

### `director-stage`

- Project the canonical state into Three.js objects.
- Support director and camera views.
- Write constrained transforms back to canonical state.

### `movement-preview`

- Maintain one start and one end camera pose.
- Preview deterministic interpolation.
- Capture start/end camera-view images.

### `enhanced-frame`

- Optional enhanced first frame (Prompt 7B1): collapsed-by-default explicit action.
- Capture the raw guide frame (current pose) through the raw-export readiness gate.
- Compile the deterministic generic prompt (Prompt 6 pipeline) from the same frozen state.
- POST to the server-side `/api/enhanced-frame` route; exactly one adapter active per D027 (deterministic mock by default until Prompt 7B2).
- Failure is a local, retryable message; raw export is never blocked.

### `prompt-compiler`

- Normalize state into semantic facts.
- Apply director rules.
- Produce generic and target-model prompts.
- Report unsupported or conflicting facts.

### `export-package`

- Collect artifacts from the same shot state.
- Include IDs, template/schema/adapter versions and timestamps.
- Create a deterministic archive layout.

## Files that must remain human-editable

- `docs/DECISIONS.md`
- `docs/OPEN_QUESTIONS.md`
- `content/intake/*.csv`
- `content/templates/**/*.yaml`
- `content/rules/*.yaml`
- `content/adapters/*.yaml`

Generated TypeScript or JSON derived from content must not be edited manually.
