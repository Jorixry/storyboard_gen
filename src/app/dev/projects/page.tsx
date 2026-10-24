"use client";

import { useState } from "react";
import {
  appendStoryboardShot,
  createStoryboardProject,
  storyboardGroups,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import {
  listStoryboardProjects,
  loadStoryboardProject,
  openStoryboardDatabase,
  saveStoryboardProject,
} from "@/state/storyboard-persistence";

export default function ProjectStorageFixture() {
  const [project, setProject] = useState<StoryboardProject | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saved, setSaved] = useState<StoryboardProject[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function storage(action: (database: IDBDatabase) => Promise<void>) {
    setBusy(true);
    setMessage("");
    let database: IDBDatabase | undefined;
    try {
      database = await openStoryboardDatabase();
      await action(database);
    } catch (error) {
      setMessage(
        `存储失败，当前编辑保留：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      database?.close();
      setBusy(false);
    }
  }
  return (
    <main>
      <h1>分镜板保存工程验证</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setProject(
            createStoryboardProject({
              id: crypto.randomUUID(),
              firstShotId: crypto.randomUUID(),
              name,
              aspectRatio: "16:9",
              sceneDescription: description,
            }),
          );
          setMessage("已创建空镜头，尚未保存");
        }}
      >
        <label>
          名称
          <input
            aria-label="名称"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          场景描述
          <input
            aria-label="场景描述"
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <button disabled={busy || !name.trim() || !description.trim()}>新建</button>
      </form>
      <button
        disabled={busy}
        onClick={() =>
          storage(async (database) => {
            setSaved(await listStoryboardProjects(database));
            setMessage("已读取项目列表");
          })
        }
      >
        读取项目列表
      </button>
      <ul>
        {saved.map((item) => (
          <li key={item.id}>
            <button
              disabled={busy}
              onClick={() =>
                storage(async (database) => {
                  const next = await loadStoryboardProject(database, item.id);
                  if (!next) throw new Error("项目不存在");
                  setProject(next);
                  setMessage("项目已打开");
                })
              }
            >
              {item.name}
            </button>
          </li>
        ))}
      </ul>
      {project && (
        <section>
          <h2 data-testid="project-name">{project.name}</h2>
          <p data-testid="shot-count">
            {project.shots.length} 个镜头 / {storyboardGroups(project).length} 组
          </p>
          <button
            disabled={busy}
            onClick={() => setProject(appendStoryboardShot(project, crypto.randomUUID()))}
          >
            添加空镜头
          </button>
          <button
            disabled={busy}
            onClick={() =>
              storage(async (database) => {
                await saveStoryboardProject(database, project);
                setMessage("已保存到此浏览器");
              })
            }
          >
            保存项目
          </button>
        </section>
      )}
      <p role="status">{message}</p>
    </main>
  );
}
