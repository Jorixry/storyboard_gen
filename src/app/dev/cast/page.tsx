"use client";

import { useState } from "react";
import { COMPILED_SHOT_TEMPLATES } from "@/content/compiled-content";
import { loadProductionTemplates } from "@/content/loader";
import { applySlotPreset, legacyTemplateToSlotPreset } from "@/domain/slot-preset";
import { COMPILED_ADAPTER_CONFIGS } from "@/content/compiled-content";
import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import {
  normalizeStoryboardShot,
  type StoryboardCompiledPrompt,
} from "@/adapters/video-prompts/storyboard";
import { compileStoryboardVideoPrompt } from "@/features/prompt-compiler/compile";
import { createEmptyStoryboardShot, type StoryboardShotState } from "@/domain/storyboard-shot";
import { DirectorStage, type DirectorStageView } from "@/features/rendering/DirectorStage";

function fixture(count: number): StoryboardShotState {
  const state = createEmptyStoryboardShot({
    id: "cast-render-fixture",
    aspectRatio: "16:9",
    sceneDescription: "工程验证房间",
  });
  state.cast = Array.from({ length: count }, (_, index) => ({
    rosterId: `role-${index + 1}`,
    displayName: `角色 ${index + 1}`,
    heightClass: index === 2 ? "child" : "adult",
    position: [index - 1, 0, 0],
    facing: { mode: "free", yawDeg: 0 },
    staged: false,
  }));
  return state;
}

/** Explicit engineering harness; not a production template or content approval. */
export default function CastRenderFixture() {
  const [state, setState] = useState(() => fixture(0));
  const [view, setView] = useState<DirectorStageView>("camera");
  const [warning, setWarning] = useState("");
  const [prompt, setPrompt] = useState<StoryboardCompiledPrompt | null>(null);
  const templates = loadProductionTemplates(COMPILED_SHOT_TEMPLATES);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  return (
    <main
      style={{
        width: "100%",
        maxWidth: "none",
        height: "100vh",
        margin: 0,
        padding: 16,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <h1>多角色渲染工程验证</h1>
      <p>测试夹具；儿童比例待导演评审。</p>
      <label>
        模板
        <select
          aria-label="模板"
          value={templateId}
          onChange={(event) => setTemplateId(event.target.value)}
        >
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.display.nameZh}
            </option>
          ))}
        </select>
      </label>
      <button
        onClick={() => {
          const template = templates.find((candidate) => candidate.id === templateId);
          if (!template) return;
          const result = applySlotPreset(state, legacyTemplateToSlotPreset(template));
          setState(result.state);
          setWarning(result.warnings.join(" "));
        }}
      >
        应用模板
      </button>
      {warning && <p role="status">{warning}</p>}
      <label>
        出场人数
        <select
          aria-label="出场人数"
          value={state.cast.length}
          onChange={(event) => setState(fixture(Number(event.target.value)))}
        >
          {[0, 1, 2, 3].map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
      </label>
      <label>
        视图
        <select
          aria-label="视图"
          value={view}
          onChange={(event) => setView(event.target.value as DirectorStageView)}
        >
          <option value="camera">相机</option>
          <option value="director">导演</option>
        </select>
      </label>
      <label>
        主观视角
        <select
          aria-label="主观视角"
          value={state.camera.viewpointRosterId ?? ""}
          onChange={(event) =>
            setState((current) => ({
              ...current,
              camera: { ...current.camera, viewpointRosterId: event.target.value || undefined },
            }))
          }
        >
          <option value="">普通相机</option>
          {state.cast.map((role) => (
            <option key={role.rosterId} value={role.rosterId}>
              {role.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        动作描述
        <input
          aria-label="动作描述"
          value={state.actionText}
          onChange={(event) =>
            setState((current) => ({ ...current, actionText: event.target.value }))
          }
        />
      </label>
      <button
        onClick={async () => {
          const config = COMPILED_ADAPTER_CONFIGS.find((item) => item.id === "seedance_video")!;
          setPrompt(
            await compileStoryboardVideoPrompt(state, new SeedanceVideoPromptAdapter(config)),
          );
        }}
      >
        编译 Seedance prompt
      </button>
      {prompt && (
        <details open>
          <summary>
            Prompt{" "}
            {prompt.source.stateFingerprint !== normalizeStoryboardShot(state).stateFingerprint
              ? "（已过期）"
              : "（当前状态）"}
          </summary>
          <pre
            data-testid="storyboard-prompt"
            style={{ maxHeight: 120, overflow: "auto", whiteSpace: "pre-wrap" }}
          >
            {prompt.prompt}
          </pre>
          <ul>
            {prompt.warnings.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </details>
      )}
      <DirectorStage shotState={state} view={view} />
    </main>
  );
}
