"use client";

/**
 * Engineering evidence harness (P9B3 / D035). A browser test injects shot
 * states (the archived pre-migration v1 states and their migrated v2
 * counterparts) through `window.__CAPTURE_CASES__`; this page renders each
 * through the same readiness-gated camera capture used by exports and
 * publishes the PNG bytes as base64 on `window.__CAPTURE_RESULTS__`.
 * Not a product surface; it never computes or approves anything itself.
 */
import { useCallback, useState } from "react";

import { shotStateSchema, type ShotState } from "@/domain/shot-state";
import { storyboardShotSchema, type StoryboardShotState } from "@/domain/storyboard-shot";
import { FrameCaptureStage } from "@/features/export-package/frame-capture";

interface CaptureCase {
  key: string;
  state: ShotState | StoryboardShotState;
}

declare global {
  interface Window {
    __CAPTURE_CASES__?: { key: string; state: unknown }[];
    __CAPTURE_RESULTS__?: Record<string, string>;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function readInjectedCases(): { cases: CaptureCase[] | null; error: string } {
  if (typeof window === "undefined") return { cases: null, error: "" };
  try {
    const cases = (window.__CAPTURE_CASES__ ?? []).map(({ key, state }) => ({
      key,
      state:
        (state as { schemaVersion?: number }).schemaVersion === 2
          ? storyboardShotSchema.parse(state)
          : shotStateSchema.parse(state),
    }));
    window.__CAPTURE_RESULTS__ = {};
    return { cases, error: "" };
  } catch (caught) {
    return { cases: [], error: caught instanceof Error ? caught.message : String(caught) };
  }
}

export default function MigrationEvidencePage() {
  const [initial] = useState(readInjectedCases);
  const cases = initial.cases;
  const [index, setIndex] = useState(0);
  const [error, setError] = useState(initial.error);

  const current = cases?.[index];
  const onComplete = useCallback(
    (png: Uint8Array) => {
      if (!current) return;
      window.__CAPTURE_RESULTS__ = { ...window.__CAPTURE_RESULTS__, [current.key]: toBase64(png) };
      setIndex((value) => value + 1);
    },
    [current],
  );
  const done = cases !== null && index >= cases.length;

  return (
    <main style={{ padding: 16 }}>
      <h1>格式迁移证据采集（工程页）</h1>
      <p>
        由浏览器测试注入状态并采集白模图；本页不作批准判断。cases: {cases?.length ?? 0}，已完成{" "}
        {Math.min(index, cases?.length ?? 0)}
      </p>
      <p data-testid="capture-status" data-done={done ? "true" : "false"}>
        {error ? `错误：${error}` : done ? "采集完成" : "采集中"}
      </p>
      {current && !error && (
        <FrameCaptureStage
          key={current.key}
          state={current.state}
          onComplete={onComplete}
          onError={setError}
        />
      )}
    </main>
  );
}
