"use client";

/**
 * Top-view director editor (P10B, D043). A plain SVG floor plan of the
 * dialogue room: x to the right, z downward (the default camera stands at the
 * bottom). Drags call the pure P10A commands, so every gesture ends in a
 * valid state (stops at walls, other roles and the camera). Rendering is a
 * pure function of the shot state; nothing here is stored.
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { verticalFovRad } from "@/domain/camera-math";
import {
  aimCameraAt,
  axisCrossing,
  moveCamera,
  moveCastMember,
  setCastYaw,
  type CommandResult,
} from "@/domain/storyboard-commands";
import { CAST_BOUNDS } from "@/domain/storyboard-constraints";
import {
  resolveCastYaw,
  resolveStoryboardCamera,
  type StoryboardShotState,
} from "@/domain/storyboard-shot";
import { STAGING_POSITIONS } from "@/domain/slot-preset";
import { DIALOGUE_ROOM } from "@/features/rendering/stage-projection";

export type Selection = { kind: "camera" } | { kind: "role"; rosterId: string } | null;

export const ROLE_COLORS = ["#7d8fa3", "#a3877d", "#9aa88a"];

const SCALE = 70; // px per metre
const PAD = 0.35; // metres of margin around the room
const MIN_X = DIALOGUE_ROOM.centerX - DIALOGUE_ROOM.widthX / 2 - PAD;
const MIN_Z = DIALOGUE_ROOM.centerZ - DIALOGUE_ROOM.depthZ / 2 - PAD;
const WIDTH = (DIALOGUE_ROOM.widthX + PAD * 2) * SCALE;
const HEIGHT = (DIALOGUE_ROOM.depthZ + PAD * 2) * SCALE;

const sx = (x: number) => (x - MIN_X) * SCALE;
const sz = (z: number) => (z - MIN_Z) * SCALE;

type Drag =
  | { kind: "role"; rosterId: string }
  | { kind: "facing"; rosterId: string }
  | { kind: "camera" }
  | { kind: "aim" };

export function TopView({
  state,
  selection,
  onSelect,
  onCommand,
  axisReference,
}: {
  state: StoryboardShotState;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onCommand: (result: CommandResult) => void;
  axisReference?: Parameters<typeof axisCrossing>[1];
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const camera = resolveStoryboardCamera(state);
  const crossing = axisCrossing(state, axisReference);

  function toWorld(event: ReactPointerEvent): [number, number] | null {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return [point.x / SCALE + MIN_X, point.y / SCALE + MIN_Z];
  }

  function onMove(event: ReactPointerEvent) {
    if (!drag) return;
    const world = toWorld(event);
    if (!world) return;
    const [x, z] = world;
    try {
      if (drag.kind === "role") onCommand(moveCastMember(state, drag.rosterId, [x, 0, z]));
      else if (drag.kind === "facing") {
        const role = state.cast.find((member) => member.rosterId === drag.rosterId);
        if (!role) return;
        const yaw = (Math.atan2(x - role.position[0], z - role.position[2]) * 180) / Math.PI;
        onCommand(setCastYaw(state, drag.rosterId, yaw));
      } else if (drag.kind === "camera") {
        onCommand(moveCamera(state, [x, state.camera.position[1], z]));
      } else {
        onCommand(aimCameraAt(state, [x, camera.target[1], z]));
      }
    } catch {
      // Commands refuse impossible input (e.g. a role vanished mid-drag); keep the last state.
    }
  }

  function start(next: Drag, select: Selection) {
    return (event: ReactPointerEvent) => {
      event.stopPropagation();
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
      onSelect(select);
      setDrag(next);
    };
  }

  // Horizontal field of view wedge from the camera's focal length and frame aspect.
  const aspect = state.aspectRatio === "16:9" ? 16 / 9 : 9 / 16;
  const hfov =
    2 * Math.atan(Math.tan(verticalFovRad(camera.focalLengthMm, state.aspectRatio) / 2) * aspect);
  const heading = Math.atan2(
    camera.target[0] - camera.position[0],
    camera.target[2] - camera.position[2],
  );
  const reach = 2.2;
  const wedge = [heading - hfov / 2, heading + hfov / 2].map(
    (angle) =>
      [
        camera.position[0] + Math.sin(angle) * reach,
        camera.position[2] + Math.cos(angle) * reach,
      ] as const,
  );
  const axisRoles = state.axisRoleIds
    ?.map((id) => state.cast.find((member) => member.rosterId === id))
    .filter((member) => member !== undefined);
  const isPov = state.camera.viewpointRosterId !== undefined;

  return (
    <svg
      ref={svgRef}
      className="topview"
      data-testid="topview"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="application"
      aria-label="俯视编辑器：拖动人物、朝向箭头、相机与取景方向"
      onPointerMove={onMove}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
      onPointerDown={() => onSelect(null)}
    >
      <rect
        x={sx(DIALOGUE_ROOM.centerX - DIALOGUE_ROOM.widthX / 2)}
        y={sz(DIALOGUE_ROOM.centerZ - DIALOGUE_ROOM.depthZ / 2)}
        width={DIALOGUE_ROOM.widthX * SCALE}
        height={DIALOGUE_ROOM.depthZ * SCALE}
        className="topview-room"
      />
      {Array.from({ length: 6 }, (_, index) => (
        <line
          key={`gx${index}`}
          x1={sx(-3 + index + 1)}
          x2={sx(-3 + index + 1)}
          y1={sz(-2.5)}
          y2={sz(4.5)}
          className="topview-grid"
        />
      ))}
      {Array.from({ length: 7 }, (_, index) => (
        <line
          key={`gz${index}`}
          y1={sz(-2.5 + index + 1)}
          y2={sz(-2.5 + index + 1)}
          x1={sx(-3)}
          x2={sx(3)}
          className="topview-grid"
        />
      ))}
      <rect
        x={sx(CAST_BOUNDS.x.min)}
        y={sz(CAST_BOUNDS.z.min)}
        width={(CAST_BOUNDS.x.max - CAST_BOUNDS.x.min) * SCALE}
        height={(CAST_BOUNDS.z.max - CAST_BOUNDS.z.min) * SCALE}
        className="topview-footprint"
      />
      <line
        x1={sx(STAGING_POSITIONS[0][0] - 0.3)}
        x2={sx(STAGING_POSITIONS[STAGING_POSITIONS.length - 1][0] + 0.3)}
        y1={sz(STAGING_POSITIONS[0][2])}
        y2={sz(STAGING_POSITIONS[0][2])}
        className="topview-staging"
      />
      <text x={sx(-2.7)} y={sz(-2.3)} className="topview-caption">
        后墙候场位
      </text>

      {axisRoles && axisRoles.length === 2 && (
        <line
          data-testid="topview-axis"
          data-crossed={crossing.crossed ? "true" : "false"}
          x1={sx(axisRoles[0].position[0])}
          y1={sz(axisRoles[0].position[2])}
          x2={sx(axisRoles[1].position[0])}
          y2={sz(axisRoles[1].position[2])}
          className={crossing.crossed ? "topview-axis topview-axis-crossed" : "topview-axis"}
        />
      )}

      <polygon
        className="topview-fov"
        points={[[camera.position[0], camera.position[2]], ...wedge]
          .map(([x, z]) => `${sx(x)},${sz(z)}`)
          .join(" ")}
      />

      {state.cast.map((member, index) => {
        const yaw = (resolveCastYaw(member, state.cast) * Math.PI) / 180;
        const tip = [
          member.position[0] + Math.sin(yaw) * 0.55,
          member.position[2] + Math.cos(yaw) * 0.55,
        ];
        const selected = selection?.kind === "role" && selection.rosterId === member.rosterId;
        const viewer = state.camera.viewpointRosterId === member.rosterId;
        const radius = member.heightClass === "child" ? 0.17 : 0.22;
        return (
          <g key={member.rosterId} data-testid={`topview-role-${member.displayName}`}>
            <line
              x1={sx(member.position[0])}
              y1={sz(member.position[2])}
              x2={sx(tip[0])}
              y2={sz(tip[1])}
              className={
                member.facing.mode === "lookAt"
                  ? "topview-facing topview-facing-follow"
                  : "topview-facing"
              }
            />
            <circle
              data-testid={`topview-facing-${member.displayName}`}
              cx={sx(tip[0])}
              cy={sz(tip[1])}
              r={7}
              className="topview-handle"
              onPointerDown={start(
                { kind: "facing", rosterId: member.rosterId },
                { kind: "role", rosterId: member.rosterId },
              )}
            >
              <title>拖动改变朝向</title>
            </circle>
            <circle
              data-testid={`topview-body-${member.displayName}`}
              cx={sx(member.position[0])}
              cy={sz(member.position[2])}
              r={radius * SCALE}
              fill={ROLE_COLORS[index % ROLE_COLORS.length]}
              className={[
                "topview-role",
                selected ? "topview-selected" : "",
                member.staged ? "topview-staged" : "",
                viewer ? "topview-viewer" : "",
              ].join(" ")}
              onPointerDown={start(
                { kind: "role", rosterId: member.rosterId },
                { kind: "role", rosterId: member.rosterId },
              )}
            >
              <title>拖动移动 {member.displayName}</title>
            </circle>
            <text
              x={sx(member.position[0])}
              y={sz(member.position[2]) + radius * SCALE + 14}
              className="topview-label"
            >
              {member.displayName}
              {viewer ? "（视点）" : member.staged ? "（候场）" : ""}
            </text>
          </g>
        );
      })}

      {!isPov && (
        <>
          <line
            x1={sx(camera.position[0])}
            y1={sz(camera.position[2])}
            x2={sx(camera.target[0])}
            y2={sz(camera.target[2])}
            className="topview-aim-line"
          />
          <circle
            data-testid="topview-aim"
            cx={sx(camera.target[0])}
            cy={sz(camera.target[2])}
            r={8}
            className="topview-aim"
            onPointerDown={start({ kind: "aim" }, { kind: "camera" })}
          >
            <title>拖动改变取景方向</title>
          </circle>
          <g
            data-testid="topview-camera"
            transform={`translate(${sx(camera.position[0])} ${sz(camera.position[2])}) rotate(${(-heading * 180) / Math.PI})`}
            onPointerDown={start({ kind: "camera" }, { kind: "camera" })}
            className={
              selection?.kind === "camera" ? "topview-camera topview-selected" : "topview-camera"
            }
          >
            <rect x={-11} y={-9} width={22} height={18} rx={3} />
            <polygon points="-6,9 6,9 9,17 -9,17" />
            <title>拖动移动相机（高度 {camera.position[1].toFixed(2)} m）</title>
          </g>
        </>
      )}
    </svg>
  );
}
