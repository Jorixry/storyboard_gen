/**
 * Engineering constraints for the storyboard (v2) editor, generalized to any
 * cast size (P9B1/P10A, D041/D043/D047). Values derive from
 * engineering-constraints.ts; the only extension is the camera height, which
 * may pass above the 2.8 m ceiling (D047: the ceiling is hidden from the
 * camera view). These are ENGINEERING bounds, not director-approved ranges.
 *
 * Pure: no React/Three.js/provider imports.
 */
import {
  CAMERA_POSITION_X_RANGE_M,
  CAMERA_POSITION_Z_RANGE_M,
  CHARACTER_POSITION_X_RANGE_M,
  CHARACTER_POSITION_Z_RANGE_M,
  MIN_CAMERA_TARGET_DISTANCE_M,
  MIN_CHARACTER_SEPARATION_M,
  type LinearRange,
} from "./engineering-constraints";
import type { Vec3 } from "./schemas";
import type { CastMember, StoryboardShotState } from "./storyboard-shot";

export const STORYBOARD_CAMERA_BOUNDS = {
  x: CAMERA_POSITION_X_RANGE_M,
  /** Above the ceiling is allowed (D047); 6 m keeps high angles inside the scene scale. */
  y: { min: 0.3, max: 6.0 } as LinearRange,
  z: CAMERA_POSITION_Z_RANGE_M,
} as const;

export const CAST_BOUNDS = {
  x: CHARACTER_POSITION_X_RANGE_M,
  z: CHARACTER_POSITION_Z_RANGE_M,
} as const;

/**
 * Minimum horizontal distance between the camera and any visible cast member
 * (mannequin base radius 0.22 m plus clearance). The POV viewer is exempt: the
 * camera IS that role's eyes.
 */
export const MIN_CAMERA_CAST_DISTANCE_M = 0.4;

export { MIN_CAMERA_TARGET_DISTANCE_M, MIN_CHARACTER_SEPARATION_M };

const clamp = (value: number, range: LinearRange) =>
  Math.min(range.max, Math.max(range.min, value));

export function clampCameraPoint(point: Vec3): Vec3 {
  return [
    clamp(point[0], STORYBOARD_CAMERA_BOUNDS.x),
    clamp(point[1], STORYBOARD_CAMERA_BOUNDS.y),
    clamp(point[2], STORYBOARD_CAMERA_BOUNDS.z),
  ];
}

export function clampCastPosition(position: Vec3): Vec3 {
  return [clamp(position[0], CAST_BOUNDS.x), 0, clamp(position[2], CAST_BOUNDS.z)];
}

const horizontal = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0] - b[0], a[2] - b[2]);

export interface ConstraintIssue {
  code:
    | "cast_outside_room"
    | "cast_too_close"
    | "camera_outside_bounds"
    | "camera_too_close_to_cast"
    | "camera_target_too_close";
  message: string;
  rosterIds: string[];
}

const inside = (value: number, range: LinearRange) =>
  value >= range.min - 1e-9 && value <= range.max + 1e-9;

/** Every violated engineering constraint of a v2 state (empty when valid). */
export function storyboardConstraintIssues(state: StoryboardShotState): ConstraintIssue[] {
  const issues: ConstraintIssue[] = [];
  state.cast.forEach((member, index) => {
    if (!inside(member.position[0], CAST_BOUNDS.x) || !inside(member.position[2], CAST_BOUNDS.z)) {
      issues.push({
        code: "cast_outside_room",
        message: `${member.displayName} 在房间范围外`,
        rosterIds: [member.rosterId],
      });
    }
    for (const other of state.cast.slice(index + 1)) {
      if (horizontal(member.position, other.position) < MIN_CHARACTER_SEPARATION_M - 1e-9) {
        issues.push({
          code: "cast_too_close",
          message: `${member.displayName} 与 ${other.displayName} 距离小于 ${MIN_CHARACTER_SEPARATION_M} 米`,
          rosterIds: [member.rosterId, other.rosterId],
        });
      }
    }
  });
  const camera = state.camera;
  if (
    !inside(camera.position[0], STORYBOARD_CAMERA_BOUNDS.x) ||
    !inside(camera.position[1], STORYBOARD_CAMERA_BOUNDS.y) ||
    !inside(camera.position[2], STORYBOARD_CAMERA_BOUNDS.z)
  ) {
    issues.push({ code: "camera_outside_bounds", message: "相机超出可用范围", rosterIds: [] });
  }
  if (camera.viewpointRosterId === undefined) {
    for (const member of state.cast) {
      if (horizontal(camera.position, member.position) < MIN_CAMERA_CAST_DISTANCE_M - 1e-9) {
        issues.push({
          code: "camera_too_close_to_cast",
          message: `相机离 ${member.displayName} 太近`,
          rosterIds: [member.rosterId],
        });
      }
    }
  }
  const [px, py, pz] = camera.position;
  const [tx, ty, tz] = camera.target;
  if (Math.hypot(tx - px, ty - py, tz - pz) < MIN_CAMERA_TARGET_DISTANCE_M - 1e-9) {
    issues.push({ code: "camera_target_too_close", message: "取景点离相机太近", rosterIds: [] });
  }
  return issues;
}

/** True when `position` is a legal footprint for `rosterId` against the others and the camera. */
export function castPositionAllowed(
  state: StoryboardShotState,
  rosterId: string,
  position: Vec3,
): boolean {
  if (!inside(position[0], CAST_BOUNDS.x) || !inside(position[2], CAST_BOUNDS.z)) return false;
  const others = state.cast.filter((member: CastMember) => member.rosterId !== rosterId);
  if (others.some((other) => horizontal(other.position, position) < MIN_CHARACTER_SEPARATION_M))
    return false;
  const isViewer = state.camera.viewpointRosterId === rosterId;
  if (
    !isViewer &&
    state.camera.viewpointRosterId === undefined &&
    horizontal(state.camera.position, position) < MIN_CAMERA_CAST_DISTANCE_M
  )
    return false;
  return true;
}

/** True when the camera may stand at `position` (bounds + clearance to visible cast). */
export function cameraPositionAllowed(state: StoryboardShotState, position: Vec3): boolean {
  if (
    !inside(position[0], STORYBOARD_CAMERA_BOUNDS.x) ||
    !inside(position[1], STORYBOARD_CAMERA_BOUNDS.y) ||
    !inside(position[2], STORYBOARD_CAMERA_BOUNDS.z)
  )
    return false;
  return state.cast.every(
    (member) =>
      member.rosterId === state.camera.viewpointRosterId ||
      horizontal(member.position, position) >= MIN_CAMERA_CAST_DISTANCE_M,
  );
}

/**
 * "Stop at the boundary" (D043): walk from `from` toward `to` and return the
 * farthest point along the segment that `allowed` accepts. Deterministic
 * bisection; returns `from` when even the first step is blocked.
 */
export function stopAtBoundary(
  from: Vec3,
  to: Vec3,
  allowed: (point: Vec3) => boolean,
): { point: Vec3; stopped: boolean } {
  const lerp = (t: number): Vec3 => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
  if (allowed(to)) return { point: to, stopped: false };
  // Sample first so a blocked middle (e.g. passing through another role) stops before it.
  const samples = 64;
  let lastGood = 0;
  for (let step = 1; step <= samples; step += 1) {
    if (!allowed(lerp(step / samples))) break;
    lastGood = step / samples;
  }
  let low = lastGood;
  let high = Math.min(1, lastGood + 1 / samples);
  for (let iteration = 0; iteration < 30; iteration += 1) {
    const middle = (low + high) / 2;
    if (allowed(lerp(middle))) low = middle;
    else high = middle;
  }
  const point = lerp(low).map((value) => Math.round(value * 1e6) / 1e6) as Vec3;
  return { point: allowed(point) ? point : from, stopped: true };
}
