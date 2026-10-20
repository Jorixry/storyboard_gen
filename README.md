# Storyboard Director MVP

A desktop web tool that helps AIGC video creators turn visual intent into professional, structured inputs for external video-generation models.

The user selects an understandable 2D shot example, adjusts a constrained 3D scene, and exports a raw composition, an optional AI-enhanced first frame, camera/movement metadata and a model-adapted prompt. The MVP does not generate video.

## Current status

Prompts 1–8 are implemented and accepted (Prompt 8 export package merged into `main` on 2026-10-15). The application supports template selection, simple controls plus constrained 3D refinement, start/end movement preview, raw export, deterministic generic and Seedance-target prompt compilation, an optional enhanced first frame (mock by default; Seedream primary / Wan 2.7 backup, single-active per D027) and the full input package (manifest v4 with `template-diff.txt`).

Templates: `dialogue_ots_a_to_b@v3` and `dialogue_ots_b_to_a@v3` are director-`approved` (D031, 75mm). `dialogue_medium_two_shot@v2` (chest-up reframe, 35mm, D030) remains `engineering_ready` pending the director's 3D re-review and written approval.

Still open: live verification of the real providers (first fully delivered Seedream image and composition check, first Wan 2.7 call, Seedance account-level checks — paid calls need explicit developer authorization) and Prompt 9 target-user validation.

## Running locally

```bash
npm install
npm run dev
```

The dev and production servers bind `127.0.0.1` only. Open `http://localhost:3000`.

Image-provider settings (D034): open `http://localhost:3000/settings` — available on localhost only — to select the active image provider, write API keys, choose a model and tune documented parameters. Values are stored server-side in the git-ignored `.local/provider-settings.json` and override `.env.local` (see `.env.example`). Keys are never sent back to the browser. Real providers bill per generation.

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`.

The supplied `aigc_project.rar` is an audited Python proof of concept, not the product scaffold. It is intentionally ignored and must be selectively ported according to the integration review.

## Read first

- [Codex instructions](AGENTS.md)
- [Decision log](docs/DECISIONS.md)
- [Product specification](docs/PRODUCT_SPEC.md)
- [MVP scope](docs/MVP_SCOPE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Director knowledge pack](docs/DIRECTOR_KNOWLEDGE_PACK.md)
- [Director handoff guide](docs/DIRECTOR_HANDOFF_GUIDE.md)
- [Workflows](docs/WORKFLOWS.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Two-week execution plan](docs/TWO_WEEK_EXECUTION_PLAN.md)
- [External prototype integration review](docs/AIGC_PROJECT_INTEGRATION.md)
- [AI agent handoff](docs/AI_AGENT_HANDOFF.md)
- [Staged Codex prompts](docs/CODEX_PROMPTS.md)

## Core workflow

```text
Choose a 2D shot example
        -> apply its structured shot template
        -> make simple semantic adjustments
        -> optionally refine the 3D scene
        -> preview the start/end camera movement
        -> render raw guide images
        -> optionally generate an enhanced first frame
        -> compile a target-model prompt
        -> export the input package
```

## Content ownership

The project initiator/director supplies and approves the director knowledge pack. Current shot examples are engineering placeholders only. The developer currently owns the development code; legal/IP terms are outside the present technical-design scope.

The shareable intake packet for the project initiator is under [`handoff/director/`](handoff/director/README.md).
