"use client";

/**
 * Shot editor route: /edit?project=<id>&mode=new|edit|replace[&shot=<id>][&dev=1]
 * (P10B–D). `dev=1` additionally lists engineering_ready templates, clearly
 * marked unapproved, for the director-review preview workflow (G2).
 */
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "zustand/react";

import { ShotEditor } from "@/features/storyboard-editor/ShotEditor";
import { storyboardStore, type DraftMode } from "@/state/storyboard-store";

function EditRoute() {
  const router = useRouter();
  const params = useSearchParams();
  const projectId = params.get("project") ?? "";
  const rawMode = params.get("mode");
  const mode: DraftMode = rawMode === "edit" || rawMode === "replace" ? rawMode : "new";
  const shotId = params.get("shot") ?? undefined;
  const devTemplates = params.get("dev") === "1";
  const project = useStore(storyboardStore, (store) => store.project);
  const draft = useStore(storyboardStore, (store) => store.draft);
  const loadError = useStore(storyboardStore, (store) => store.loadError);

  useEffect(() => {
    if (projectId) void storyboardStore.getState().loadProject(projectId);
  }, [projectId]);

  const projectLoaded = project?.id === projectId;
  useEffect(() => {
    const store = storyboardStore.getState();
    if (!projectLoaded) return;
    const current = store.draft;
    const matches =
      current !== null &&
      current.mode === mode &&
      (mode === "edit" ? current.entry.state.id === shotId : current.targetShotId === shotId);
    if (!matches) {
      try {
        store.beginDraft(mode, shotId);
      } catch {
        router.replace(`/board?project=${encodeURIComponent(projectId)}`);
      }
    }
  }, [projectLoaded, projectId, mode, shotId, router]);

  const boardUrl = `/board?project=${encodeURIComponent(projectId)}`;
  if (!projectId) return <p className="home-status">缺少分镜板参数。</p>;
  if (loadError)
    return (
      <p className="editor-error" role="alert">
        {loadError}
      </p>
    );
  if (!project || project.id !== projectId || !draft)
    return <p className="home-status">正在打开镜头…</p>;
  return (
    <ShotEditor
      devTemplates={devTemplates}
      onSaved={() => router.push(boardUrl)}
      onCancel={() => {
        const current = storyboardStore.getState().draft;
        if (current?.dirty && !window.confirm("放弃本镜头未保存的修改？")) return;
        storyboardStore.getState().discardDraft();
        router.push(boardUrl);
      }}
    />
  );
}

export default function EditPage() {
  return (
    <main className="edit-page">
      <Suspense fallback={<p className="home-status">正在打开镜头…</p>}>
        <EditRoute />
      </Suspense>
    </main>
  );
}
