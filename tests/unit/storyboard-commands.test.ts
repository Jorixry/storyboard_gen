import { describe, expect, it } from "vitest";

import { verticalFovRad } from "@/domain/camera-math";
import { CAMERA_ANGLES, SHOT_SIZE_FRAMING, frameSubject } from "@/domain/framing";
import { applySlotPreset, contentTemplateToSlotPreset } from "@/domain/slot-preset";
import {
  addCastMember,
  aimCameraAt,
  applyFraming,
  axisCrossing,
  cameraAngles,
  faceCamera,
  isModifiedFromTemplate,
  moveCamera,
  moveCastMember,
  normalizeYaw,
  removeCastMember,
  resetToTemplate,
  setAxis,
  setCameraAim,
  setCameraHeight,
  setCastLookAt,
  setCastYaw,
  setFocalLength,
  setPointOfView,
  syncRosterFacts,
  templateDeviations,
} from "@/domain/storyboard-commands";
import {
  STORYBOARD_CAMERA_BOUNDS,
  stopAtBoundary,
  storyboardConstraintIssues,
} from "@/domain/storyboard-constraints";
import {
  createEmptyStoryboardShot,
  resolveCastYaw,
  resolveStoryboardCamera,
  type RosterEntry,
  type StoryboardShotState,
} from "@/domain/storyboard-shot";
import { loadRealContent } from "../helpers/content-test-utils";

const roles: RosterEntry[] = [
  { id: "lin", displayName: "林风", heightClass: "adult" },
  { id: "yu", displayName: "小雨", heightClass: "adult" },
  { id: "wen", displayName: "阿文", heightClass: "child" },
  { id: "extra", displayName: "路人", heightClass: "adult" },
];

function empty(): StoryboardShotState {
  return createEmptyStoryboardShot({ id: "s1", aspectRatio: "16:9", sceneDescription: "客厅" });
}

function withCast(count: number): StoryboardShotState {
  let state = empty();
  for (const role of roles.slice(0, count)) state = addCastMember(state, role).state;
  return state;
}

/** Deterministic PRNG (mulberry32) for property-style sequences. */
function prng(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("P9D framing modifiers", () => {
  it("frames every shot size so the requested height fills the frame at the subject", () => {
    for (const [size, framing] of Object.entries(SHOT_SIZE_FRAMING)) {
      const result = frameSubject({
        subjectPosition: [0, 0, 0],
        heightClass: "adult",
        azimuthDeg: 0,
        shotSize: size as keyof typeof SHOT_SIZE_FRAMING,
        angle: "eye_level",
        focalLengthMm: 35,
        aspectRatio: "16:9",
      });
      if (result.clamped) continue;
      const distance = Math.hypot(
        result.position[0] - result.target[0],
        result.position[2] - result.target[2],
      );
      const covered = 2 * distance * Math.tan(verticalFovRad(35, "16:9") / 2);
      expect(covered).toBeCloseTo(framing.frameHeightM, 5);
    }
  });
  it("is deterministic and orders sizes from far to near", () => {
    const distanceFor = (shotSize: keyof typeof SHOT_SIZE_FRAMING) => {
      const result = frameSubject({
        subjectPosition: [0, 0, -1],
        heightClass: "adult",
        azimuthDeg: 0,
        shotSize,
        angle: "eye_level",
        focalLengthMm: 24,
        aspectRatio: "16:9",
      });
      return result.position[2] - result.target[2];
    };
    const order = [
      "full",
      "medium_long",
      "medium",
      "medium_close_up",
      "close_up",
      "extreme_close_up",
    ] as const;
    const distances = order.map(distanceFor);
    expect([...distances].sort((a, b) => b - a)).toEqual(distances);
    expect(distanceFor("medium")).toBe(distanceFor("medium"));
  });
  it("maps angles to pitch: high looks down from above, low/worm look up from below", () => {
    const base = {
      subjectPosition: [0, 0, 0] as [number, number, number],
      heightClass: "adult" as const,
      azimuthDeg: 0,
      shotSize: "medium" as const,
      focalLengthMm: 35,
      aspectRatio: "16:9" as const,
    };
    for (const angle of Object.keys(CAMERA_ANGLES) as (keyof typeof CAMERA_ANGLES)[]) {
      const result = frameSubject({ ...base, angle });
      const pitch =
        (Math.atan2(
          result.target[1] - result.position[1],
          Math.hypot(result.target[0] - result.position[0], result.target[2] - result.position[2]),
        ) *
          180) /
        Math.PI;
      if (!result.clamped) expect(pitch).toBeCloseTo(CAMERA_ANGLES[angle].pitchDeg, 4);
    }
  });
  it("stops at the room instead of leaving it and says so", () => {
    const result = frameSubject({
      subjectPosition: [0, 0, 4],
      heightClass: "adult",
      azimuthDeg: 0,
      shotSize: "wide",
      angle: "eye_level",
      focalLengthMm: 85,
      aspectRatio: "16:9",
    });
    expect(result.clamped).toBe(true);
    expect(result.position[2]).toBeLessThanOrEqual(STORYBOARD_CAMERA_BOUNDS.z.max);
    expect(result.warnings[0]).toContain("边界");
  });
  it("scales framing with the child height class", () => {
    const adult = frameSubject({
      subjectPosition: [0, 0, 0],
      heightClass: "adult",
      azimuthDeg: 0,
      shotSize: "close_up",
      angle: "eye_level",
      focalLengthMm: 50,
      aspectRatio: "16:9",
    });
    const child = frameSubject({
      subjectPosition: [0, 0, 0],
      heightClass: "child",
      azimuthDeg: 0,
      shotSize: "close_up",
      angle: "eye_level",
      focalLengthMm: 50,
      aspectRatio: "16:9",
    });
    expect(child.target[1]).toBeLessThan(adult.target[1]);
    expect(child.position[2]).toBeLessThan(adult.position[2]);
  });
});

describe("P10A cast commands", () => {
  it("adds 0..3 roles at free, valid spots and refuses a fourth or a duplicate", () => {
    for (let count = 0; count <= 3; count += 1) {
      const state = withCast(count);
      expect(state.cast).toHaveLength(count);
      expect(storyboardConstraintIssues(state)).toEqual([]);
    }
    expect(() => addCastMember(withCast(3), roles[3])).toThrow(/最多 3/);
    expect(() => addCastMember(withCast(1), roles[0])).toThrow(/已在镜头/);
    expect(withCast(3).cast[2].heightClass).toBe("child");
  });
  it("never mutates its input", () => {
    const state = withCast(2);
    const saved = structuredClone(state);
    moveCastMember(state, "lin", [2, 0, 2]);
    setCastYaw(state, "lin", 45);
    moveCamera(state, [1, 1.6, 3]);
    removeCastMember(state, "yu");
    expect(state).toEqual(saved);
  });
  it("stops a drag at walls and at other roles", () => {
    const state = withCast(2);
    const wall = moveCastMember(state, "lin", [9, 0, 0]);
    expect(wall.state.cast[0].position[0]).toBe(2.7);
    expect(wall.warnings[0]).toContain("边界");
    const yu = state.cast[1].position;
    const blocked = moveCastMember(state, "lin", [yu[0], 0, yu[2]]);
    const lin = blocked.state.cast[0].position;
    expect(Math.hypot(lin[0] - yu[0], lin[2] - yu[2])).toBeGreaterThanOrEqual(0.6);
    expect(storyboardConstraintIssues(blocked.state)).toEqual([]);
  });
  it("keeps every invariant through 300 random drags, turns and camera moves", () => {
    for (const seed of [1, 7, 42]) {
      const random = prng(seed);
      let state = withCast(3);
      for (let step = 0; step < 100; step += 1) {
        const role = state.cast[Math.floor(random() * state.cast.length)].rosterId;
        const choice = random();
        const point: [number, number, number] = [
          random() * 10 - 5,
          random() * 7,
          random() * 10 - 4,
        ];
        if (choice < 0.45) state = moveCastMember(state, role, point).state;
        else if (choice < 0.6) state = setCastYaw(state, role, random() * 1000 - 500).state;
        else if (choice < 0.7) {
          const others = state.cast.filter((other) => other.rosterId !== role);
          state = setCastLookAt(state, role, others[0]?.rosterId ?? null).state;
        } else if (choice < 0.9) state = moveCamera(state, point).state;
        else state = setCameraHeight(state, random() * 8).state;
        expect(storyboardConstraintIssues(state)).toEqual([]);
        for (const member of state.cast) {
          const yaw = resolveCastYaw(member, state.cast);
          expect(Number.isFinite(yaw)).toBe(true);
        }
      }
    }
  });
  it("look-at follows the target and returns to the last resolved free angle", () => {
    let state = withCast(2);
    state = setCastLookAt(state, "lin", "yu").state;
    state = moveCastMember(state, "yu", [0, 0, -2]).state;
    const lin = state.cast[0];
    const expected = (Math.atan2(0 - lin.position[0], -2 - lin.position[2]) * 180) / Math.PI;
    expect(resolveCastYaw(lin, state.cast)).toBeCloseTo(expected, 6);
    const freed = setCastLookAt(state, "lin", null).state;
    expect(freed.cast[0].facing).toEqual({ mode: "free", yawDeg: normalizeYaw(expected) });
    expect(() => setCastLookAt(state, "lin", "lin")).toThrow();
  });
  it("removing a role unlinks look-at, POV and axis without changing other facts", () => {
    let state = withCast(3);
    state = setCastLookAt(state, "lin", "yu").state;
    state = setAxis(state, ["lin", "yu"]).state;
    state = setPointOfView(state, "yu").state;
    const povCamera = resolveStoryboardCamera(state);
    const { state: next, warnings } = removeCastMember(state, "yu");
    expect(next.cast.map((role) => role.rosterId)).toEqual(["lin", "wen"]);
    expect(next.cast[0].facing.mode).toBe("free");
    expect(next.camera.viewpointRosterId).toBeUndefined();
    expect(next.camera.position).toEqual(povCamera.position);
    expect(next.axisRoleIds).toBeUndefined();
    expect(warnings.join()).toContain("主观镜头");
  });
  it("normalizes yaw into (-180, 180] and turns roles toward the camera", () => {
    expect(normalizeYaw(540)).toBe(180);
    expect(normalizeYaw(-190)).toBe(170);
    expect(normalizeYaw(-180)).toBe(180);
    const state = faceCamera(withCast(1), "lin").state;
    expect(state.cast[0].facing).toEqual({ mode: "free", yawDeg: 0 });
  });
  it("syncs roster name/height into the current state only", () => {
    const state = syncRosterFacts(withCast(1), {
      id: "lin",
      displayName: "林风（少年）",
      heightClass: "child",
    }).state;
    expect(state.cast[0]).toMatchObject({ displayName: "林风（少年）", heightClass: "child" });
  });
});

describe("P10A camera commands", () => {
  it("derives yaw/pitch/height and re-aims without storing a second orientation", () => {
    const state = empty();
    const angles = cameraAngles(state);
    expect(angles.yawDeg).toBe(0);
    expect(angles.heightM).toBe(1.6);
    const aimed = setCameraAim(state, { yawDeg: 30, pitchDeg: -10 }).state;
    const after = cameraAngles(aimed);
    expect(after.yawDeg).toBeCloseTo(30, 4);
    expect(after.pitchDeg).toBeCloseTo(-10, 4);
    expect(Object.keys(aimed.camera).sort()).toEqual(Object.keys(state.camera).sort());
  });
  it("lets the camera rise above the ceiling (D047) but not leave the scene", () => {
    const high = setCameraHeight(empty(), 4.5).state;
    expect(high.camera.position[1]).toBe(4.5);
    const capped = setCameraHeight(empty(), 50);
    expect(capped.state.camera.position[1]).toBe(STORYBOARD_CAMERA_BOUNDS.y.max);
    expect(capped.warnings[0]).toContain("边界");
  });
  it("stops the camera before it walks into a role", () => {
    const state = withCast(1);
    const lin = state.cast[0].position;
    const moved = moveCamera(state, [lin[0], 1.6, lin[2]]).state;
    expect(
      Math.hypot(moved.camera.position[0] - lin[0], moved.camera.position[2] - lin[2]),
    ).toBeGreaterThanOrEqual(0.4);
  });
  it("clamps focal length and refuses degenerate aims", () => {
    expect(setFocalLength(empty(), 500).state.camera.focalLengthMm).toBe(200);
    const p = empty().camera.position;
    expect(aimCameraAt(empty(), [p[0], p[1], p[2] - 0.1]).warnings[0]).toContain("太近");
  });
  it("applies a P9D framing to a role and records the shot size", () => {
    const state = applyFraming(withCast(1), {
      rosterId: "lin",
      shotSize: "close_up",
      angle: "low",
    }).state;
    expect(state.camera.shotSize).toBe("close_up");
    expect(cameraAngles(state).pitchDeg).toBeCloseTo(20, 3);
  });
  it("POV puts the camera at the viewer's (child) eye height", () => {
    const state = setPointOfView(withCast(3), "wen").state;
    const camera = resolveStoryboardCamera(state);
    expect(camera.position[1]).toBeCloseTo(1.56 * 0.72, 6);
    expect(setPointOfView(state, null).state.camera.viewpointRosterId).toBeUndefined();
  });
});

describe("P10A axis and template baseline", () => {
  async function ots(): Promise<StoryboardShotState> {
    const template = (await loadRealContent()).contentTemplates.find(
      (candidate) => candidate.id === "dialogue_ots_a_to_b",
    )!;
    let state = empty();
    state = addCastMember(state, roles[0]).state;
    state = addCastMember(state, roles[1]).state;
    return applySlotPreset(state, contentTemplateToSlotPreset(template)).state;
  }
  it("warns (non-blocking) when the camera crosses the template's established axis", async () => {
    const state = await ots();
    expect(state.axisRoleIds).toEqual(["lin", "yu"]);
    expect(axisCrossing(state).crossed).toBe(false);
    const crossed = moveCamera(state, [-2.15, 1.45, -1.2]).state;
    const result = axisCrossing(crossed);
    expect(result.crossed).toBe(true);
    expect(result.side).toBe(-result.referenceSide!);
  });
  it("uses a previous-shot reference for free compositions and nothing without an axis", () => {
    let state = withCast(2);
    expect(axisCrossing(state).crossed).toBe(false);
    state = setAxis(state, ["lin", "yu"]).state;
    const [a, b] = [state.cast[0].position, state.cast[1].position];
    const reference = { a, b, cameraPosition: [0, 1.6, -2] as [number, number, number] };
    expect(axisCrossing(state, reference).crossed).toBe(true);
    expect(() => setAxis(state, ["lin", "lin"])).toThrow();
  });
  it("tracks modified status, lists deviations and resets to the applied snapshot", async () => {
    const state = await ots();
    expect(isModifiedFromTemplate(state)).toBe(false);
    expect(templateDeviations(state)).toEqual([]);
    const edited = setFocalLength(moveCastMember(state, "yu", [1.2, 0, 0.4]).state, 50).state;
    expect(isModifiedFromTemplate(edited)).toBe(true);
    const deviations = templateDeviations(edited);
    expect(deviations).toContain("camera.focalLengthMm: 75 -> 50");
    expect(deviations.some((line) => line.startsWith("cast.小雨.position"))).toBe(true);
    const reset = resetToTemplate(edited).state;
    expect(isModifiedFromTemplate(reset)).toBe(false);
    const fewer = resetToTemplate(removeCastMember(edited, "yu").state);
    expect(fewer.warnings[0]).toContain("小雨");
    expect(fewer.state.cast).toHaveLength(1);
  });
});

describe("stopAtBoundary", () => {
  it("returns the farthest allowed point and the start when blocked immediately", () => {
    const allowed = (point: [number, number, number]) => point[0] <= 1;
    const result = stopAtBoundary([0, 0, 0], [2, 0, 0], allowed);
    expect(result.stopped).toBe(true);
    expect(result.point[0]).toBeCloseTo(1, 5);
    expect(stopAtBoundary([0, 0, 0], [2, 0, 0], () => false).point).toEqual([0, 0, 0]);
  });
});
