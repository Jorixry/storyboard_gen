# MVP Scope and Acceptance

## Current scope and acceptance (2026-10-23)

D036–D047 and [ITER-00 through ITER-10](ITERATION_2026_10_PLAN.md) define the current target. The original sections below are historical and do not override these changes.

- Desktop Chrome; one room, 0–3 generic standing roles, adult/child height, one camera per shot.
- Storyboard, roster, ordered shots and derived nine-cell groups; direct empty-room creation; template presets with manual refinement.
- Top-view dragging, plain-language sliders, look-at/POV, collision/boundary constraints and non-blocking axis warning.
- Five complete render versions per shot; local IndexedDB and portable `.sbproj` with white-model assets.
- Creator export: white-model PNG + Seedance prompt, optional labels/state/diff/montage and batch selection. Legacy Raw/full export at `/dev`.
- Enhanced-frame UI and movement preview are excluded from creator MVP; retain code/legacy contracts. Static-only movement selector. High-angle template batch and movement-video units are later work.
- No accounts, backend database, cloud collaboration, video generation, mobile, model imports, skeletal posing or general-purpose scene editing.

Status 2026-10-25: every functional item above is implemented and covered by unit/browser tests (`creator-flow.spec.ts` walks the DoD path); the director trial (G3) and new-template approvals (G2) are still outstanding.

Functional DoD: without developer assistance, a new user creates a storyboard, places cast/camera, renders/selects versions, organizes more than nine shots, edits/replaces/deletes/reorders them, saves/reopens a portable project and exports coherent images/prompts from the selected frozen states. Invalid imports must preserve the current project; storage/export failures must be explicit. Validate this in Chrome and through unit/integration/browser/visual checks. New template approval and director trial remain external evidence gates; green tests do not satisfy them.

## Historical scope (superseded where noted above)

## In scope

### Shot library

- Visual gallery for professionally reviewed two-person-dialogue templates.
- Template details: intent, emotional effect, suitable use, reference image.
- Load a selected template into the canonical shot state.

### Simple adjustment layer

- Human-readable controls mapped to structured parameters.
- Camera distance/shot-size adjustment.
- Left/right subject emphasis.
- Focal-length presets.
- Character position and facing presets.
- Aspect ratio selection.
- Movement type plus start/end intensity or distance.

### 3D director stage

- One generic room.
- Two generic mannequins.
- One perspective camera with visible frustum in director view.
- Director view and camera view.
- Camera and character transform controls constrained to safe ranges.
- Start/end movement states and tween preview.

### Outputs

- Current raw camera-frame PNG.
- Movement start and end PNGs.
- Canonical `ShotState` JSON.
- Generic structured prompt.
- One provider-specific video prompt.
- Optional enhanced first frame through one image adapter.
- Downloadable export package.

### Quality and validation

- Content Schema validation at build/test time.
- Unit tests for state transforms, template loading and prompt compilation.
- Browser tests for the primary template-to-export path.
- Provider adapters mocked in default tests.
- Manual comparison with 3-5 target users.

## Explicitly out of scope

- Authentication, user profiles and cloud project storage.
- Team collaboration, comments, reviews and permissions.
- Pricing, checkout, credits and subscriptions.
- Mobile and touch-first editing.
- Arbitrary 3D asset import/export.
- Skeleton posing, facial animation or wardrobe.
- Lighting and material editing.
- Multi-keyframe animation timeline.
- AI video generation.
- Node-based workflows.
- Multiple production image/video providers. (Amended by D027, 2026-09-21: exactly two image adapters — Doubao-Seedream primary, Wan 2.7 backup — in a single-active server-side configuration; video providers remain single, and no automatic failover or multi-provider UI is added.)

## Functional definition of done

A new user can, without developer assistance:

1. select a professionally approved two-person-dialogue template;
2. make a simple composition adjustment;
3. optionally refine camera or character placement in 3D;
4. preview a start-to-end camera move;
5. render raw guide images;
6. generate or mock an enhanced first frame;
7. inspect the generic and target-model prompts;
8. download a coherent export package whose files share one `ShotState` ID.

## Validation definition of done

Initial target, subject to revision after baseline measurement:

- 3-5 target users complete the flow.
- At least 3 use the package in a real external video model.
- Mean time-to-acceptable-result or paid generation attempts improves by at least 30% relative to the user's baseline.
- At least 2 users want to use the tool on another real project.
- No repeated blocker requires turning the product into a general-purpose 3D editor.

