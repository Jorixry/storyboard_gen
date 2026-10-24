/**
 * P10A: editing commands for the storyboard (v2) shot state (D041–D044,
 * D047). Every command is pure: it validates its input, returns a NEW state
 * plus non-blocking warnings, and never mutates the argument. Constraint
 * violations stop at the boundary (D043) instead of throwing, so a drag
 * sequence always ends in a valid state.
 *
 * Framework-independent: no React/Three.js/provider imports.
 */
import { canonicalJson } from "./shot-state";
import {
  ADULT_EYE_HEIGHT_M,
  CAST_HEIGHT_SCALE,
  MAX_CAST,
  resolveCastYaw,
  resolveStoryboardCamera,
  storyboardShotSchema,
  type CastMember,
  type RosterEntry,
  type StoryboardShotState,
} from "./storyboard-shot";
import {
  MIN_CAMERA_TARGET_DISTANCE_M,
  STORYBOARD_CAMERA_BOUNDS,
  cameraPositionAllowed,
  castPositionAllowed,
  clampCameraPoint,
  clampCastPosition,
  stopAtBoundary,
} from "./storyboard-constraints";
import { frameSubject, type CameraAngleId, type FramingShotSize } from "./framing";
import { FOCAL_LENGTH_MAX_MM, FOCAL_LENGTH_MIN_MM, type ShotSize, type Vec3 } from "./schemas";
import { STAGING_POSITIONS } from "./slot-preset";

export interface CommandResult {
  state: StoryboardShotState;
  warnings: string[];
}

const parse = (state: StoryboardShotState) => storyboardShotSchema.parse(state);
const ok = (state: StoryboardShotState, warnings: string[] = []): CommandResult => ({
  state: parse(state),
  warnings,
});

/** Wraps any finite angle into (-180, 180]. */
export function normalizeYaw(degrees: number): number {
  if (!Number.isFinite(degrees)) throw new Error("yaw must be finite");
  const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  const result = wrapped === -180 ? 180 : wrapped;
  return Math.round(result * 1e6) / 1e6 || 0;
}

function member(state: StoryboardShotState, rosterId: string): CastMember {
  const found = state.cast.find((candidate) => candidate.rosterId === rosterId);
  if (!found) throw new Error(`角色不在当前镜头中：${rosterId}`);
  return found;
}

// ---------------------------------------------------------------------------
// Cast
// ---------------------------------------------------------------------------

/**
 * Adds a roster role to the shot (D041). The role enters at the first free
 * front-of-room spot facing the camera, never overlapping anyone; the MAX_CAST
 * limit is a product rule and refuses with a message.
 */
export function addCastMember(input: StoryboardShotState, role: RosterEntry): CommandResult {
  const state = parse(input);
  if (state.cast.some((candidate) => candidate.rosterId === role.id))
    throw new Error(`${role.displayName} 已在镜头中`);
  if (state.cast.length >= MAX_CAST) throw new Error(`每个镜头最多 ${MAX_CAST} 个角色`);
  const candidates: Vec3[] = [
    [0, 0, 0],
    [-1, 0, 0],
    [1, 0, 0],
    [-2, 0, 0],
    [2, 0, 0],
    [0, 0, -1],
    [-1, 0, -1],
    [1, 0, -1],
    ...STAGING_POSITIONS,
  ];
  const draft = { ...state };
  const spot = candidates.find((position) => castPositionAllowed(draft, role.id, position));
  if (!spot) throw new Error("房间内没有空位");
  const yawToCamera = normalizeYaw(
    (Math.atan2(state.camera.position[0] - spot[0], state.camera.position[2] - spot[2]) * 180) /
      Math.PI,
  );
  state.cast = [
    ...state.cast,
    {
      rosterId: role.id,
      displayName: role.displayName,
      heightClass: role.heightClass,
      position: [...spot],
      facing: { mode: "free", yawDeg: yawToCamera },
      staged: false,
    },
  ];
  return ok(state);
}

/**
 * Removes a role. Anyone looking at it keeps their last resolved facing; a POV
 * on it keeps the last resolved camera; the axis and slot binding drop it.
 * The template's applied snapshot is history and stays untouched.
 */
export function removeCastMember(input: StoryboardShotState, rosterId: string): CommandResult {
  const state = parse(input);
  member(state, rosterId);
  const warnings: string[] = [];
  if (state.camera.viewpointRosterId === rosterId) {
    const resolved = resolveStoryboardCamera(state);
    state.camera = { ...resolved };
    delete state.camera.viewpointRosterId;
    warnings.push("已退出主观镜头，相机停在原视点位置。");
  }
  state.cast = state.cast
    .map((other) =>
      other.facing.mode === "lookAt" && other.facing.rosterId === rosterId
        ? {
            ...other,
            facing: {
              mode: "free" as const,
              yawDeg: normalizeYaw(resolveCastYaw(other, state.cast)),
            },
          }
        : other,
    )
    .filter((other) => other.rosterId !== rosterId);
  if (state.axisRoleIds?.includes(rosterId)) delete state.axisRoleIds;
  if (state.templateRef) {
    state.templateRef = {
      ...state.templateRef,
      slotBindings: state.templateRef.slotBindings.filter(
        (binding) => binding.rosterId !== rosterId,
      ),
    };
  }
  return ok(state, warnings);
}

/** Drag a role on the floor plan; stops at walls, other roles and the camera (D043). */
export function moveCastMember(
  input: StoryboardShotState,
  rosterId: string,
  desired: Vec3,
): CommandResult {
  const state = parse(input);
  const current = member(state, rosterId);
  const goal = clampCastPosition([desired[0], 0, desired[2]]);
  const { point, stopped } = stopAtBoundary(current.position, goal, (position) =>
    castPositionAllowed(state, rosterId, position),
  );
  // Separation >= 0.6 m also keeps look-at directions defined.
  const moved = { ...current, position: [point[0], 0, point[2]] as Vec3, staged: false };
  state.cast = state.cast.map((other) => (other.rosterId === rosterId ? moved : other));
  const clampedByWall = goal[0] !== desired[0] || goal[2] !== desired[2];
  return ok(state, stopped || clampedByWall ? ["已在边界停住。"] : []);
}

/** Free facing angle (0 = facing +z, toward the default camera). Clears look-at following. */
export function setCastYaw(
  input: StoryboardShotState,
  rosterId: string,
  yawDeg: number,
): CommandResult {
  const state = parse(input);
  member(state, rosterId);
  state.cast = state.cast.map((other) =>
    other.rosterId === rosterId
      ? { ...other, facing: { mode: "free" as const, yawDeg: normalizeYaw(yawDeg) } }
      : other,
  );
  return ok(state);
}

/** Look-at following (D043): facing tracks the target's position; null returns to free facing. */
export function setCastLookAt(
  input: StoryboardShotState,
  rosterId: string,
  targetId: string | null,
): CommandResult {
  const state = parse(input);
  const current = member(state, rosterId);
  if (targetId === null) {
    const yaw = normalizeYaw(resolveCastYaw(current, state.cast));
    state.cast = state.cast.map((other) =>
      other.rosterId === rosterId
        ? { ...other, facing: { mode: "free" as const, yawDeg: yaw } }
        : other,
    );
    return ok(state);
  }
  if (targetId === rosterId) throw new Error("角色不能看向自己");
  member(state, targetId);
  state.cast = state.cast.map((other) =>
    other.rosterId === rosterId
      ? { ...other, facing: { mode: "lookAt" as const, rosterId: targetId } }
      : other,
  );
  return ok(state);
}

/** Turns a role to face the camera (free facing). */
export function faceCamera(input: StoryboardShotState, rosterId: string): CommandResult {
  const state = parse(input);
  const current = member(state, rosterId);
  const camera = resolveStoryboardCamera(state);
  return setCastYaw(
    state,
    rosterId,
    (Math.atan2(
      camera.position[0] - current.position[0],
      camera.position[2] - current.position[2],
    ) *
      180) /
      Math.PI,
  );
}

// ---------------------------------------------------------------------------
// Camera (position/target stay canonical; height/yaw/pitch are derived views)
// ---------------------------------------------------------------------------

export interface CameraAngles {
  /** Horizontal view direction, degrees; 0 looks toward -z (into the room from the default camera). */
  yawDeg: number;
  /** Positive looks up. */
  pitchDeg: number;
  heightM: number;
  distanceM: number;
}

export function cameraAngles(state: StoryboardShotState): CameraAngles {
  const camera = resolveStoryboardCamera(state);
  const dx = camera.target[0] - camera.position[0];
  const dy = camera.target[1] - camera.position[1];
  const dz = camera.target[2] - camera.position[2];
  const horizontal = Math.hypot(dx, dz);
  return {
    yawDeg: normalizeYaw((Math.atan2(dx, -dz) * 180) / Math.PI),
    pitchDeg: (Math.atan2(dy, horizontal) * 180) / Math.PI,
    heightM: camera.position[1],
    distanceM: Math.hypot(dx, dy, dz),
  };
}

function leavePov(state: StoryboardShotState): StoryboardShotState {
  if (state.camera.viewpointRosterId === undefined) return state;
  const resolved = resolveStoryboardCamera(state);
  const camera = { ...resolved };
  delete camera.viewpointRosterId;
  return { ...state, camera };
}

/** Moves the camera keeping its view direction; stops at bounds and at visible cast. */
export function moveCamera(input: StoryboardShotState, desired: Vec3): CommandResult {
  const state = leavePov(parse(input));
  const goal = clampCameraPoint(desired);
  const { point, stopped } = stopAtBoundary(state.camera.position, goal, (position) =>
    cameraPositionAllowed(state, position),
  );
  const delta = point.map((value, index) => value - state.camera.position[index]);
  state.camera = {
    ...state.camera,
    position: point,
    target: state.camera.target.map((value, index) => value + delta[index]) as Vec3,
  };
  const clamped = goal.some((value, index) => value !== desired[index]);
  return ok(state, stopped || clamped ? ["相机已在边界停住。"] : []);
}

/** Sets yaw/pitch (derived controls) by re-aiming the target at the current distance. */
export function setCameraAim(
  input: StoryboardShotState,
  aim: { yawDeg?: number; pitchDeg?: number },
): CommandResult {
  const state = leavePov(parse(input));
  const current = cameraAngles(state);
  const yaw = ((aim.yawDeg ?? current.yawDeg) * Math.PI) / 180;
  const pitchDeg = Math.max(-89, Math.min(89, aim.pitchDeg ?? current.pitchDeg));
  const pitch = (pitchDeg * Math.PI) / 180;
  const distance = Math.max(current.distanceM, MIN_CAMERA_TARGET_DISTANCE_M + 0.7);
  const p = state.camera.position;
  state.camera = {
    ...state.camera,
    target: [
      round(p[0] + Math.sin(yaw) * Math.cos(pitch) * distance),
      round(p[1] + Math.sin(pitch) * distance),
      round(p[2] - Math.cos(yaw) * Math.cos(pitch) * distance),
    ],
  };
  return ok(state);
}

/** Camera height slider: moves position and target together (keeps pitch). */
export function setCameraHeight(input: StoryboardShotState, heightM: number): CommandResult {
  const state = leavePov(parse(input));
  const p = state.camera.position;
  return moveCamera(state, [p[0], heightM, p[2]]);
}

/** Points the camera at a world point (top-view "view direction" drag). */
export function aimCameraAt(input: StoryboardShotState, point: Vec3): CommandResult {
  const state = leavePov(parse(input));
  const p = state.camera.position;
  const distance = Math.hypot(point[0] - p[0], point[1] - p[1], point[2] - p[2]);
  if (distance < MIN_CAMERA_TARGET_DISTANCE_M) return ok(state, ["取景点离相机太近，未改变。"]);
  state.camera = { ...state.camera, target: [...point] };
  return ok(state);
}

export function setFocalLength(input: StoryboardShotState, focalLengthMm: number): CommandResult {
  const state = parse(input);
  if (!Number.isFinite(focalLengthMm)) throw new Error("焦距必须是数字");
  const clamped = Math.min(FOCAL_LENGTH_MAX_MM, Math.max(FOCAL_LENGTH_MIN_MM, focalLengthMm));
  state.camera = { ...state.camera, focalLengthMm: clamped };
  return ok(state, clamped === focalLengthMm ? [] : ["焦距已限制在 12–200mm。"]);
}

export function setShotSizeLabel(input: StoryboardShotState, shotSize: ShotSize): CommandResult {
  const state = parse(input);
  state.camera = { ...state.camera, shotSize };
  return ok(state);
}

/**
 * P9D modifiers: frame one role at a shot size and angle, approaching from the
 * current camera side. Records the shot size on the camera.
 */
export function applyFraming(
  input: StoryboardShotState,
  options: { rosterId: string; shotSize: FramingShotSize; angle: CameraAngleId },
): CommandResult {
  const state = leavePov(parse(input));
  const subject = member(state, options.rosterId);
  const azimuthDeg =
    (Math.atan2(
      state.camera.position[0] - subject.position[0],
      state.camera.position[2] - subject.position[2],
    ) *
      180) /
    Math.PI;
  const framed = frameSubject({
    subjectPosition: subject.position,
    heightClass: subject.heightClass,
    azimuthDeg,
    shotSize: options.shotSize,
    angle: options.angle,
    focalLengthMm: state.camera.focalLengthMm,
    aspectRatio: state.aspectRatio,
  });
  const warnings = [...framed.warnings];
  const blocked = state.cast.some(
    (other) =>
      Math.hypot(other.position[0] - framed.position[0], other.position[2] - framed.position[2]) <
      0.4,
  );
  if (blocked) warnings.push("相机位置与其他角色重叠，请换方向。");
  state.camera = {
    ...state.camera,
    position: framed.position,
    target: framed.target,
    shotSize: options.shotSize,
  };
  return ok(state, warnings);
}

/** Character-eye POV (D043): camera at the role's eyes; the role is hidden in camera view. */
export function setPointOfView(input: StoryboardShotState, rosterId: string | null): CommandResult {
  const state = parse(input);
  if (rosterId === null) return ok(leavePov(state));
  const viewer = member(state, rosterId);
  const eyeY = ADULT_EYE_HEIGHT_M * CAST_HEIGHT_SCALE[viewer.heightClass];
  // Level gaze along the role's facing, then let resolveStoryboardCamera keep it in sync.
  const yaw = (resolveCastYaw(viewer, state.cast) * Math.PI) / 180;
  state.camera = {
    ...state.camera,
    position: [viewer.position[0], eyeY, viewer.position[2]],
    target: [viewer.position[0] + Math.sin(yaw), eyeY, viewer.position[2] + Math.cos(yaw)],
    viewpointRosterId: rosterId,
  };
  delete state.axisRoleIds;
  return ok(state, ["主观镜头：视点角色在相机画面中隐藏，俯视图仍显示。"]);
}

// ---------------------------------------------------------------------------
// 180° axis (D043): non-blocking warning only
// ---------------------------------------------------------------------------

export function setAxis(input: StoryboardShotState, pair: [string, string] | null): CommandResult {
  const state = parse(input);
  if (pair === null) {
    delete state.axisRoleIds;
    return ok(state);
  }
  member(state, pair[0]);
  member(state, pair[1]);
  if (pair[0] === pair[1]) throw new Error("轴线需要两个不同的角色");
  state.axisRoleIds = pair;
  return ok(state);
}

/** Side of the A→B axis line a point lies on: 1, -1, or 0 when on the line. */
export function axisSide(a: Vec3, b: Vec3, point: Vec3): 1 | -1 | 0 {
  const cross = (b[0] - a[0]) * (point[2] - a[2]) - (b[2] - a[2]) * (point[0] - a[0]);
  if (Math.abs(cross) < 1e-9) return 0;
  return cross > 0 ? 1 : -1;
}

/**
 * The established side for this shot's axis: the template's applied camera
 * when the template bound both axis roles, else the supplied reference (the
 * previous shot of the storyboard with the same pair), else none.
 */
export function axisCrossing(
  state: StoryboardShotState,
  reference?: { cameraPosition: Vec3; a: Vec3; b: Vec3 },
): { crossed: boolean; side: 1 | -1 | 0; referenceSide: 1 | -1 | 0 | null } {
  if (!state.axisRoleIds || state.camera.viewpointRosterId !== undefined)
    return { crossed: false, side: 0, referenceSide: null };
  const [aId, bId] = state.axisRoleIds;
  const a = member(state, aId).position;
  const b = member(state, bId).position;
  const side = axisSide(a, b, resolveStoryboardCamera(state).position);
  let referenceSide: 1 | -1 | 0 | null = null;
  const snapshot = state.templateRef?.appliedSnapshot;
  const snapA = snapshot?.cast.find((role) => role.rosterId === aId);
  const snapB = snapshot?.cast.find((role) => role.rosterId === bId);
  if (snapshot && snapA && snapB) {
    referenceSide = axisSide(snapA.position, snapB.position, snapshot.camera.position);
  } else if (reference) {
    referenceSide = axisSide(reference.a, reference.b, reference.cameraPosition);
  }
  return {
    crossed: referenceSide !== null && referenceSide !== 0 && side !== 0 && side !== referenceSide,
    side,
    referenceSide,
  };
}

// ---------------------------------------------------------------------------
// Template baseline: modified / reset (D042)
// ---------------------------------------------------------------------------

function geometryOf(state: StoryboardShotState) {
  return {
    aspectRatio: state.aspectRatio,
    camera: state.camera,
    cast: state.cast,
    semantics: state.semantics,
  };
}

/** "已修改": the current geometry differs from the template's applied snapshot. */
export function isModifiedFromTemplate(state: StoryboardShotState): boolean {
  const snapshot = state.templateRef?.appliedSnapshot;
  if (!snapshot) return false;
  return canonicalJson(geometryOf(state)) !== canonicalJson(snapshot);
}

/** Field-level differences from the applied template snapshot (`path: before -> after`). */
export function templateDeviations(state: StoryboardShotState): string[] {
  const snapshot = state.templateRef?.appliedSnapshot;
  if (!snapshot) return [];
  const lines: string[] = [];
  const walk = (path: string, before: unknown, after: unknown) => {
    if (canonicalJson(before) === canonicalJson(after)) return;
    if (
      before !== null &&
      after !== null &&
      typeof before === "object" &&
      typeof after === "object" &&
      !Array.isArray(before) &&
      !Array.isArray(after)
    ) {
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
      for (const key of keys)
        walk(
          path ? `${path}.${key}` : key,
          (before as Record<string, unknown>)[key],
          (after as Record<string, unknown>)[key],
        );
      return;
    }
    lines.push(`${path}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  };
  const byRole = (cast: CastMember[]) =>
    Object.fromEntries(cast.map((role) => [role.displayName, { ...role, displayName: undefined }]));
  walk("aspectRatio", snapshot.aspectRatio, state.aspectRatio);
  walk("camera", snapshot.camera, state.camera);
  walk("cast", byRole(snapshot.cast), byRole(state.cast));
  walk("semantics", snapshot.semantics, state.semantics);
  return lines;
}

/** Restores the applied template snapshot for roles still in the shot (D042 恢复模板默认). */
export function resetToTemplate(input: StoryboardShotState): CommandResult {
  const state = parse(input);
  const snapshot = state.templateRef?.appliedSnapshot;
  if (!snapshot) throw new Error("该镜头没有套用模板");
  const present = new Set(state.cast.map((role) => role.rosterId));
  const missing = snapshot.cast.filter((role) => !present.has(role.rosterId));
  const restoredCast = state.cast.map(
    (role) => snapshot.cast.find((original) => original.rosterId === role.rosterId) ?? role,
  );
  const next: StoryboardShotState = {
    ...state,
    aspectRatio: snapshot.aspectRatio,
    camera: structuredClone(snapshot.camera),
    cast: structuredClone(restoredCast),
    semantics: structuredClone(snapshot.semantics),
  };
  if (next.camera.viewpointRosterId && !present.has(next.camera.viewpointRosterId))
    delete next.camera.viewpointRosterId;
  const warnings = missing.length
    ? [`模板中的 ${missing.map((role) => role.displayName).join("、")} 已不在镜头中，未自动补回。`]
    : [];
  return ok(next, warnings);
}

/** Leaves the template entirely (free composition); no approval is carried. */
export function detachTemplate(input: StoryboardShotState): CommandResult {
  const state = parse(input);
  delete state.templateRef;
  return ok(state);
}

export function setTextFields(
  input: StoryboardShotState,
  fields: Partial<Pick<StoryboardShotState, "sceneTag" | "actionText" | "sceneDescription">>,
): CommandResult {
  const state = parse(input);
  return ok({ ...state, ...fields });
}

export function setStyleTokens(input: StoryboardShotState, tokens: string[]): CommandResult {
  const state = parse(input);
  return ok({
    ...state,
    styleTokens: [...new Set(tokens.map((token) => token.trim()).filter(Boolean))],
  });
}

/** Syncs frozen role facts (name/height) after a roster edit; historical versions are untouched. */
export function syncRosterFacts(input: StoryboardShotState, role: RosterEntry): CommandResult {
  const state = parse(input);
  state.cast = state.cast.map((other) =>
    other.rosterId === role.id
      ? { ...other, displayName: role.displayName, heightClass: role.heightClass }
      : other,
  );
  return ok(state);
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export { STORYBOARD_CAMERA_BOUNDS };
