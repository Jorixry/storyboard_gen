"use client";

/**
 * Creator home (P11C, D039/D040): storyboards stored in this browser,
 * "新建分镜板" with the three required fields (opens the empty room
 * directly), open a portable `.sbproj`, and a one-time offer to import the
 * old single-shot session. The legacy advanced studio lives at /dev/studio.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { SESSION_STORAGE_KEY } from "@/domain/session-codec";
import { createStoryboardProject, type StoryboardProject } from "@/domain/storyboard-project";
import { openSbproj, SBPROJ_EXTENSION } from "@/features/storyboard-file/sbproj";
import {
  deleteStoryboardProject,
  listStoryboardProjectsReport,
  openStoryboardDatabase,
  saveStoryboardProject,
} from "@/state/storyboard-persistence";
import { newId, storyboardStore } from "@/state/storyboard-store";

function readLegacySession(): string | null {
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export default function Home() {
  const router = useRouter();
  const [projects, setProjects] = useState<StoryboardProject[] | null>(null);
  const [corrupt, setCorrupt] = useState(0);
  const [status, setStatus] = useState("");
  const [form, setForm] = useState({ name: "", aspectRatio: "16:9" as "16:9" | "9:16", scene: "" });
  const [legacyAvailable, setLegacyAvailable] = useState(false);
  const [importingLegacy, setImportingLegacy] = useState(false);

  async function refresh() {
    try {
      const report = await listStoryboardProjectsReport(await openStoryboardDatabase());
      setProjects(report.projects.sort((a, b) => a.name.localeCompare(b.name, "zh")));
      setCorrupt(report.corruptIds.length);
    } catch (caught) {
      setProjects([]);
      setStatus(`无法读取本地分镜板：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const legacy = readLegacySession();
      try {
        const report = await listStoryboardProjectsReport(await openStoryboardDatabase());
        if (cancelled) return;
        setProjects(report.projects.sort((a, b) => a.name.localeCompare(b.name, "zh")));
        setCorrupt(report.corruptIds.length);
      } catch (caught) {
        if (cancelled) return;
        setProjects([]);
        setStatus(
          `无法读取本地分镜板：${caught instanceof Error ? caught.message : String(caught)}`,
        );
      }
      if (!cancelled) setLegacyAvailable(legacy !== null && legacy.length > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function persistAndOpen(
    project: StoryboardProject,
    assets = new Map<string, Uint8Array>(),
  ) {
    await saveStoryboardProject(await openStoryboardDatabase(), project, assets);
    storyboardStore.getState().openProject(project, assets);
  }

  async function create() {
    const name = form.name.trim();
    const scene = form.scene.trim();
    if (!name || !scene) {
      setStatus("名称和场景描述都必须填写");
      return;
    }
    try {
      const project = createStoryboardProject({
        id: newId("board"),
        firstShotId: newId("shot"),
        name,
        aspectRatio: form.aspectRatio,
        sceneDescription: scene,
      });
      await persistAndOpen(project);
      // D039: creating a storyboard opens the empty room directly.
      router.push(
        `/edit?project=${encodeURIComponent(project.id)}&mode=edit&shot=${encodeURIComponent(project.shots[0].state.id)}`,
      );
    } catch (caught) {
      setStatus(`新建失败：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  async function openFile(file: File) {
    setStatus("正在校验工程文件…");
    try {
      const opened = await openSbproj(new Uint8Array(await file.arrayBuffer()));
      const exists = projects?.some((project) => project.id === opened.project.id);
      if (
        exists &&
        !window.confirm(`本地已有同一分镜板「${opened.project.name}」。用文件内容覆盖本地版本？`)
      ) {
        setStatus("已取消，本地分镜板未改动");
        return;
      }
      await persistAndOpen(opened.project, opened.assets);
      router.push(`/board?project=${encodeURIComponent(opened.project.id)}`);
    } catch (caught) {
      // Nothing was written: validation happens fully before any save.
      setStatus(`无法打开：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }

  async function importLegacy() {
    setImportingLegacy(true);
    try {
      const session = readLegacySession();
      const [{ importLegacySession }, { COMPILED_CONTENT_TEMPLATES, IMPORT_ONLY_TEMPLATES }] =
        await Promise.all([import("@/domain/legacy-import"), import("@/content/compiled-content")]);
      const result = importLegacySession(
        session,
        [...COMPILED_CONTENT_TEMPLATES, ...IMPORT_ONLY_TEMPLATES],
        {
          projectId: newId("board"),
          roleIds: [newId("role"), newId("role")],
        },
      );
      if (!result.ok) {
        setStatus(result.reason);
        return;
      }
      await persistAndOpen(result.project);
      setLegacyAvailable(false);
      router.push(`/board?project=${encodeURIComponent(result.project.id)}`);
    } catch (caught) {
      setStatus(
        `导入失败（原数据未改动）：${caught instanceof Error ? caught.message : String(caught)}`,
      );
    } finally {
      setImportingLegacy(false);
    }
  }

  return (
    <main className="home" data-testid="home">
      <header className="home-header">
        <h1>分镜导演 · Storyboard Director</h1>
        <p>
          为外部视频模型准备白模构图与 Seedance prompt。数据只保存在此浏览器，可另存为 .sbproj
          带走。
        </p>
      </header>

      <section className="home-card">
        <h2>新建分镜板</h2>
        <form
          className="home-form"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <label>
            名称
            <input
              aria-label="分镜板名称"
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label>
            画幅
            <select
              aria-label="画幅"
              value={form.aspectRatio}
              onChange={(event) =>
                setForm({ ...form, aspectRatio: event.target.value as "16:9" | "9:16" })
              }
            >
              <option value="16:9">16:9 横屏</option>
              <option value="9:16">9:16 竖屏</option>
            </select>
          </label>
          <label className="home-wide">
            场景描述
            <textarea
              aria-label="场景描述"
              required
              rows={2}
              value={form.scene}
              onChange={(event) => setForm({ ...form, scene: event.target.value })}
            />
          </label>
          <button type="submit" className="primary" data-testid="create-board">
            新建并进入空房间
          </button>
        </form>
      </section>

      <section className="home-card">
        <h2>我的分镜板</h2>
        {projects === null ? (
          <p>正在读取…</p>
        ) : projects.length === 0 ? (
          <p className="editor-note">此浏览器中还没有分镜板。</p>
        ) : (
          <ul className="home-list" data-testid="project-list">
            {projects.map((project) => (
              <li key={project.id}>
                <button
                  type="button"
                  className="home-open"
                  onClick={() => router.push(`/board?project=${encodeURIComponent(project.id)}`)}
                >
                  <strong>{project.name}</strong>
                  <span>
                    {project.aspectRatio} · {project.shots.length} 个镜头 · {project.roster.length}{" "}
                    个角色
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`删除分镜板 ${project.name}`}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `删除分镜板「${project.name}」？无法撤销（如需保留请先另存为 .sbproj）。`,
                      )
                    )
                      return;
                    void openStoryboardDatabase()
                      .then((db) => deleteStoryboardProject(db, project.id))
                      .then(refresh)
                      .catch((caught: unknown) =>
                        setStatus(
                          `删除失败：${caught instanceof Error ? caught.message : String(caught)}`,
                        ),
                      );
                  }}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
        {corrupt > 0 && (
          <p className="editor-error" data-testid="corrupt-note">
            有 {corrupt} 个本地记录已损坏，未显示（数据未删除）。
          </p>
        )}
        <label className="home-file">
          打开工程文件（{SBPROJ_EXTENSION}）
          <input
            type="file"
            data-testid="open-sbproj"
            accept={`${SBPROJ_EXTENSION},application/zip`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void openFile(file);
            }}
          />
        </label>
      </section>

      {legacyAvailable && (
        <section className="home-card" data-testid="legacy-import">
          <h2>旧版单镜头</h2>
          <p>此浏览器里有旧版工作台保存的镜头，可以导入为一个新的分镜板（旧数据保留不动）。</p>
          <button type="button" disabled={importingLegacy} onClick={() => void importLegacy()}>
            {importingLegacy ? "正在导入…" : "导入旧版镜头"}
          </button>
        </section>
      )}

      {status && (
        <p role="status" className="home-status" data-testid="home-status">
          {status}
        </p>
      )}
      <footer className="home-footer">
        <a href="/dev/studio">旧版高级模式（Raw / 完整导出包）</a>
      </footer>
    </main>
  );
}
