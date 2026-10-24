"use client";

/**
 * Storyboard workbench (P11C, D039): roster, ordered shots shown as derived
 * nine-cell groups, drag (or button) reorder, edit / replace / delete,
 * multi-select, single-cell large view, `.sbproj` save-as and export.
 */
import { useState } from "react";
import { useStore } from "zustand/react";

import {
  selectedVersion,
  shotLabel,
  storyboardGroups,
  type StoryboardEntry,
} from "@/domain/storyboard-project";
import { downloadBytes } from "@/features/creator-export/browser";
import { ExportPanel } from "@/features/creator-export/ExportPanel";
import { buildSbproj, sbprojFileName } from "@/features/storyboard-file/sbproj";
import { AssetImage } from "@/features/storyboard-editor/AssetImage";
import { storyboardStore } from "@/state/storyboard-store";

export function BoardView({
  onEdit,
  onReplace,
  onNewShot,
  onHome,
}: {
  onEdit: (shotId: string) => void;
  onReplace: (shotId: string) => void;
  onNewShot: (afterShotId?: string) => void;
  onHome: () => void;
}) {
  const project = useStore(storyboardStore, (store) => store.project);
  const assets = useStore(storyboardStore, (store) => store.assets);
  const saveStatus = useStore(storyboardStore, (store) => store.saveStatus);
  const [selected, setSelected] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [large, setLarge] = useState<StoryboardEntry | null>(null);
  const [message, setMessage] = useState("");

  if (!project) return null;
  const ids = project.shots.map((shot) => shot.state.id);
  const groups = storyboardGroups(project);

  async function run(action: () => Promise<void>) {
    try {
      await action();
      setMessage("");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function moveTo(shotId: string, targetIndex: number) {
    const order = ids.filter((id) => id !== shotId);
    order.splice(Math.max(0, Math.min(order.length, targetIndex)), 0, shotId);
    void run(() => storyboardStore.getState().reorder(order));
  }

  return (
    <div className="board" data-testid="board">
      <header className="board-header">
        <div>
          <h1 data-testid="board-title">{project.name}</h1>
          <p className="board-meta">
            {project.aspectRatio} · {project.sceneDescription} ·{" "}
            <span data-testid="board-shot-count">
              {project.shots.length} 个镜头 / {groups.length} 组
            </span>
          </p>
        </div>
        <div className="editor-header-actions">
          <button type="button" onClick={onHome}>
            首页
          </button>
          <button
            type="button"
            data-testid="save-sbproj"
            onClick={() =>
              void run(async () => {
                const bytes = await buildSbproj(project, assets, new Date());
                downloadBytes(bytes, sbprojFileName(project), "application/zip");
              })
            }
          >
            另存为 .sbproj
          </button>
          <button
            type="button"
            className="primary"
            data-testid="new-shot"
            onClick={() => onNewShot()}
          >
            新建镜头
          </button>
        </div>
      </header>
      <p
        className={saveStatus.kind === "failed" ? "board-save board-save-failed" : "board-save"}
        role="status"
        data-testid="save-status"
      >
        {saveStatus.kind === "saving"
          ? "正在保存到此浏览器…"
          : saveStatus.kind === "saved"
            ? "已保存到此浏览器"
            : saveStatus.kind === "failed"
              ? saveStatus.message
              : ""}
        {saveStatus.kind === "failed" && (
          <button type="button" onClick={() => void storyboardStore.getState().retrySave()}>
            重试保存
          </button>
        )}
      </p>
      {message && (
        <p className="editor-error" role="alert">
          {message}
        </p>
      )}

      <div className="board-body">
        <div className="board-groups">
          {groups.map((group, groupIndex) => (
            <section
              key={groupIndex}
              className="board-group"
              data-testid={`group-${groupIndex + 1}`}
            >
              <h2>第 {groupIndex + 1} 组</h2>
              <ol className="board-grid">
                {group.map((shot, cellIndex) => {
                  const index = groupIndex * 9 + cellIndex;
                  const version = selectedVersion(shot);
                  const bytes = version ? assets.get(version.image.assetId) : undefined;
                  const id = shot.state.id;
                  return (
                    <li
                      key={id}
                      className={dragging === id ? "board-cell board-cell-dragging" : "board-cell"}
                      data-testid={`cell-${shotLabel(index)}`}
                      data-shot-id={id}
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData("text/plain", id);
                        setDragging(id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const source = event.dataTransfer.getData("text/plain") || dragging;
                        setDragging(null);
                        if (source && source !== id) moveTo(source, index);
                      }}
                    >
                      <div className="board-cell-top">
                        <label className="editor-inline">
                          <input
                            type="checkbox"
                            aria-label={`选择 ${shotLabel(index)}`}
                            checked={selected.includes(id)}
                            onChange={(event) =>
                              setSelected(
                                event.target.checked
                                  ? [...selected, id]
                                  : selected.filter((value) => value !== id),
                              )
                            }
                          />
                          <strong>{shotLabel(index)}</strong>
                        </label>
                        {shot.state.sceneTag && (
                          <span className="board-tag">{shot.state.sceneTag}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="board-thumb"
                        aria-label={`查看 ${shotLabel(index)} 大图`}
                        onClick={() => setLarge(shot)}
                      >
                        {bytes ? (
                          <AssetImage bytes={bytes} alt={shotLabel(index)} />
                        ) : (
                          <span className="board-empty">未渲染</span>
                        )}
                      </button>
                      <p className="board-cell-meta">
                        {shot.state.cast.map((role) => role.displayName).join("、") || "空镜"}
                        {shot.state.templateRef ? ` · ${shot.state.templateRef.id}` : ""}
                      </p>
                      <div className="board-cell-actions">
                        <button type="button" onClick={() => onEdit(id)}>
                          编辑
                        </button>
                        <button type="button" onClick={() => onReplace(id)}>
                          替换
                        </button>
                        <button type="button" onClick={() => onNewShot(id)} title="在此镜头后插入">
                          插入
                        </button>
                        <button
                          type="button"
                          aria-label={`前移 ${shotLabel(index)}`}
                          disabled={index === 0}
                          onClick={() => moveTo(id, index - 1)}
                        >
                          ←
                        </button>
                        <button
                          type="button"
                          aria-label={`后移 ${shotLabel(index)}`}
                          disabled={index === ids.length - 1}
                          onClick={() => moveTo(id, index + 1)}
                        >
                          →
                        </button>
                        <button
                          type="button"
                          aria-label={`删除 ${shotLabel(index)}`}
                          onClick={() => {
                            if (
                              window.confirm(
                                `删除 ${shotLabel(index)}？此操作会同时删除它的渲染版本。`,
                              )
                            ) {
                              setSelected(selected.filter((value) => value !== id));
                              void run(() => storyboardStore.getState().deleteShot(id));
                            }
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {project.shots.length === 0 && (
            <p className="board-empty-state">还没有镜头。点击“新建镜头”从空房间开始。</p>
          )}
        </div>

        <aside className="board-side">
          <RosterPanel onError={setMessage} />
          <ExportPanel
            project={project}
            assets={assets}
            selectedShotIds={selected.filter((id) => ids.includes(id))}
          />
        </aside>
      </div>

      {large && (
        <div className="board-modal" role="dialog" aria-label="镜头大图" data-testid="large-view">
          <LargeView entry={large} assets={assets} label={shotLabel(ids.indexOf(large.state.id))} />
          <button type="button" onClick={() => setLarge(null)}>
            关闭
          </button>
        </div>
      )}
    </div>
  );
}

function LargeView({
  entry,
  assets,
  label,
}: {
  entry: StoryboardEntry;
  assets: ReadonlyMap<string, Uint8Array>;
  label: string;
}) {
  const version = selectedVersion(entry);
  const bytes = version ? assets.get(version.image.assetId) : undefined;
  return (
    <div className="board-large">
      <h2>{label}</h2>
      {bytes ? <AssetImage bytes={bytes} alt={label} /> : <p>此镜头还没有渲染版本。</p>}
      {version && <pre data-testid="large-prompt">{version.prompt.prompt}</pre>}
    </div>
  );
}

function RosterPanel({ onError }: { onError: (message: string) => void }) {
  const project = useStore(storyboardStore, (store) => store.project);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!project) return null;
  const act = (action: () => Promise<void>) =>
    void action().catch((caught: unknown) =>
      onError(caught instanceof Error ? caught.message : String(caught)),
    );
  return (
    <section className="board-roster" data-testid="roster">
      <h2>角色表</h2>
      {project.roster.length === 0 && <p className="editor-note">在镜头编辑页添加角色。</p>}
      <ul>
        {project.roster.map((role) => (
          <li key={role.id}>
            <input
              aria-label={`角色名 ${role.displayName}`}
              value={drafts[role.id] ?? role.displayName}
              onChange={(event) => setDrafts({ ...drafts, [role.id]: event.target.value })}
              onBlur={() => {
                const name = (drafts[role.id] ?? role.displayName).trim();
                if (name && name !== role.displayName)
                  act(() => storyboardStore.getState().updateRole({ ...role, displayName: name }));
                setDrafts((current) => {
                  const next = { ...current };
                  delete next[role.id];
                  return next;
                });
              }}
            />
            <select
              aria-label={`身高 ${role.displayName}`}
              value={role.heightClass}
              onChange={(event) =>
                act(() =>
                  storyboardStore
                    .getState()
                    .updateRole({ ...role, heightClass: event.target.value as "adult" | "child" }),
                )
              }
            >
              <option value="adult">成人</option>
              <option value="child">儿童</option>
            </select>
            <button
              type="button"
              aria-label={`删除角色 ${role.displayName}`}
              onClick={() => {
                if (
                  window.confirm(
                    `删除角色「${role.displayName}」？它会从所有镜头的当前编辑中移除（历史版本保留）。`,
                  )
                )
                  act(() => storyboardStore.getState().removeRole(role.id));
              }}
            >
              删除
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
