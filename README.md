# Storyboard Director MVP

A desktop web tool that helps AIGC video creators turn visual intent into professional, structured inputs for external video-generation models.

Create a storyboard, place up to three named standing roles and a camera in a top-view editor, and export white-model PNGs plus Seedance prompts. The MVP does not generate video.

## Current status

The October creator iteration (ITER-00–10) is implemented: ordered storyboards, five render versions per shot, IndexedDB persistence, portable `.sbproj` projects, and batch exports. Creator movement is static; legacy movement and enhanced-frame tools remain at `/dev/studio` (enhanced entry requires `?enhanced=1`).

The [December 28 review packet](docs/reviews/2026-12-28-g2/README.md) records the director’s December 15 approval of reaction close-up v2 and all eight L4 entries. G1 is confirmed. Seven of eight shot templates and the reverse-shot composite have director approval. Only medium two-shot v5 awaits G2 review. The [G3 director trial](docs/reviews/2026-10-25-g3-trial-guide.md) is pending.

See [open questions](docs/OPEN_QUESTIONS.md) for outstanding evidence, including real-user validation and provider effectiveness.

## Running locally

```bash
npm ci
npm run dev
```

The dev and production servers bind `127.0.0.1` only. Open `http://localhost:3000`.

Image-provider settings (D034): open `http://localhost:3000/settings` — available on localhost only — to select the active image provider, write API keys, choose a model and tune documented parameters. Values are stored server-side in the git-ignored `.local/provider-settings.json` and override `.env.local` (see `.env.example`). Keys are never sent back to the browser. Real providers bill per generation.

`npm run dev` compiles validated YAML on startup. After editing content, run `npm run compile:content` or restart the dev server. Unit tests read validated inputs directly.

## Maintenance and verification

- `npm run garden` gives a read-only Git overview, including a dry run of worktree pruning. Follow the [gardener review](docs/WORKFLOWS.md#gardener-review) to investigate recurring failures or archive files.
- `npm run verify` runs lint, formatting checks, unit tests, a validated production build, TypeScript and desktop Chrome tests without retries. Install Google Chrome and leave port 3100 free. Playwright starts its own loopback server with a mock provider and disposable settings.
- For a focused browser run, use `npm run build` followed by `npm run test:e2e -- creator-flow`. Keep `WRITE_EVIDENCE` unset during verification to preserve archived images.

The supplied `aigc_project.rar` is an audited Python proof of concept, not the product scaffold. It is intentionally ignored and must be selectively ported according to the integration review.

## Read first

- [Documentation index and historical records](docs/README.md)
- [Codex instructions](AGENTS.md)
- [Decision log](docs/DECISIONS.md)
- [Product specification](docs/PRODUCT_SPEC.md)
- [MVP scope](docs/MVP_SCOPE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Director knowledge pack](docs/DIRECTOR_KNOWLEDGE_PACK.md)
- [Director handoff guide](docs/DIRECTOR_HANDOFF_GUIDE.md)
- [Workflows](docs/WORKFLOWS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [AI agent handoff](docs/AI_AGENT_HANDOFF.md)

## Core workflow

```text
Create storyboard -> enter empty room -> add roles/camera
        -> optionally apply a template -> refine composition
        -> render/select versions -> arrange shots
        -> save .sbproj -> export white-model PNG + Seedance prompt
```

## Content ownership

The project initiator/director supplies and approves the director knowledge pack. Check each template’s `reviewStatus` and version before treating it as approved. The developer currently owns the development code. Legal and IP terms are outside the present technical-design scope.

Use the [director intake packet](handoff/director/README.md) for new submissions. The [September returns](docs/references/2026-09-06-director/README.md) are archived for reference.
