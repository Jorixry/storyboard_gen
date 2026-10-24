# Director Handoff - Developer Checklist

The self-contained packet to send to the project initiator is `handoff/director/`.

## Send

1. `handoff/director/README.md`
2. `handoff/director/shot-template-intake.blank.csv`
3. `handoff/director/shot-template-intake.example.csv`
4. `handoff/director/reference-images/README.md`

Send the entire folder so relative instructions remain intact. Ask the director to rename a copy of the blank CSV to `shot-template-intake.csv` and return it together with the `reference-images/` folder.

## First review batch

Request exactly three templates first:

- medium two-shot;
- over-the-shoulder A to B;
- over-the-shoulder B to A.

Do not request 8-12 templates until the first three have completed the intake -> mapping -> 3D review loop.

## Developer review boundary

The developer checks completeness, file/format integrity, representability and scope. The developer does not approve directing correctness. Only the project initiator/director may approve professional content.

## Required review outputs

For each mapped template, return to the director:

- director-view screenshot;
- camera-view screenshot;
- movement start/end screenshots;
- structured-parameter summary;
- unmapped requirements and open questions;
- template ID and version proposed for approval.

Keep status at `engineering_ready` or `director_review` until written approval is received.

## Entering templates (content format 2, D048)

Salmon enters reviewed parameters as YAML under `content/templates/<group>/`:

- `formatVersion: 2`; `slots` numbered `slot_1..slot_n` (at most 3), each with `position: [x, 0, z]`, `rotationYDeg` and optionally `lookAtSlot: slot_k` or `role: viewer` (POV: camera at that role's eyes, role hidden in camera view).
- Semantic tokens refer to slots (`slot_1_primary`), never `character_a/b`.
- `movement` is optional and only for the legacy advanced export; creator shots are static.
- New entries stay `engineering_ready` until written approval. Run `npm run validate:content`; it also checks room footprint, 0.6 m separation and camera bounds.
- Composites (shot/reverse etc.) go to `content/composites/` and only list component template IDs.
- Generate the director preview package with `WRITE_EVIDENCE=1 npx playwright test tests/e2e/template-preview.spec.ts`.

## Pure format migration of already approved content

D035 adds a limited exception: existing written approval may carry forward across a pure format migration only when geometry values are unchanged and before/after white-model images are pixel-identical. Follow the [director confirmation and migration evidence checklist](approvals/2026-10-22-format-migration-confirmation.md). Any geometry-value change requires renewed 3D review and written approval. This does not approve previously unapproved templates or new behavior; the original approval's exclusions remain binding.

