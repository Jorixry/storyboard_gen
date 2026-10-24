/**
 * Creator-side storyboard store (P11A/P11C). Holds the open project, the
 * in-memory image assets and the editor draft. Every board mutation goes
 * through a pure domain command, then autosaves to IndexedDB; a failed save
 * keeps the in-memory project and reports the failure (D040).
 *
 * The editor works on a DRAFT entry. Nothing it does reaches the board until
 * `saveDraft` (replace only overwrites on save, D047).
 */
import { createStore } from "zustand/vanilla";

import {
  addRosterEntry,
  addVersionToEntry,
  deleteStoryboardShot,
  removeRosterEntry,
  reorderStoryboardShots,
  saveStoryboardEntry,
  selectVersionInEntry,
  storyboardEntrySchema,
  updateRosterEntry,
  type RenderVersion,
  type StoryboardEntry,
  type StoryboardProject,
} from "@/domain/storyboard-project";
import { syncRosterFacts } from "@/domain/storyboard-commands";
import {
  createEmptyStoryboardShot,
  type RosterEntry,
  type StoryboardShotState,
} from "@/domain/storyboard-shot";
import {
  loadProjectAssets,
  loadStoryboardProject,
  openStoryboardDatabase,
  saveStoryboardProject,
} from "./storyboard-persistence";

export type SaveStatus =
  { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed"; message: string };

export type DraftMode = "new" | "edit" | "replace";

export interface EditorDraft {
  mode: DraftMode;
  /** Board slot being edited/replaced, or the shot to insert after for "new". */
  targetShotId?: string;
  entry: StoryboardEntry;
  /** PNG bytes rendered in this draft and not yet on the board. */
  newAssets: Map<string, Uint8Array>;
  /** One-time staging reminder (D047) already shown for this draft. */
  stagingReminded: boolean;
  dirty: boolean;
}

export interface StoryboardStoreState {
  project: StoryboardProject | null;
  assets: Map<string, Uint8Array>;
  saveStatus: SaveStatus;
  loadError: string;
  draft: EditorDraft | null;

  openProject(project: StoryboardProject, assets: Map<string, Uint8Array>): void;
  loadProject(projectId: string): Promise<void>;
  /** Applies a pure board/roster command and autosaves. */
  commit(next: StoryboardProject, newAssets?: Map<string, Uint8Array>): Promise<void>;
  retrySave(): Promise<void>;

  addRole(role: RosterEntry): Promise<void>;
  updateRole(role: RosterEntry): Promise<void>;
  removeRole(roleId: string): Promise<void>;
  reorder(ids: string[]): Promise<void>;
  deleteShot(shotId: string): Promise<void>;

  beginDraft(mode: DraftMode, shotId?: string): void;
  updateDraftState(state: StoryboardShotState): void;
  addDraftVersion(version: RenderVersion, png: Uint8Array): void;
  selectDraftVersion(versionId: string): void;
  markStagingReminded(): void;
  saveDraft(extraEntries?: StoryboardEntry[]): Promise<string>;
  discardDraft(): void;
}

let databasePromise: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  databasePromise ??= openStoryboardDatabase().catch((error) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

export function newId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

export function createStoryboardStore() {
  return createStore<StoryboardStoreState>((set, get) => {
    async function persist(project: StoryboardProject, newAssets: Map<string, Uint8Array>) {
      set({ saveStatus: { kind: "saving" } });
      try {
        await saveStoryboardProject(await database(), project, newAssets);
        if (get().project?.id === project.id) set({ saveStatus: { kind: "saved" } });
      } catch (error) {
        set({
          saveStatus: {
            kind: "failed",
            message: `存储失败，当前编辑保留在页面中：${error instanceof Error ? error.message : String(error)}`,
          },
        });
      }
    }

    async function commitProject(
      next: StoryboardProject,
      newAssets = new Map<string, Uint8Array>(),
    ) {
      const assets = new Map(get().assets);
      for (const [id, bytes] of newAssets) assets.set(id, bytes);
      set({ project: next, assets });
      await persist(next, newAssets);
    }

    return {
      project: null,
      assets: new Map(),
      saveStatus: { kind: "idle" },
      loadError: "",
      draft: null,

      openProject(project, assets) {
        set({ project, assets, saveStatus: { kind: "idle" }, loadError: "", draft: null });
      },

      async loadProject(projectId) {
        if (get().project?.id === projectId) return;
        try {
          const db = await database();
          const project = await loadStoryboardProject(db, projectId);
          if (!project) {
            set({ loadError: "找不到该分镜板（可能已删除或在其他浏览器中）" });
            return;
          }
          const assets = await loadProjectAssets(db, project);
          set({ project, assets, loadError: "", saveStatus: { kind: "saved" }, draft: null });
        } catch (error) {
          set({ loadError: `读取失败：${error instanceof Error ? error.message : String(error)}` });
        }
      },

      commit: commitProject,

      async retrySave() {
        const project = get().project;
        if (!project) return;
        await persist(project, get().assets);
      },

      async addRole(role) {
        const project = get().project;
        if (!project) return;
        await commitProject(addRosterEntry(project, role));
        const draft = get().draft;
        if (draft) set({ draft: { ...draft } });
      },
      async updateRole(role) {
        const project = get().project;
        if (!project) return;
        await commitProject(updateRosterEntry(project, role));
        const draft = get().draft;
        if (draft)
          set({
            draft: {
              ...draft,
              entry: { ...draft.entry, state: syncRosterFacts(draft.entry.state, role).state },
            },
          });
      },
      async removeRole(roleId) {
        const project = get().project;
        if (!project) return;
        if (get().draft?.entry.state.cast.some((role) => role.rosterId === roleId))
          throw new Error("该角色仍在正在编辑的镜头中，请先从镜头移除");
        await commitProject(removeRosterEntry(project, roleId));
      },
      async reorder(ids) {
        const project = get().project;
        if (project) await commitProject(reorderStoryboardShots(project, ids));
      },
      async deleteShot(shotId) {
        const project = get().project;
        if (project) await commitProject(deleteStoryboardShot(project, shotId));
      },

      beginDraft(mode, shotId) {
        const project = get().project;
        if (!project) throw new Error("没有打开的分镜板");
        let entry: StoryboardEntry;
        if (mode === "edit") {
          const existing = project.shots.find((shot) => shot.state.id === shotId);
          if (!existing) throw new Error("镜头不存在");
          entry = structuredClone(existing);
        } else {
          // New and replace both start from an empty room (D039/D047).
          entry = {
            state: createEmptyStoryboardShot({
              id: newId("shot"),
              aspectRatio: project.aspectRatio,
              sceneDescription: project.sceneDescription,
            }),
            versions: [],
          };
        }
        set({
          draft: {
            mode,
            targetShotId: shotId,
            entry,
            newAssets: new Map(),
            stagingReminded: false,
            dirty: false,
          },
        });
      },

      updateDraftState(state) {
        const draft = get().draft;
        if (!draft) return;
        set({ draft: { ...draft, entry: { ...draft.entry, state }, dirty: true } });
      },

      addDraftVersion(version, png) {
        const draft = get().draft;
        if (!draft) return;
        const entry = addVersionToEntry(draft.entry, version);
        const newAssets = new Map(draft.newAssets);
        newAssets.set(version.image.assetId, png);
        set({ draft: { ...draft, entry, newAssets, dirty: true } });
      },

      selectDraftVersion(versionId) {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: { ...draft, entry: selectVersionInEntry(draft.entry, versionId), dirty: true },
        });
      },

      markStagingReminded() {
        const draft = get().draft;
        if (draft) set({ draft: { ...draft, stagingReminded: true } });
      },

      async saveDraft(extraEntries = []) {
        const { project, draft } = get();
        if (!project || !draft) throw new Error("没有可保存的镜头");
        const entry = storyboardEntrySchema.parse(draft.entry);
        let next =
          draft.mode === "replace"
            ? saveStoryboardEntry(project, entry, { replaceShotId: draft.targetShotId })
            : draft.mode === "new" && draft.targetShotId
              ? saveStoryboardEntry(project, entry, { insertAfterShotId: draft.targetShotId })
              : saveStoryboardEntry(project, entry);
        let insertAfterShotId = entry.state.id;
        for (const extra of extraEntries) {
          next = saveStoryboardEntry(next, extra, { insertAfterShotId });
          insertAfterShotId = extra.state.id;
        }
        const assets = new Map(get().assets);
        for (const [id, bytes] of draft.newAssets) assets.set(id, bytes);
        // Keep the board slot intact until storage commits. A failed replace
        // can then retry against its original target, without duplicating a
        // composite or discarding the editable draft and its rendered images.
        await persist(next, assets);
        if (get().saveStatus.kind === "failed")
          throw new Error((get().saveStatus as { message: string }).message);
        set({ project: next, assets, draft: null });
        return entry.state.id;
      },

      discardDraft() {
        set({ draft: null });
      },
    };
  });
}

/** App-wide singleton; pages share it across client-side navigation. */
export const storyboardStore = createStoryboardStore();
