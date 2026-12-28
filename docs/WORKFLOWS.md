# Product and Team Workflows

## Current creator workflow (D036–D047)

Home → create (name/aspect/scene description) → empty-room editor → choose/create cast → optional template → top-view/camera refinement → render version → save selected version to board → reorder/edit/replace/delete → export selected shots/group/all as white-model images and Seedance prompts. Save/open `.sbproj` for portability. Replace only overwrites on save; cancel preserves the old shot. Nine-cell groups derive from shot order. Enhanced-frame and movement-preview steps in the historical workflow below no longer belong to the creator target.

The [iteration plan](ITERATION_2026_10_PLAN.md) records engineering delivery. Follow the [director handoff](DIRECTOR_HANDOFF_GUIDE.md) for content decisions and D035 exceptions. Record the [G3 trial](reviews/2026-10-25-g3-trial-guide.md) separately from Prompt 9 user validation.

## Gardener review

Use ITER-10 / P11E after a batch of changes or when the same correction comes up again. Keep one writer per worktree.

1. Run `npm run garden` at the repository root. It reports Git status, worktrees, a **dry run** of stale registration pruning, recent commits and whitespace errors. Check untracked work and inspect relevant diffs, PR feedback and dated reviews before choosing a change.
2. Find two instances of the same mistake. Reproduce one and save the failure. Prefer one shared implementation or a narrower type. If the error can still recur, add a lint diagnostic that names the fix or a test for visible behavior. Use instructions for decisions that need judgment.
3. Check the same example before and after the change. Run the relevant checks below, then `npm run verify` for integrated acceptance. Leave `WRITE_EVIDENCE` unset. Inspect any changed screenshots and keep approval decisions with the director.
4. Hand off the diff, failure and passing evidence, skips, costs and outstanding decisions for [independent review](AI_AGENT_HANDOFF.md). Update the current entry once and link dated evidence. Move superseded working notes out of the active handoff.

| What changed | Focused check | Evidence to inspect |
| --- | --- | --- |
| Templates, presets or import history | `npm run validate:content` and `npm test -- template-loading shot-template-validation storyboard-board` | Validation failures, approval boundary and old version recovery |
| Creator, storage or exports | `npm run build` then `npm run test:e2e -- creator-flow storyboard-persistence` | Render selection, downloaded files, reopen and failed save |
| Legacy exports or D035 migration | `npm run build` then `npm run test:e2e -- studio raw-export full-export format-migration-evidence` | Visual baselines, manifest and pixel comparison |
| Documentation or archival | `npm test -- documentation` | Reading-list paths and relative Markdown file links |

For cleanup, compare each candidate with its owner and consumers. Rebuild caches only after checking for active tools. Compare duplicates by relative path and hash. Move unique local evidence to the [local archive](PROJECT_STRUCTURE.md). Check resolved paths, links, nested repositories and tracked files before a move or removal. Inspect a missing worktree’s index and commit reachability before pruning its registration. Keep current deliveries, personal files, source receipts, approvals, import fixtures and the quarantined prototype.

## Historical workflows

## 1. End-user workflow

### A. Choose

1. Open the visual shot library.
2. Filter or browse two-person-dialogue examples.
3. Compare reference image, narrative purpose and emotional effect.
4. Select one example.

### B. Adjust simply

1. Use plain-language controls such as closer/farther and emphasize A/B.
2. Select aspect ratio and focal feel.
3. Select a basic camera movement and amount.
4. See the camera-view preview update immediately.

### C. Refine optionally

1. Open the 3D director stage.
2. Switch between director view and camera view.
3. Adjust camera or character transforms within safe ranges.
4. Observe continuity and composition warnings.
5. Set start and end camera poses.

### D. Produce inputs

1. Preview the movement tween.
2. Render raw composition and movement start/end images.
3. Optionally upload 2D character/style references.
4. Explicitly request an enhanced first frame.
5. Compile generic and target-model prompts.
6. Download the complete input package.

### E. Use externally

1. User opens the chosen external video platform.
2. User supplies the exported first frame/reference images and prompt.
3. User records attempts, time and whether the result was acceptable during validation.

## 2. Director-content authoring workflow

1. Developer sends the complete `handoff/director/` packet.
2. Director copies the blank CSV, fills three initial templates and returns it with reference images and rights notes.
3. Developer checks completeness and scope without judging professional correctness.
4. Developer maps natural-language camera/blocking descriptions to explicit 3D coordinates and typed semantics.
5. Content compiler converts the engineering mapping to template YAML.
6. Schema validation reports missing or invalid fields.
7. Application renders camera/director previews plus movement start/end frames.
8. Director reviews visual geometry, plain-language labels and acceptance rules.
9. Corrections are made to structured fields, not patched into final prompt prose.
10. Director approves a named template ID/version in writing; only then is `reviewStatus` changed to `approved`.
11. Build includes the approved version and preserves older versions for reproducibility.

## 3. Prompt compilation workflow

1. Normalize `ShotState` into model-independent semantics.
2. Apply deterministic composition and continuity rules.
3. Render a generic prompt for human inspection.
4. Select one versioned provider adapter.
5. Map semantics to provider-preferred phrasing and supported input types.
6. Optionally ask an LLM for constrained polishing using structured output.
7. Compare the polished result with immutable geometry/movement facts.
8. Reject or repair any prompt that changes those facts.
9. Export prompt text with adapter name and version.

## 4. Model technical-spike workflow

1. Choose 2-3 image-generation candidates with reference-image or image-to-image support.
2. Use the same 3D composition fixture and reference assets for each.
3. Evaluate composition preservation, character/reference following, latency, cost and API reliability.
4. Choose one image adapter for the MVP.
5. Interview/test the target short-drama operators' actual external video platforms.
6. Select one video model/version for the first prompt adapter.
7. Verify whether it benefits from start/end images, first-frame input, reference video or text-only movement.
8. Record findings in a dated architecture decision record before implementation.

## 5. Validation workflow

For each of 3-5 users:

1. Select a real two-person-dialogue shot task.
2. Capture baseline workflow, attempts, time and approximate generation cost.
3. Run the same or comparable task with the MVP.
4. Record which exported artifacts were actually used.
5. Record attempts, time and result acceptance.
6. Ask what blocked completion, not whether the user “liked” the tool.
7. Identify any repeated demand for general-purpose 3D functionality.

Aggregate:

- median and mean time-to-acceptable-result;
- paid generation attempts;
- completion without developer assistance;
- reuse intent on a named real project;
- repeated blockers and template gaps.
