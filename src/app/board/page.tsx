"use client";

/** Storyboard workbench route: /board?project=<id> (P11C). */
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "zustand/react";

import { BoardView } from "@/features/storyboard-board/BoardView";
import { storyboardStore } from "@/state/storyboard-store";

function BoardRoute() {
  const router = useRouter();
  const projectId = useSearchParams().get("project") ?? "";
  const project = useStore(storyboardStore, (store) => store.project);
  const loadError = useStore(storyboardStore, (store) => store.loadError);

  useEffect(() => {
    if (projectId) void storyboardStore.getState().loadProject(projectId);
  }, [projectId]);

  const query = `project=${encodeURIComponent(projectId)}`;
  if (!projectId) return <p className="home-status">缺少分镜板参数。</p>;
  if (loadError)
    return (
      <p className="editor-error" role="alert">
        {loadError}
      </p>
    );
  if (!project || project.id !== projectId) return <p className="home-status">正在打开分镜板…</p>;
  return (
    <BoardView
      onHome={() => router.push("/")}
      onEdit={(shotId) =>
        router.push(`/edit?${query}&mode=edit&shot=${encodeURIComponent(shotId)}`)
      }
      onReplace={(shotId) =>
        router.push(`/edit?${query}&mode=replace&shot=${encodeURIComponent(shotId)}`)
      }
      onNewShot={(after) =>
        router.push(`/edit?${query}&mode=new${after ? `&shot=${encodeURIComponent(after)}` : ""}`)
      }
    />
  );
}

export default function BoardPage() {
  return (
    <main className="board-page">
      <Suspense fallback={<p className="home-status">正在打开分镜板…</p>}>
        <BoardRoute />
      </Suspense>
    </main>
  );
}
