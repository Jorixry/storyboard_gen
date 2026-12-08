import { describe, expect, it } from "vitest";

import { createSequenceIdFactory } from "@/domain/ids";
import { createShotStateFromTemplate, type ShotState } from "@/domain/shot-state";
import {
  parseSession,
  serializeSession,
  SESSION_ENVELOPE_VERSION,
  SESSION_STORAGE_KEY,
} from "@/domain/session-codec";
import { loadRealTemplates } from "../helpers/content-test-utils";

async function sampleState(): Promise<ShotState> {
  const templates = await loadRealTemplates();
  const template = templates.find((candidate) => candidate.id === "dialogue_ots_a_to_b")!;
  return createShotStateFromTemplate(template, {
    generateId: createSequenceIdFactory("session"),
  });
}

/** Minimal envelope writer so malformed variants stay explicit in each test. */
function envelope(shotState: unknown, version: unknown = SESSION_ENVELOPE_VERSION): string {
  return JSON.stringify({ kind: "storyboard-director-session", version, shotState });
}

describe("serializeSession", () => {
  it("rejects invalid runtime values before producing an unrestorable session", async () => {
    const state = await sampleState();
    for (const focalLengthMm of [Number.NaN, Number.POSITIVE_INFINITY, 0, 500]) {
      expect(() =>
        serializeSession({
          ...state,
          camera: { ...state.camera, focalLengthMm },
        }),
      ).toThrow();
    }
    expect(() => serializeSession({ ...state, extra: true } as ShotState)).toThrow();
  });

  it("round-trips valid focal and aspect boundaries across every legacy template", async () => {
    for (const template of await loadRealTemplates()) {
      const state = createShotStateFromTemplate(template);
      for (const aspectRatio of ["16:9", "9:16"] as const) {
        for (const focalLengthMm of [12, 24, 35, 50, 75, 85, 200]) {
          const variant = { ...state, aspectRatio, camera: { ...state.camera, focalLengthMm } };
          expect(parseSession(serializeSession(variant))).toEqual(variant);
        }
      }
    }
  });

  it("round-trips a full canonical ShotState", async () => {
    const state = await sampleState();
    const restored = parseSession(serializeSession(state));
    expect(restored).toEqual(state);
    expect(restored!.id).toBe(state.id);
    expect(restored!.template).toEqual(state.template);
    expect(restored!.movement).toEqual(state.movement);
    expect(restored!.semantics).toEqual(state.semantics);
  });

  it("is deterministic for the same state (no timestamps or randomness)", async () => {
    const state = await sampleState();
    expect(serializeSession(state)).toBe(serializeSession(state));
  });

  it("persists exactly the versioned ShotState envelope and nothing else", async () => {
    const state = await sampleState();
    const parsed = JSON.parse(serializeSession(state)) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["kind", "shotState", "version"]);
    expect(parsed.kind).toBe("storyboard-director-session");
    expect(parsed.version).toBe(1);
    // No canvas/screenshot/prompt/provider fields exist anywhere in the payload.
    expect(JSON.stringify(parsed)).not.toMatch(/canvas|screenshot|prompt|provider|png/i);
  });

  it("uses the versioned storage key", () => {
    expect(SESSION_STORAGE_KEY).toBe("storyboard-director.session.v1");
  });
});

describe("parseSession — safe fallbacks", () => {
  it("returns null for null, undefined and empty input", () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession("")).toBeNull();
  });

  it("returns null for malformed JSON", async () => {
    expect(parseSession("{not json")).toBeNull();
    expect(parseSession("null")).toBeNull();
    expect(parseSession("42")).toBeNull();
  });

  it("returns null for an unknown/future envelope version", async () => {
    const state = await sampleState();
    expect(parseSession(envelope(state, 99))).toBeNull();
    expect(parseSession(envelope(state, "1"))).toBeNull(); // string, not number
  });

  it("returns null for a wrong envelope kind or extra fields", async () => {
    const state = await sampleState();
    const wrongKind = JSON.stringify({
      kind: "something-else",
      version: SESSION_ENVELOPE_VERSION,
      shotState: state,
    });
    expect(parseSession(wrongKind)).toBeNull();
    const extraField = JSON.stringify({
      kind: "storyboard-director-session",
      version: SESSION_ENVELOPE_VERSION,
      shotState: state,
      savedAt: 12345,
    });
    expect(parseSession(extraField)).toBeNull();
  });

  it("returns null for a schema-invalid ShotState payload", async () => {
    const state = await sampleState();
    const focalTooBig = { ...state, camera: { ...state.camera, focalLengthMm: 500 } };
    expect(parseSession(envelope(focalTooBig))).toBeNull();

    const wrongAspect = { ...state, aspectRatio: "4:3" };
    expect(parseSession(envelope(wrongAspect))).toBeNull();

    const missingMovement = { ...state, movement: undefined };
    expect(parseSession(envelope(missingMovement))).toBeNull();

    const oneCharacter = { ...state, characters: state.characters.slice(0, 1) };
    expect(parseSession(oneCharacter === null ? null : envelope(oneCharacter))).toBeNull();

    const futureSchema = { ...state, schemaVersion: 2 };
    expect(parseSession(envelope(futureSchema))).toBeNull();

    const nonFiniteVec = {
      ...state,
      camera: { ...state.camera, position: [Number.NaN, 1.7, 2] },
    };
    // NaN does not survive JSON.stringify; simulate the raw text directly.
    expect(
      parseSession(
        JSON.stringify({
          kind: "storyboard-director-session",
          version: 1,
          shotState: nonFiniteVec,
        }).replace("null", "NaN"),
      ),
    ).toBeNull();
  });

  it("never throws, even for adversarial input", () => {
    for (const raw of [
      "[1,2,3",
      '{"kind":',
      String.fromCharCode(0).repeat(10),
      "true",
      '"string"',
    ]) {
      expect(() => parseSession(raw)).not.toThrow();
      expect(parseSession(raw)).toBeNull();
    }
  });
});
