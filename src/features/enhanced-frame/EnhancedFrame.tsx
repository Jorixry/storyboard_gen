"use client";

/**
 * Optional enhanced first frame (Prompt 7B1 / Phase 2 Day 8 fallback: finish
 * the mock path and failure handling; snapshot/staleness added in the
 * acceptance fix round 2026-09-23).
 *
 * Explicit-action contract: nothing is generated until the user clicks the
 * button inside this deliberately collapsed <details>. The click freezes the
 * canonical ShotState once, captures the CURRENT camera pose as a PNG through
 * the same readiness-gated hidden stage the raw export uses, compiles the
 * Prompt 6 deterministic generic prompt from that same frozen state, and sends
 * both to the server-side /api/enhanced-frame adapter path (D027 single-active;
 * mock by default until Prompt 7B2 + credentials).
 *
 * Result provenance (P2-1): every generated image keeps the COMPLETE frozen
 * ShotState it was generated from plus the adapter metadata — generation
 * results are never written back into the canonical state. A result whose
 * fingerprint no longer matches the current shot state is marked STALE with
 * its source (template, version, shot id) instead of being presented as the
 * current shot's valid first frame. Requests are sequenced: a late response
 * from an older request can never overwrite a newer result, and a result that
 * arrives after the state changed is stale from the moment it lands.
 *
 * Failure tolerance: any failure (capture, validation, network, provider) only
 * sets a local, retryable error message. The raw export shares no state with
 * this component and is never blocked.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useStore } from "zustand/react";

import {
  GENERIC_VIDEO_ADAPTER_ID,
  GenericVideoPromptAdapter,
} from "@/adapters/video-prompts/generic";
import { COMPILED_ADAPTER_CONFIGS } from "@/content/compiled-content";
import { exportImageDimensions } from "@/domain/artifacts";
import { shotStateSchema, shotStateFingerprint, type ShotState } from "@/domain/shot-state";
import { compileVideoPrompt } from "@/features/prompt-compiler/compile";
import { DirectorStage, type StageSnapshot } from "@/features/rendering/DirectorStage";
import { appShotStore } from "@/state/app-shot-store";
import { enhancedFrameStore } from "@/state/enhanced-frame-store";

import { poseMatchesSnapshot } from "@/features/export-package/capture-readiness";

const CAPTURE_TIMEOUT_MS = 30_000;

type Phase = "idle" | "capturing" | "requesting" | "done" | "error";

const PHASE_COPY: Record<Exclude<Phase, "idle" | "error">, string> = {
  capturing: "正在按冻结的 ShotState 快照渲染当前相机视图…",
  requesting: "正在生成增强首帧（真实 provider 可能需要一到两分钟，请勿离开页面）…",
  done: "",
};

/** Hidden single-pose capture stage: the raw-export pattern, CURRENT pose only. */
function CompositionCaptureStage({
  frozen,
  onComplete,
  onError,
}: {
  frozen: ShotState;
  onComplete: (blob: Blob) => void;
  onError: (message: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<StageSnapshot | null>(null);
  const captured = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dimensions = exportImageDimensions(frozen.aspectRatio);
  const pose = frozen.camera;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      onError("camera-view capture for the current pose did not become ready in time");
    }, CAPTURE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [onError]);

  useEffect(() => {
    if (captured.current) {
      return;
    }
    if (snapshot === null || !poseMatchesSnapshot(pose, frozen.aspectRatio, dimensions, snapshot)) {
      return;
    }
    captured.current = true;
    const canvas = containerRef.current?.querySelector("canvas");
    if (canvas === null || canvas === undefined) {
      onError("capture canvas was not found");
      return;
    }
    canvas.toBlob((blob) => {
      if (blob === null) {
        onError("PNG encoding of the captured frame failed");
        return;
      }
      onComplete(blob);
    }, "image/png");
  }, [snapshot, pose, frozen, dimensions, onComplete, onError]);

  return (
    <div
      ref={containerRef}
      className="enhanced-frame-capture-stage"
      data-testid="enhanced-frame-capture-stage"
      style={{ width: dimensions.width, height: dimensions.height }}
      aria-hidden="true"
    >
      <DirectorStage shotState={frozen} view="camera" onSnapshot={setSnapshot} />
    </div>
  );
}

const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

const subscribeNever = () => () => {};

/** The settings page (D034) exists only on loopback; link to it only there. */
function useIsLocalHost(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => LOOPBACK_HOSTNAMES.includes(window.location.hostname),
    () => false,
  );
}

export function EnhancedFrame() {
  const isLocalHost = useIsLocalHost();
  const shotState = useStore(appShotStore, (state) => state.shotState);
  // Derived artifact, shared with the export package (Prompt 8): the result
  // lives in its own store, never in the canonical appShotStore.
  const result = useStore(enhancedFrameStore, (state) => state.result);
  const [phase, setPhase] = useState<Phase>("idle");
  const [frozen, setFrozen] = useState<ShotState | null>(null);
  const [status, setStatus] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  /** Monotonic request sequence: late responses from older requests are dropped. */
  const requestSeq = useRef(0);

  const busy = phase === "capturing" || phase === "requesting";
  // Full-state staleness (P2-1): comparing only the ShotState id would miss
  // same-shot edits (camera, aspect ratio, characters, movement keep the id).
  const resultStale =
    result !== null &&
    (shotState === null ||
      shotStateFingerprint(shotState) !== shotStateFingerprint(result.sourceState));

  const start = () => {
    if (shotState === null || busy) {
      return;
    }
    const parsed = shotStateSchema.safeParse(shotState);
    if (!parsed.success) {
      setPhase("error");
      setErrorMessage(`ShotState 校验失败，生成被拒绝：${parsed.error.message}`);
      return;
    }
    requestSeq.current += 1;
    enhancedFrameStore.getState().clearResult();
    setErrorMessage("");
    setFrozen(parsed.data);
    setPhase("capturing");
    setStatus(PHASE_COPY.capturing);
  };

  const requestEnhancedFrame = async (snapshotState: ShotState, composition: Blob) => {
    const seq = requestSeq.current;
    setPhase("requesting");
    setStatus(PHASE_COPY.requesting);
    try {
      const config = COMPILED_ADAPTER_CONFIGS.find((c) => c.id === GENERIC_VIDEO_ADAPTER_ID);
      if (config === undefined) {
        throw new Error('adapter config "generic_video" missing from compiled content');
      }
      const compiled = await compileVideoPrompt(
        snapshotState,
        new GenericVideoPromptAdapter(config),
      );
      const formData = new FormData();
      formData.append("compositionImage", composition, "composition-raw.png");
      formData.append("prompt", compiled.prompt);
      const response = await fetch("/api/enhanced-frame", { method: "POST", body: formData });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === "object" && body !== null && "message" in body
            ? String((body as { message: unknown }).message)
            : `HTTP ${response.status}`;
        throw new Error(message);
      }
      const payload = body as {
        imageBase64: string;
        imageMimeType: string;
        adapterId: string;
        adapterVersion: string;
        provider: string;
        metadata: Record<string, string>;
      };
      // A newer request superseded this one: drop the late response entirely.
      if (seq !== requestSeq.current) {
        return;
      }
      setPhase("done");
      setStatus("");
      enhancedFrameStore.getState().setResult({
        imageBase64: payload.imageBase64,
        imageMimeType: payload.imageMimeType,
        adapterId: payload.adapterId,
        adapterVersion: payload.adapterVersion,
        provider: payload.provider,
        metadata: payload.metadata,
        sourceState: snapshotState,
      });
    } catch (error) {
      if (seq !== requestSeq.current) {
        return;
      }
      setPhase("error");
      setStatus("");
      setErrorMessage(
        `增强首帧生成失败：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      if (seq === requestSeq.current) {
        setFrozen(null);
      }
    }
  };

  const handleCaptureError = (message: string) => {
    setPhase("error");
    setStatus("");
    setErrorMessage(`增强首帧生成失败：${message}`);
    setFrozen(null);
  };

  return (
    <details className="enhanced-frame" data-testid="enhanced-frame">
      <summary>增强首帧（可选，默认收起）</summary>
      <div className="enhanced-frame-body">
        <p className="control-hint">
          显式动作：点击后才会生成。服务端默认走确定性 mock 适配器；在本地生成设置页（或
          .env.local）选择 seedream / wanxiang 并提供对应 API key 后走真实生成（D027
          单活）。生成失败仅提示可重试，不影响 raw export。
          {isLocalHost && (
            <>
              {" "}
              <a href="/settings" data-testid="enhanced-frame-settings-link">
                打开本地生成设置
              </a>
            </>
          )}
        </p>
        <div className="control-group">
          <button
            type="button"
            data-testid="generate-enhanced-frame"
            disabled={shotState === null || busy}
            onClick={start}
          >
            {phase === "error" ? "重试生成增强首帧" : busy ? "生成中…" : "生成增强首帧"}
          </button>
        </div>
        <p className="control-hint" data-testid="enhanced-frame-status" hidden={status === ""}>
          {status}
        </p>
        {result !== null && (
          <div
            className="enhanced-frame-result"
            data-testid="enhanced-frame-result"
            data-stale={resultStale ? "true" : "false"}
          >
            {resultStale && (
              <p className="command-warning" data-testid="enhanced-frame-result-stale">
                此增强首帧已过期：它由较早的镜头状态生成（template {result.sourceState.template.id}{" "}
                v{result.sourceState.template.version} · shot {result.sourceState.id}
                ），当前镜头参数已变化，不能作为当前镜头的有效首帧。请重新生成。
              </p>
            )}
            {/* Runtime data-URL preview of a just-generated image (mock or
                provider, per the server's active adapter); next/image
                optimization does not apply to data URLs. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`data:${result.imageMimeType};base64,${result.imageBase64}`}
              alt={resultStale ? "增强首帧（已过期）" : "增强首帧"}
              data-testid="enhanced-frame-image"
            />
            <p className="control-hint" data-testid="enhanced-frame-provider">
              adapter {result.adapterId}@{result.adapterVersion} · provider=
              {result.provider} · generated from shot {result.sourceState.id} · metadata{" "}
              {JSON.stringify(result.metadata)}
            </p>
          </div>
        )}
        <p
          className="command-warning"
          data-testid="enhanced-frame-error"
          hidden={phase !== "error"}
        >
          {errorMessage}（可重试；raw 导出不受影响）
        </p>
        {phase === "capturing" && frozen !== null && (
          <CompositionCaptureStage
            frozen={frozen}
            onComplete={(blob) => void requestEnhancedFrame(frozen, blob)}
            onError={handleCaptureError}
          />
        )}
      </div>
    </details>
  );
}
