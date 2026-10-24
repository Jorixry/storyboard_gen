/**
 * P9D: deterministic shot-size / camera-angle modifiers. Given one subject and
 * the direction the camera should come from, derive a camera position/target
 * that frames the subject at the requested size and angle, then stop at the
 * room's engineering bounds instead of leaving the room.
 *
 * ENGINEERING VALUES, NOT DIRECTOR RULES: the frame heights, headroom and
 * pitch angles below are provisional geometry chosen to reproduce common
 * framing definitions (knowledge graph L1 names). They are recorded in
 * docs/OPEN_QUESTIONS.md for director calibration and must not be presented
 * as professional rules.
 *
 * Pure: no React/Three.js/provider imports.
 */
import { verticalFovRad } from "./camera-math";
import { ADULT_EYE_HEIGHT_M, CAST_HEIGHT_SCALE } from "./storyboard-shot";
import { STORYBOARD_CAMERA_BOUNDS, clampCameraPoint } from "./storyboard-constraints";
import type { AspectRatio, ShotSize, Vec3 } from "./schemas";

/** Head top of the generic adult mannequin (stage MANNEQUIN head centre 1.56 + radius). */
export const ADULT_HEAD_TOP_M = 1.67;

export interface ShotSizeFraming {
  labelZh: string;
  /** Vertical extent of the subject covered by the frame at the subject plane (adult, metres). */
  frameHeightM: number;
  /** Space above the head top, as a fraction of the frame height. */
  headroomFraction: number;
}

/** 知识图谱景别名称 → 工程取景高度（成人；儿童按身高档等比缩放）。 */
export const SHOT_SIZE_FRAMING: Record<
  Exclude<ShotSize, "medium_two_shot" | "insert">,
  ShotSizeFraming
> = {
  wide: { labelZh: "远景", frameHeightM: 4.2, headroomFraction: 0.3 },
  full: { labelZh: "全景", frameHeightM: 2.1, headroomFraction: 0.1 },
  medium_long: { labelZh: "中全景", frameHeightM: 1.45, headroomFraction: 0.08 },
  medium: { labelZh: "中景", frameHeightM: 1.0, headroomFraction: 0.08 },
  medium_close_up: { labelZh: "近景", frameHeightM: 0.7, headroomFraction: 0.07 },
  close_up: { labelZh: "特写", frameHeightM: 0.42, headroomFraction: 0.04 },
  extreme_close_up: { labelZh: "大特写", frameHeightM: 0.18, headroomFraction: -0.2 },
};
export type FramingShotSize = keyof typeof SHOT_SIZE_FRAMING;

export interface CameraAngle {
  labelZh: string;
  /** Pitch of the view direction in degrees: positive looks up, negative looks down. */
  pitchDeg: number;
}

/** 知识图谱机位角度 → 工程俯仰角。鸟瞰/顶拍属后续高机位批次（D047）。 */
export const CAMERA_ANGLES = {
  eye_level: { labelZh: "平视", pitchDeg: 0 },
  high: { labelZh: "高机位（俯拍）", pitchDeg: -25 },
  low: { labelZh: "低机位（仰拍）", pitchDeg: 20 },
  worm: { labelZh: "虫视（极低仰拍）", pitchDeg: 45 },
} as const satisfies Record<string, CameraAngle>;
export type CameraAngleId = keyof typeof CAMERA_ANGLES;

export interface FramingInput {
  subjectPosition: Vec3;
  heightClass: keyof typeof CAST_HEIGHT_SCALE;
  /** Horizontal direction FROM the subject TO the camera, degrees (0 = camera on +z side). */
  azimuthDeg: number;
  shotSize: FramingShotSize;
  angle: CameraAngleId;
  focalLengthMm: number;
  aspectRatio: AspectRatio;
}

export interface FramingResult {
  position: Vec3;
  target: Vec3;
  /** The camera hit the room bounds and stopped; the framing is tighter/looser than requested. */
  clamped: boolean;
  warnings: string[];
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export function frameSubject(input: FramingInput): FramingResult {
  const framing = SHOT_SIZE_FRAMING[input.shotSize];
  const scale = CAST_HEIGHT_SCALE[input.heightClass];
  const frameHeight = framing.frameHeightM * scale;
  const headTop = ADULT_HEAD_TOP_M * scale;
  // Frame top sits headroom above the head; extreme close-ups crop into the head.
  const frameTop = headTop + framing.headroomFraction * frameHeight;
  const centreY = Math.max(frameTop - frameHeight / 2, 0.05);
  const halfFov = verticalFovRad(input.focalLengthMm, input.aspectRatio) / 2;
  const distance = frameHeight / 2 / Math.tan(halfFov);
  const pitch = (CAMERA_ANGLES[input.angle].pitchDeg * Math.PI) / 180;
  const azimuth = (input.azimuthDeg * Math.PI) / 180;
  const target: Vec3 = [input.subjectPosition[0], centreY, input.subjectPosition[2]];
  const desired: Vec3 = [
    target[0] + Math.sin(azimuth) * Math.cos(pitch) * distance,
    target[1] - Math.sin(pitch) * distance,
    target[2] + Math.cos(azimuth) * Math.cos(pitch) * distance,
  ];
  const position = clampCameraPoint(desired);
  const clamped = position.some((value, index) => Math.abs(value - desired[index]) > 1e-9);
  const warnings = clamped
    ? [
        `相机已在房间边界停住（${framing.labelZh} · ${CAMERA_ANGLES[input.angle].labelZh}）；取景与所选景别不完全一致，可换方向或焦段。`,
      ]
    : [];
  return {
    position: position.map(round) as Vec3,
    target: target.map(round) as Vec3,
    clamped,
    warnings,
  };
}

export { STORYBOARD_CAMERA_BOUNDS, ADULT_EYE_HEIGHT_M };
