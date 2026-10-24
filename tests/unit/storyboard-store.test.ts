import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/state/storyboard-persistence", () => ({
  openStoryboardDatabase: vi.fn(async () => ({})),
  saveStoryboardProject: vi.fn(async () => undefined),
  loadStoryboardProject: vi.fn(),
  loadProjectAssets: vi.fn(),
}));

import { createStoryboardProject, appendStoryboardShot } from "@/domain/storyboard-project";
import { createEmptyStoryboardShot } from "@/domain/storyboard-shot";
import { saveStoryboardProject } from "@/state/storyboard-persistence";
import { createStoryboardStore } from "@/state/storyboard-store";

function setup() {
  const store = createStoryboardStore();
  const project = appendStoryboardShot(
    createStoryboardProject({
      id: "board",
      firstShotId: "first",
      name: "Review",
      aspectRatio: "16:9",
      sceneDescription: "Room",
    }),
    "last",
  );
  store.getState().openProject(project, new Map());
  return store;
}

describe("draft save recovery and composite order", () => {
  beforeEach(() => vi.mocked(saveStoryboardProject).mockReset().mockResolvedValue(undefined));

  it("can retry a replacement after a failed storage transaction", async () => {
    const store = setup();
    store.getState().beginDraft("replace", "first");
    const replacement = store.getState().draft!.entry.state.id;
    vi.mocked(saveStoryboardProject).mockRejectedValueOnce(new Error("quota exceeded"));
    await expect(store.getState().saveDraft()).rejects.toThrow("quota exceeded");
    expect(store.getState().draft).not.toBeNull();
    expect(store.getState().project!.shots.map((shot) => shot.state.id)).toEqual(["first", "last"]);
    await expect(store.getState().saveDraft()).resolves.toBe(replacement);
    expect(store.getState().project!.shots.map((shot) => shot.state.id)).toEqual([
      replacement,
      "last",
    ]);
  });

  it("keeps a composite adjacent when replacing a middle board slot", async () => {
    const store = setup();
    store.getState().beginDraft("replace", "first");
    const replacement = store.getState().draft!.entry.state.id;
    await store.getState().saveDraft([
      {
        state: createEmptyStoryboardShot({
          id: "reverse",
          aspectRatio: "16:9",
          sceneDescription: "Room",
        }),
        versions: [],
      },
    ]);
    expect(store.getState().project!.shots.map((shot) => shot.state.id)).toEqual([
      replacement,
      "reverse",
      "last",
    ]);
  });

  it("retries a failed composite without keeping its failed companion shots", async () => {
    const store = setup();
    store.getState().beginDraft("new", "first");
    const first = store.getState().draft!.entry.state.id;
    const extra = (id: string) => ({
      state: createEmptyStoryboardShot({ id, aspectRatio: "16:9", sceneDescription: "Room" }),
      versions: [],
    });
    vi.mocked(saveStoryboardProject).mockRejectedValueOnce(new Error("quota exceeded"));
    await expect(store.getState().saveDraft([extra("failed-reverse")])).rejects.toThrow(
      "quota exceeded",
    );
    await store.getState().saveDraft([extra("reverse")]);
    expect(store.getState().project!.shots.map((shot) => shot.state.id)).toEqual([
      "first",
      first,
      "reverse",
      "last",
    ]);
  });
});
