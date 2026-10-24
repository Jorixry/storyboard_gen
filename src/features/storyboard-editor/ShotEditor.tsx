"use client";

/**
 * Creator shot editor (P10B–P10D, D042–D047). Left: top-view floor plan.
 * Centre: live camera (or director) view. Right: plain-language controls,
 * template presets, text/style, render versions and save. Every edit goes
 * through a pure P10A command on the DRAFT entry; the board only changes on
 * "保存到分镜板".
 */
import { useCallback, useMemo, useState } from "react";
import { useStore } from "zustand/react";

import { SeedanceVideoPromptAdapter } from "@/adapters/video-prompts/seedance";
import {
  COMPILED_ADAPTER_CONFIGS,
  COMPILED_COMPOSITES,
  COMPILED_CONTENT_TEMPLATES,
} from "@/content/compiled-content";
import { loadDevelopmentTemplates, loadProductionTemplates } from "@/content/loader";
import { sha256Hex } from "@/domain/artifacts";
import {
  CAMERA_ANGLES,
  SHOT_SIZE_FRAMING,
  type CameraAngleId,
  type FramingShotSize,
} from "@/domain/framing";
import { applySlotPreset, contentTemplateToSlotPreset } from "@/domain/slot-preset";
import {
  addCastMember,
  applyFraming,
  axisCrossing,
  cameraAngles,
  detachTemplate,
  faceCamera,
  isModifiedFromTemplate,
  moveCamera,
  moveCastMember,
  removeCastMember,
  resetToTemplate,
  setAxis,
  setCameraAim,
  setCameraHeight,
  setCastLookAt,
  setCastYaw,
  setFocalLength,
  setPointOfView,
  setStyleTokens,
  setTextFields,
  templateDeviations,
  type CommandResult,
} from "@/domain/storyboard-commands";
import { STORYBOARD_CAMERA_BOUNDS } from "@/domain/storyboard-constraints";
import {
  renderVersionSchema,
  shotLabel,
  versionDiffersFromCurrent,
  type StoryboardEntry,
} from "@/domain/storyboard-project";
import { MAX_CAST, resolveCastYaw, type StoryboardShotState } from "@/domain/storyboard-shot";
import { FrameCaptureStage } from "@/features/export-package/frame-capture";
import { DirectorStage, type DirectorStageView } from "@/features/rendering/DirectorStage";
import { newId, storyboardStore } from "@/state/storyboard-store";

import { AssetImage } from "./AssetImage";
import { TopView, type Selection } from "./TopView";

export const STYLE_OPTIONS = [
  "写实电影感",
  "自然光",
  "夜景",
  "暖色调",
  "冷色调",
  "黑白",
  "动画风格",
];

const seedanceAdapter = new SeedanceVideoPromptAdapter(
  COMPILED_ADAPTER_CONFIGS.find((config) => config.id === "seedance_video")!,
);

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  testId: string;
}) {
  return (
    <label className="editor-slider">
      <span>
        {label} <output data-testid={`${testId}-value`}>{value.toFixed(step < 1 ? 2 : 0)}</output>
        {unit}
      </span>
      <input
        type="range"
        aria-label={label}
        data-testid={testId}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

interface PendingComposite {
  id: string;
  remaining: string[];
}

export function ShotEditor({
  onSaved,
  onCancel,
  devTemplates,
}: {
  onSaved: (shotId: string) => void;
  onCancel: () => void;
  devTemplates: boolean;
}) {
  const project = useStore(storyboardStore, (store) => store.project);
  const draft = useStore(storyboardStore, (store) => store.draft);
  const assets = useStore(storyboardStore, (store) => store.assets);
  const [selection, setSelection] = useState<Selection>(null);
  const [view, setView] = useState<DirectorStageView>("camera");
  const [showLabels, setShowLabels] = useState(true);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [capturing, setCapturing] = useState<StoryboardShotState | null>(null);
  const [composite, setComposite] = useState<PendingComposite | null>(null);
  const [newRole, setNewRole] = useState({ name: "", child: false });
  const [framing, setFraming] = useState<{ size: FramingShotSize; angle: CameraAngleId }>({
    size: "medium",
    angle: "eye_level",
  });
  const [saving, setSaving] = useState(false);

  const templates = useMemo(
    () =>
      devTemplates
        ? loadDevelopmentTemplates(COMPILED_CONTENT_TEMPLATES, {
            includeStatuses: ["approved", "engineering_ready"],
          })
        : loadProductionTemplates(COMPILED_CONTENT_TEMPLATES),
    [devTemplates],
  );
  const composites = useMemo(
    () =>
      devTemplates
        ? loadDevelopmentTemplates(COMPILED_COMPOSITES, {
            includeStatuses: ["approved", "engineering_ready"],
          })
        : loadProductionTemplates(COMPILED_COMPOSITES),
    [devTemplates],
  );

  const state = draft?.entry.state;

  const apply = useCallback((run: (current: StoryboardShotState) => CommandResult) => {
    const current = storyboardStore.getState().draft?.entry.state;
    if (!current) return;
    try {
      const result = run(current);
      storyboardStore.getState().updateDraftState(result.state);
      setWarnings(result.warnings);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  if (!project || !draft || !state) return null;
  const entry: StoryboardEntry = draft.entry;
  // Previous board shot with the same axis pair: the reference side for free compositions.
  const axisReference = (() => {
    if (!state.axisRoleIds) return undefined;
    const index = project.shots.findIndex((shot) => shot.state.id === state.id);
    const before = (index < 0 ? project.shots : project.shots.slice(0, index)).filter(
      (shot) => shot.state.id !== state.id,
    );
    for (const shot of [...before].reverse()) {
      const [a, b] = state.axisRoleIds.map((id) =>
        shot.state.cast.find((role) => role.rosterId === id),
      );
      if (a && b && shot.state.axisRoleIds) {
        return { a: a.position, b: b.position, cameraPosition: shot.state.camera.position };
      }
    }
    return undefined;
  })();
  const angles = cameraAngles(state);
  const selectedRole =
    selection?.kind === "role"
      ? state.cast.find((role) => role.rosterId === selection.rosterId)
      : undefined;
  const crossing = axisCrossing(state, axisReference);
  const modified = isModifiedFromTemplate(state);
  const availableRoles = project.roster.filter(
    (role) => !state.cast.some((member) => member.rosterId === role.id),
  );
  const boardIndex = project.shots.findIndex(
    (shot) => shot.state.id === (draft.mode === "replace" ? draft.targetShotId : state.id),
  );
  const title =
    draft.mode === "replace"
      ? `替换 ${shotLabel(boardIndex)}`
      : draft.mode === "edit"
        ? `编辑 ${shotLabel(boardIndex)}`
        : "新镜头";

  async function onCaptured(png: Uint8Array) {
    const frozen = capturing;
    setCapturing(null);
    if (!frozen) return;
    try {
      const prompt = await seedanceAdapter.compileStoryboard(frozen);
      const version = renderVersionSchema.parse({
        id: newId("ver"),
        createdAt: new Date().toISOString(),
        state: frozen,
        image: {
          assetId: newId("img"),
          sha256: await sha256Hex(png),
          width: project!.aspectRatio === "16:9" ? 1280 : 720,
          height: project!.aspectRatio === "16:9" ? 720 : 1280,
        },
        prompt,
      });
      storyboardStore.getState().addDraftVersion(version, png);
      setWarnings(prompt.warnings);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.includes("outdated")
          ? "渲染期间镜头被修改，本次渲染已作废，请重新渲染。"
          : `渲染失败：${caught instanceof Error ? caught.message : String(caught)}`,
      );
    }
  }

  function applyTemplate(value: string) {
    if (!value) return;
    const compositeTemplate = composites.find((candidate) => candidate.id === value);
    const templateId = compositeTemplate ? compositeTemplate.components[0] : value;
    const template = COMPILED_CONTENT_TEMPLATES.find((candidate) => candidate.id === templateId);
    if (!template) return;
    apply((current) => applySlotPreset(current, contentTemplateToSlotPreset(template)));
    setComposite(
      compositeTemplate
        ? { id: compositeTemplate.id, remaining: compositeTemplate.components.slice(1) }
        : null,
    );
  }

  async function save() {
    const store = storyboardStore.getState();
    const current = store.draft;
    if (!current) return;
    if (current.entry.state.cast.some((role) => role.staged) && !current.stagingReminded) {
      store.markStagingReminded();
      setWarnings(["有角色在后墙候场位，仍可能出现在画面中。确认无误请再次点击“保存到分镜板”。"]);
      return;
    }
    setSaving(true);
    try {
      const extra: StoryboardEntry[] = (composite?.remaining ?? []).flatMap((templateId) => {
        const template = COMPILED_CONTENT_TEMPLATES.find(
          (candidate) => candidate.id === templateId,
        );
        if (!template) return [];
        const base = { ...current.entry.state, id: newId("shot") };
        delete base.templateRef;
        return [
          {
            state: applySlotPreset(base, contentTemplateToSlotPreset(template)).state,
            versions: [],
          },
        ];
      });
      const id = await store.saveDraft(extra);
      onSaved(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="editor" data-testid="shot-editor">
      <header className="editor-header">
        <h1>
          {title} · {project.name}
        </h1>
        <span className="editor-badge">{project.aspectRatio}</span>
        {state.templateRef ? (
          <span className="editor-badge" data-testid="template-badge">
            模板 {state.templateRef.id}@v{state.templateRef.version} ·{" "}
            {state.templateRef.reviewStatus === "approved" ? "已批准" : "未经导演批准"}
            {modified && (
              <strong data-testid="modified-badge" className="editor-modified">
                {" "}
                · 已修改
              </strong>
            )}
          </span>
        ) : (
          <span className="editor-badge" data-testid="template-badge">
            自由摆镜
          </span>
        )}
        <div className="editor-header-actions">
          <button type="button" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            data-testid="save-shot"
            disabled={saving || capturing !== null}
            onClick={() => void save()}
          >
            保存到分镜板{composite ? `（共 ${composite.remaining.length + 1} 个镜头）` : ""}
          </button>
        </div>
      </header>

      <div className="editor-body">
        <section className="editor-topview">
          <h2>俯视图</h2>
          <TopView
            state={state}
            selection={selection}
            onSelect={setSelection}
            onCommand={(result) => {
              storyboardStore.getState().updateDraftState(result.state);
              setWarnings(result.warnings);
            }}
            axisReference={axisReference}
          />
          <p className="editor-hint">
            拖动圆点移动角色，拖动小圆调整朝向；拖动相机或取景点改变机位。
          </p>
        </section>

        <section className="editor-stage">
          <div className="director-stage-toggle-group" role="group" aria-label="视图">
            <button
              type="button"
              className="director-stage-toggle"
              aria-pressed={view === "camera"}
              onClick={() => setView("camera")}
            >
              相机画面
            </button>
            <button
              type="button"
              className="director-stage-toggle"
              aria-pressed={view === "director"}
              onClick={() => setView("director")}
            >
              场景总览
            </button>
            <label className="editor-inline">
              <input
                type="checkbox"
                checked={showLabels}
                onChange={(event) => setShowLabels(event.target.checked)}
              />
              名字标签（导出默认不带）
            </label>
          </div>
          <DirectorStage shotState={state} view={view} showLabels={showLabels} />
          {crossing.crossed && (
            <p className="editor-axis-warning" data-testid="axis-warning" role="status">
              越轴：相机跨过了所选两人的对话轴线（仅提示，不阻止）。
            </p>
          )}
          {(warnings.length > 0 || error) && (
            <div className="editor-messages" role="status" data-testid="editor-messages">
              {error && <p className="editor-error">{error}</p>}
              {warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}
          <VersionsStrip
            entry={entry}
            assets={assets}
            newAssets={draft.newAssets}
            capturing={capturing !== null}
            onRender={() => {
              setError("");
              setCapturing(structuredClone(state));
            }}
          />
        </section>

        <aside className="editor-panel">
          <details open>
            <summary>
              角色（{state.cast.length}/{MAX_CAST}）
            </summary>
            <div className="editor-row">
              <select
                aria-label="添加已有角色"
                data-testid="add-existing-role"
                value=""
                disabled={state.cast.length >= MAX_CAST || availableRoles.length === 0}
                onChange={(event) => {
                  const role = project.roster.find(
                    (candidate) => candidate.id === event.target.value,
                  );
                  if (role) apply((current) => addCastMember(current, role));
                }}
              >
                <option value="">添加角色表中的角色…</option>
                {availableRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.displayName}（{role.heightClass === "child" ? "儿童" : "成人"}）
                  </option>
                ))}
              </select>
            </div>
            <form
              className="editor-row"
              onSubmit={(event) => {
                event.preventDefault();
                const name = newRole.name.trim();
                if (!name) return;
                const role = {
                  id: newId("role"),
                  displayName: name,
                  heightClass: newRole.child ? ("child" as const) : ("adult" as const),
                };
                void storyboardStore
                  .getState()
                  .addRole(role)
                  .then(() => {
                    apply((current) => addCastMember(current, role));
                    setNewRole({ name: "", child: false });
                  })
                  .catch((caught: unknown) =>
                    setError(caught instanceof Error ? caught.message : String(caught)),
                  );
              }}
            >
              <input
                aria-label="新角色名字"
                placeholder="新角色名字"
                value={newRole.name}
                onChange={(event) => setNewRole({ ...newRole, name: event.target.value })}
              />
              <label className="editor-inline">
                <input
                  type="checkbox"
                  checked={newRole.child}
                  onChange={(event) => setNewRole({ ...newRole, child: event.target.checked })}
                />
                儿童
              </label>
              <button type="submit" disabled={state.cast.length >= MAX_CAST}>
                新建并加入
              </button>
            </form>
            <ul className="editor-cast-list">
              {state.cast.map((role) => (
                <li key={role.rosterId}>
                  <button
                    type="button"
                    className={selectedRole?.rosterId === role.rosterId ? "selected" : ""}
                    onClick={() => setSelection({ kind: "role", rosterId: role.rosterId })}
                  >
                    {role.displayName}
                    {role.staged ? "（候场）" : ""}
                  </button>
                </li>
              ))}
            </ul>
          </details>

          {selectedRole && (
            <section className="editor-card" data-testid="role-card">
              <h3>
                {selectedRole.displayName} ·{" "}
                {selectedRole.heightClass === "child" ? "儿童" : "成人"}
              </h3>
              <Slider
                label="左右位置"
                testId="role-x"
                value={selectedRole.position[0]}
                min={-2.7}
                max={2.7}
                step={0.05}
                unit=" m"
                onChange={(x) =>
                  apply((current) =>
                    moveCastMember(current, selectedRole.rosterId, [
                      x,
                      0,
                      selectedRole.position[2],
                    ]),
                  )
                }
              />
              <Slider
                label="前后位置"
                testId="role-z"
                value={selectedRole.position[2]}
                min={-2.2}
                max={4.2}
                step={0.05}
                unit=" m"
                onChange={(z) =>
                  apply((current) =>
                    moveCastMember(current, selectedRole.rosterId, [
                      selectedRole.position[0],
                      0,
                      z,
                    ]),
                  )
                }
              />
              <Slider
                label="朝向"
                testId="role-yaw"
                value={resolveCastYaw(selectedRole, state.cast)}
                min={-180}
                max={180}
                step={1}
                unit="°"
                onChange={(yaw) =>
                  apply((current) => setCastYaw(current, selectedRole.rosterId, yaw))
                }
              />
              <label className="editor-row">
                看向
                <select
                  aria-label="看向"
                  data-testid="role-look-at"
                  value={selectedRole.facing.mode === "lookAt" ? selectedRole.facing.rosterId : ""}
                  onChange={(event) =>
                    apply((current) =>
                      setCastLookAt(current, selectedRole.rosterId, event.target.value || null),
                    )
                  }
                >
                  <option value="">不跟随（自由朝向）</option>
                  {state.cast
                    .filter((role) => role.rosterId !== selectedRole.rosterId)
                    .map((role) => (
                      <option key={role.rosterId} value={role.rosterId}>
                        {role.displayName}
                      </option>
                    ))}
                </select>
              </label>
              <div className="editor-row">
                <button
                  type="button"
                  onClick={() => apply((current) => faceCamera(current, selectedRole.rosterId))}
                >
                  面向相机
                </button>
                <button
                  type="button"
                  data-testid="set-pov"
                  onClick={() =>
                    apply((current) =>
                      setPointOfView(
                        current,
                        current.camera.viewpointRosterId === selectedRole.rosterId
                          ? null
                          : selectedRole.rosterId,
                      ),
                    )
                  }
                >
                  {state.camera.viewpointRosterId === selectedRole.rosterId
                    ? "退出主观镜头"
                    : "设为主观镜头"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    apply((current) => removeCastMember(current, selectedRole.rosterId));
                    setSelection(null);
                  }}
                >
                  移出镜头
                </button>
              </div>
            </section>
          )}

          <details open>
            <summary>相机</summary>
            {state.camera.viewpointRosterId && (
              <p className="editor-note">主观镜头：相机在视点角色眼睛位置，随角色移动与朝向。</p>
            )}
            <Slider
              label="机位高度"
              testId="camera-height"
              value={angles.heightM}
              min={STORYBOARD_CAMERA_BOUNDS.y.min}
              max={STORYBOARD_CAMERA_BOUNDS.y.max}
              step={0.05}
              unit=" m"
              onChange={(height) => apply((current) => setCameraHeight(current, height))}
            />
            <Slider
              label="俯仰（正值仰拍）"
              testId="camera-pitch"
              value={angles.pitchDeg}
              min={-80}
              max={80}
              step={1}
              unit="°"
              onChange={(pitchDeg) => apply((current) => setCameraAim(current, { pitchDeg }))}
            />
            <Slider
              label="水平方向"
              testId="camera-yaw"
              value={angles.yawDeg}
              min={-180}
              max={180}
              step={1}
              unit="°"
              onChange={(yawDeg) => apply((current) => setCameraAim(current, { yawDeg }))}
            />
            <Slider
              label="焦段"
              testId="camera-focal"
              value={state.camera.focalLengthMm}
              min={12}
              max={200}
              step={1}
              unit=" mm"
              onChange={(focal) => apply((current) => setFocalLength(current, focal))}
            />
            <div className="editor-row">
              <button
                type="button"
                onClick={() => {
                  const p = state.camera.position;
                  apply((current) => moveCamera(current, [p[0], p[1], p[2] - 0.3]));
                }}
              >
                推近
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = state.camera.position;
                  apply((current) => moveCamera(current, [p[0], p[1], p[2] + 0.3]));
                }}
              >
                拉远
              </button>
            </div>
            <fieldset className="editor-fieldset">
              <legend>按景别取景（对准所选角色）</legend>
              <select
                aria-label="景别"
                data-testid="framing-size"
                value={framing.size}
                onChange={(event) =>
                  setFraming({ ...framing, size: event.target.value as FramingShotSize })
                }
              >
                {Object.entries(SHOT_SIZE_FRAMING).map(([id, value]) => (
                  <option key={id} value={id}>
                    {value.labelZh}
                  </option>
                ))}
              </select>
              <select
                aria-label="角度"
                data-testid="framing-angle"
                value={framing.angle}
                onChange={(event) =>
                  setFraming({ ...framing, angle: event.target.value as CameraAngleId })
                }
              >
                {Object.entries(CAMERA_ANGLES).map(([id, value]) => (
                  <option key={id} value={id}>
                    {value.labelZh}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="apply-framing"
                disabled={!selectedRole}
                onClick={() =>
                  selectedRole &&
                  apply((current) =>
                    applyFraming(current, {
                      rosterId: selectedRole.rosterId,
                      shotSize: framing.size,
                      angle: framing.angle,
                    }),
                  )
                }
              >
                取景
              </button>
              <p className="editor-note">景别与角度映射为工程默认值，待导演校准。</p>
            </fieldset>
            <label className="editor-row">
              运镜
              <select aria-label="运镜" value="static" disabled>
                <option value="static">固定机位</option>
              </select>
              <span className="editor-note">运镜单元在 MVP 之后提供</span>
            </label>
          </details>

          <details open>
            <summary>模板与轴线</summary>
            <label className="editor-row">
              套用模板
              <select
                aria-label="套用模板"
                data-testid="template-select"
                value=""
                onChange={(event) => applyTemplate(event.target.value)}
              >
                <option value="">选择模板预设…</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.display.nameZh}（{template.slots.length} 人
                    {template.reviewStatus === "approved" ? "" : "，未批准"}）
                  </option>
                ))}
                {composites.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.display.nameZh}（组合 {item.components.length} 镜
                    {item.reviewStatus === "approved" ? "" : "，未批准"}）
                  </option>
                ))}
              </select>
            </label>
            {templates.length === 0 && <p className="editor-note">暂无已批准模板。</p>}
            {composite && (
              <p className="editor-note" data-testid="composite-note">
                组合预设：保存时会再生成 {composite.remaining.length} 个按顺序排列的镜头。
              </p>
            )}
            {state.templateRef && (
              <div className="editor-row">
                <button
                  type="button"
                  data-testid="reset-template"
                  disabled={!modified}
                  onClick={() => apply((current) => resetToTemplate(current))}
                >
                  恢复模板默认
                </button>
                <button
                  type="button"
                  onClick={() => {
                    apply((current) => detachTemplate(current));
                    setComposite(null);
                  }}
                >
                  脱离模板
                </button>
              </div>
            )}
            {modified && (
              <details className="editor-deviations">
                <summary>与模板的差异（{templateDeviations(state).length}）</summary>
                <pre data-testid="template-deviations">{templateDeviations(state).join("\n")}</pre>
              </details>
            )}
            <label className="editor-row">
              对话轴线
              <select
                aria-label="对话轴线"
                data-testid="axis-select"
                value={state.axisRoleIds?.join("|") ?? ""}
                onChange={(event) =>
                  apply((current) =>
                    setAxis(
                      current,
                      event.target.value
                        ? (event.target.value.split("|") as [string, string])
                        : null,
                    ),
                  )
                }
              >
                <option value="">不显示轴线</option>
                {state.cast.flatMap((a, index) =>
                  state.cast.slice(index + 1).map((b) => (
                    <option
                      key={`${a.rosterId}|${b.rosterId}`}
                      value={`${a.rosterId}|${b.rosterId}`}
                    >
                      {a.displayName} — {b.displayName}
                    </option>
                  )),
                )}
              </select>
            </label>
          </details>

          <details open>
            <summary>画面描述</summary>
            <label className="editor-col">
              场景标签
              <input
                aria-label="场景标签"
                data-testid="scene-tag"
                value={state.sceneTag}
                onChange={(event) =>
                  apply((current) => setTextFields(current, { sceneTag: event.target.value }))
                }
              />
            </label>
            <label className="editor-col">
              动作描述
              <textarea
                aria-label="动作描述"
                data-testid="action-text"
                rows={3}
                value={state.actionText}
                onChange={(event) =>
                  apply((current) => setTextFields(current, { actionText: event.target.value }))
                }
              />
            </label>
            <div className="editor-row">
              {state.cast.map((role) => (
                <button
                  key={role.rosterId}
                  type="button"
                  className="editor-tag"
                  onClick={() =>
                    apply((current) =>
                      setTextFields(current, {
                        actionText: `${current.actionText}${role.displayName}`,
                      }),
                    )
                  }
                >
                  +{role.displayName}
                </button>
              ))}
            </div>
            <fieldset className="editor-fieldset">
              <legend>风格（只影响 prompt）</legend>
              {STYLE_OPTIONS.map((style) => (
                <label key={style} className="editor-inline">
                  <input
                    type="checkbox"
                    checked={state.styleTokens.includes(style)}
                    onChange={(event) =>
                      apply((current) =>
                        setStyleTokens(
                          current,
                          event.target.checked
                            ? [...current.styleTokens, style]
                            : current.styleTokens.filter((token) => token !== style),
                        ),
                      )
                    }
                  />
                  {style}
                </label>
              ))}
            </fieldset>
          </details>
        </aside>
      </div>

      {capturing && (
        <div className="editor-capture" aria-hidden="true">
          <FrameCaptureStage
            state={capturing}
            onComplete={(png) => void onCaptured(png)}
            onError={(message) => {
              setCapturing(null);
              setError(`渲染失败：${message}`);
            }}
          />
        </div>
      )}
    </div>
  );
}

function VersionsStrip({
  entry,
  assets,
  newAssets,
  capturing,
  onRender,
}: {
  entry: StoryboardEntry;
  assets: ReadonlyMap<string, Uint8Array>;
  newAssets: ReadonlyMap<string, Uint8Array>;
  capturing: boolean;
  onRender: () => void;
}) {
  const selected = entry.versions.find((version) => version.id === entry.selectedVersionId);
  return (
    <section className="editor-versions" data-testid="versions">
      <div className="editor-row">
        <h2>渲染版本（{entry.versions.length}/5）</h2>
        <button
          type="button"
          className="primary"
          data-testid="render-version"
          disabled={capturing}
          onClick={onRender}
        >
          {capturing ? "渲染中…" : entry.versions.length ? "重新渲染" : "渲染白模图"}
        </button>
      </div>
      <ol className="editor-version-list">
        {entry.versions.map((version, index) => {
          const bytes = newAssets.get(version.image.assetId) ?? assets.get(version.image.assetId);
          const differs = versionDiffersFromCurrent(entry, version);
          return (
            <li key={version.id}>
              <button
                type="button"
                data-testid={`version-${index + 1}`}
                aria-pressed={version.id === entry.selectedVersionId}
                className={version.id === entry.selectedVersionId ? "selected" : ""}
                onClick={() => storyboardStore.getState().selectDraftVersion(version.id)}
              >
                {bytes && <AssetImage bytes={bytes} alt={`版本 ${index + 1}`} />}
                <span>
                  版本 {index + 1}
                  {version.id === entry.selectedVersionId ? " · 入格" : ""}
                  {differs ? " · 与当前编辑不同" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {selected && (
        <details>
          <summary>选中版本的 Seedance prompt</summary>
          <pre data-testid="selected-prompt">{selected.prompt.prompt}</pre>
        </details>
      )}
    </section>
  );
}
