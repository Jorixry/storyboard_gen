"use client";

/**
 * Creator export UI (P11D, D036): single / selected / group / all shots,
 * optional name labels, state JSON, diff and 3×3 montage. Labeled images are
 * re-captured from each FROZEN version state (the default image never has
 * labels); montages are drawn from the stored white-model images.
 */
import { useState } from "react";

import {
  selectedVersion,
  storyboardGroups,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import type { StoryboardShotState } from "@/domain/storyboard-shot";
import { FrameCaptureStage } from "@/features/export-package/frame-capture";

import { composeMontage, downloadBytes } from "./browser";
import {
  buildCreatorExport,
  creatorExportFileName,
  DEFAULT_CREATOR_EXPORT_OPTIONS,
  exportGroups,
  resolveExportShots,
  type CreatorExportOptions,
} from "./creator-export";

export type ExportScope = "selected" | "group" | "all";

interface LabelJob {
  queue: { versionId: string; state: StoryboardShotState }[];
  done: Map<string, Uint8Array>;
  shotIds: string[];
  scopeName: string;
}

export function ExportPanel({
  project,
  assets,
  selectedShotIds,
}: {
  project: StoryboardProject;
  assets: ReadonlyMap<string, Uint8Array>;
  selectedShotIds: readonly string[];
}) {
  const groups = storyboardGroups(project);
  const [scope, setScope] = useState<ExportScope>("all");
  const [group, setGroup] = useState(1);
  const [options, setOptions] = useState<CreatorExportOptions>(DEFAULT_CREATOR_EXPORT_OPTIONS);
  const [status, setStatus] = useState("");
  const [labelJob, setLabelJob] = useState<LabelJob | null>(null);
  const busy = labelJob !== null || status === "正在打包…";

  function scopeShots(): { ids: string[]; name: string } {
    if (scope === "selected") return { ids: [...selectedShotIds], name: "selected" };
    if (scope === "group") {
      const shots = groups[group - 1] ?? [];
      return {
        ids: shots.map((shot) => shot.state.id),
        name: `group-${String(group).padStart(2, "0")}`,
      };
    }
    return { ids: project.shots.map((shot) => shot.state.id), name: "all" };
  }

  async function finish(shotIds: string[], scopeName: string, labeled: Map<string, Uint8Array>) {
    setStatus("正在打包…");
    try {
      const montages = new Map<number, Uint8Array>();
      if (options.montage) {
        const all = storyboardGroups(project);
        for (const number of exportGroups(project, shotIds)) {
          const cells = all[number - 1].map((shot, index) => {
            const version = selectedVersion(shot);
            const label = `S${String((number - 1) * 9 + index + 1).padStart(2, "0")}`;
            return { label, png: version ? (assets.get(version.image.assetId) ?? null) : null };
          });
          montages.set(number, await composeMontage(cells, project.aspectRatio));
        }
      }
      const zip = await buildCreatorExport({
        project,
        shotIds,
        assets,
        options,
        labeledImages: labeled,
        montages,
        timestamp: new Date(),
      });
      downloadBytes(zip, creatorExportFileName(project, scopeName), "application/zip");
      setStatus(`已导出 ${shotIds.length} 个镜头`);
    } catch (caught) {
      setStatus(`导出失败：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  function start() {
    const { ids, name } = scopeShots();
    try {
      const shots = resolveExportShots(project, ids);
      if (options.labels) {
        setStatus("正在生成带名字标签的图片…");
        setLabelJob({
          queue: shots.map((shot) => ({ versionId: shot.version.id, state: shot.version.state })),
          done: new Map(),
          shotIds: ids,
          scopeName: name,
        });
      } else {
        void finish(ids, name, new Map());
      }
    } catch (caught) {
      setStatus(`导出失败：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  const currentLabel = labelJob?.queue[labelJob.done.size];

  return (
    <section className="board-export" data-testid="export-panel">
      <h2>导出（白模图 + Seedance prompt）</h2>
      <div className="editor-row">
        <label className="editor-inline">
          <input
            type="radio"
            name="scope"
            checked={scope === "selected"}
            onChange={() => setScope("selected")}
          />
          选中（{selectedShotIds.length}）
        </label>
        <label className="editor-inline">
          <input
            type="radio"
            name="scope"
            checked={scope === "group"}
            onChange={() => setScope("group")}
          />
          本组
          <select
            aria-label="导出组"
            value={group}
            onChange={(event) => setGroup(Number(event.target.value))}
          >
            {groups.map((_, index) => (
              <option key={index} value={index + 1}>
                第 {index + 1} 组
              </option>
            ))}
          </select>
        </label>
        <label className="editor-inline">
          <input
            type="radio"
            name="scope"
            checked={scope === "all"}
            onChange={() => setScope("all")}
          />
          全部
        </label>
      </div>
      <div className="editor-row">
        {(
          [
            ["labels", "带名字标签"],
            ["stateJson", "shot.json"],
            ["diff", "改动摘要"],
            ["montage", "3×3 拼图"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="editor-inline">
            <input
              type="checkbox"
              data-testid={`export-option-${key}`}
              checked={options[key]}
              onChange={(event) => setOptions({ ...options, [key]: event.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <button
        type="button"
        className="primary"
        data-testid="export-zip"
        disabled={busy}
        onClick={start}
      >
        导出 ZIP
      </button>
      {status && (
        <p role="status" data-testid="export-status">
          {status}
        </p>
      )}
      {labelJob && currentLabel && (
        <div className="editor-capture" aria-hidden="true">
          <FrameCaptureStage
            key={currentLabel.versionId}
            state={currentLabel.state}
            showLabels
            onComplete={(png) => {
              const done = new Map(labelJob.done);
              done.set(currentLabel.versionId, png);
              if (done.size === labelJob.queue.length) {
                setLabelJob(null);
                void finish(labelJob.shotIds, labelJob.scopeName, done);
              } else {
                setLabelJob({ ...labelJob, done });
              }
            }}
            onError={(message) => {
              setLabelJob(null);
              setStatus(`导出失败：${message}`);
            }}
          />
        </div>
      )}
    </section>
  );
}
