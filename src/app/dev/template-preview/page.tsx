"use client";

/**
 * P9C4 / G2 preview harness. Renders every content template (all review
 * statuses, clearly labeled) with one adult role per slot: the camera-view
 * white-model image through the export capture, plus the top view. Used to
 * assemble the director's 3D review package; it approves nothing.
 */
import { useCallback, useMemo, useState } from "react";

import { COMPILED_CONTENT_TEMPLATES } from "@/content/compiled-content";
import { applySlotPreset, contentTemplateToSlotPreset } from "@/domain/slot-preset";
import { createEmptyStoryboardShot, type StoryboardShotState } from "@/domain/storyboard-shot";
import { FrameCaptureStage } from "@/features/export-package/frame-capture";
import { AssetImage } from "@/features/storyboard-editor/AssetImage";
import { TopView } from "@/features/storyboard-editor/TopView";

declare global {
  interface Window {
    __PREVIEW_RESULTS__?: Record<string, { png: string; state: StoryboardShotState }>;
  }
}

const NAMES = ["角色1", "角色2", "角色3"];

function previewState(templateId: string): StoryboardShotState {
  const template = COMPILED_CONTENT_TEMPLATES.find((candidate) => candidate.id === templateId)!;
  const empty = createEmptyStoryboardShot({
    id: `preview-${template.id}`,
    aspectRatio: template.scene.aspectRatio,
    sceneDescription: "",
  });
  empty.cast = template.slots.map((_, index) => ({
    rosterId: `role-${index + 1}`,
    displayName: NAMES[index],
    heightClass: "adult" as const,
    position: [index * 2 - 2, 0, 3.8] as [number, number, number],
    facing: { mode: "free" as const, yawDeg: 0 },
    staged: false,
  }));
  return applySlotPreset(empty, contentTemplateToSlotPreset(template)).state;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export default function TemplatePreviewPage() {
  const templates = COMPILED_CONTENT_TEMPLATES;
  const states = useMemo(() => templates.map((template) => previewState(template.id)), [templates]);
  const [images, setImages] = useState<Record<string, Uint8Array>>({});
  const [error, setError] = useState("");
  const next = templates.find((template) => !images[template.id]);
  const nextState = next ? states[templates.indexOf(next)] : null;
  const onComplete = useCallback(
    (png: Uint8Array) => {
      if (!next || !nextState) return;
      window.__PREVIEW_RESULTS__ = {
        ...window.__PREVIEW_RESULTS__,
        [next.id]: { png: toBase64(png), state: nextState },
      };
      setImages((current) => ({ ...current, [next.id]: png }));
    },
    [next, nextState],
  );

  return (
    <main className="board-page">
      <h1>模板 3D 预览（工程页 · G2 评审材料）</h1>
      <p className="editor-note">
        每个模板按槽位放入成人假人。未批准模板标注“未经导演批准”；本页不改变任何批准状态。
      </p>
      <p data-testid="preview-status" data-done={next ? "false" : "true"}>
        {error ? `错误：${error}` : next ? `渲染中：${next.id}` : "全部渲染完成"}
      </p>
      <div className="preview-grid">
        {templates.map((template, index) => (
          <section key={template.id} className="home-card" data-testid={`preview-${template.id}`}>
            <h2>
              {template.display.nameZh} · {template.id}@v{template.version} ·{" "}
              {template.reviewStatus === "approved" ? "已批准" : "未经导演批准"}
            </h2>
            <div className="preview-pair">
              {images[template.id] ? (
                <AssetImage bytes={images[template.id]} alt={`${template.id} 相机画面`} />
              ) : (
                <span className="board-empty">渲染中…</span>
              )}
              <div data-testid={`preview-topview-${template.id}`}>
                <TopView
                  state={states[index]}
                  selection={null}
                  onSelect={() => undefined}
                  onCommand={() => undefined}
                />
              </div>
            </div>
            <p className="editor-note">
              {template.slots.length} 人 · {template.camera.focalLengthMm}mm ·{" "}
              {template.camera.shotSize}
            </p>
            <ul>
              {template.acceptance.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {nextState && !error && (
        <FrameCaptureStage
          key={nextState.id}
          state={nextState}
          onComplete={onComplete}
          onError={setError}
        />
      )}
    </main>
  );
}
