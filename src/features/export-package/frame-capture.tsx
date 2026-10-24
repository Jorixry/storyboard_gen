"use client";

/**
 * Single-frame, readiness-gated camera-view capture for any shot state (v1 or
 * storyboard v2). Used by render versions (D045), the creator export (D036)
 * and the D035 format-migration pixel evidence. Same gate as the legacy
 * PoseCaptureStage: the PNG is encoded only after the stage snapshot proves
 * the exact camera pose and export raster are on screen.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { exportImageDimensions } from "@/domain/artifacts";
import type { CameraPose } from "@/domain/schemas";
import type { ShotState } from "@/domain/shot-state";
import { resolveStoryboardCamera, type StoryboardShotState } from "@/domain/storyboard-shot";
import { DirectorStage, type StageSnapshot } from "@/features/rendering/DirectorStage";

import { poseMatchesSnapshot } from "./capture-readiness";

const CAPTURE_TIMEOUT_MS = 30_000;

/** The camera pose a state renders from (v2 resolves POV through the domain). */
export function captureCameraPose(state: ShotState | StoryboardShotState): CameraPose {
  const camera = state.schemaVersion === 2 ? resolveStoryboardCamera(state) : state.camera;
  return {
    position: [...camera.position],
    target: [...camera.target],
    focalLengthMm: camera.focalLengthMm,
  };
}

export function FrameCaptureStage({
  state,
  showLabels = false,
  onComplete,
  onError,
}: {
  state: ShotState | StoryboardShotState;
  /** Name labels are an optional export overlay; the default image has none (P10C). */
  showLabels?: boolean;
  onComplete: (png: Uint8Array) => void;
  onError: (message: string) => void;
}) {
  const pose = useMemo(() => captureCameraPose(state), [state]);
  const dimensions = exportImageDimensions(state.aspectRatio);
  const [snapshot, setSnapshot] = useState<StageSnapshot | null>(null);
  const captured = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!captured.current) onError("camera-view capture did not become ready in time");
    }, CAPTURE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [onError]);

  useEffect(() => {
    if (captured.current || snapshot === null) return;
    if (!poseMatchesSnapshot(pose, state.aspectRatio, dimensions, snapshot)) return;
    captured.current = true;
    const canvas = containerRef.current?.querySelector("canvas");
    if (!canvas) {
      onError("capture canvas was not found");
      return;
    }
    canvas.toBlob((blob) => {
      if (blob === null) {
        onError("PNG encoding of the captured frame failed");
        return;
      }
      void blob.arrayBuffer().then((buffer) => onComplete(new Uint8Array(buffer)));
    }, "image/png");
  }, [snapshot, pose, state.aspectRatio, dimensions, onComplete, onError]);

  return (
    <div
      ref={containerRef}
      className="raw-export-capture-stage"
      data-testid="frame-capture-stage"
      style={{ width: dimensions.width, height: dimensions.height }}
      aria-hidden="true"
    >
      <DirectorStage
        shotState={state}
        view="camera"
        cameraPoseOverride={pose}
        showLabels={showLabels}
        onSnapshot={setSnapshot}
      />
    </div>
  );
}
