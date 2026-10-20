import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SeedreamImageGenerationAdapter } from "../../src/adapters/image-generation/seedream";
import { WanxiangImageGenerationAdapter } from "../../src/adapters/image-generation/wanxiang";
import { buildImageAdapterRegistry } from "../../src/features/enhanced-frame/registry";
import {
  ProviderSettingsFileError,
  readProviderSettings,
  writeProviderSettings,
} from "../../src/features/provider-settings/file-store";
import {
  applyProviderSettingsUpdate,
  buildProviderSettingsView,
  emptyProviderSettings,
  isLocalSettingsRequestAllowed,
  isLocalSettingsWriteAllowed,
  resolveEffectiveProviderEnv,
  type ProviderSettingsFile,
} from "../../src/features/provider-settings/settings";

/**
 * Local provider settings (D034). Fixture key strings are obviously
 * non-secret placeholders assembled from parts; no adapter here makes a call.
 */
const FIXTURE_ARK_KEY = ["fixture", "ark", "key", "0001"].join("-");
const FIXTURE_DASH_KEY = ["fixture", "dash", "key", "0002"].join("-");

function update(overrides: Record<string, unknown> = {}) {
  return {
    imageProvider: "mock",
    seedream: {},
    wanxiang: {},
    ...overrides,
  };
}

function headersOf(values: Record<string, string>) {
  const headers = new Headers(values);
  return { get: (name: string) => headers.get(name) };
}

describe("applyProviderSettingsUpdate", () => {
  it("stores keys, model and parameters for the selected provider", () => {
    const result = applyProviderSettingsUpdate(
      emptyProviderSettings(),
      update({
        imageProvider: "wanxiang",
        wanxiang: {
          apiKey: ` ${FIXTURE_DASH_KEY} `,
          model: "wan2.7-image-pro",
          size: "1K",
          seed: 7,
          watermark: true,
          baseUrl: "https://ws-1.cn-beijing.maas.aliyuncs.com",
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settings.imageProvider).toBe("wanxiang");
    expect(result.settings.wanxiang).toEqual({
      apiKey: FIXTURE_DASH_KEY,
      model: "wan2.7-image-pro",
      size: "1K",
      seed: 7,
      watermark: true,
      baseUrl: "https://ws-1.cn-beijing.maas.aliyuncs.com",
    });
  });

  it("keeps the stored key when the key field is blank, and clears it on request", () => {
    const stored: ProviderSettingsFile = {
      ...emptyProviderSettings(),
      seedream: { apiKey: FIXTURE_ARK_KEY },
    };
    const kept = applyProviderSettingsUpdate(stored, update({ seedream: { apiKey: "  " } }));
    expect(kept.ok && kept.settings.seedream.apiKey).toBe(FIXTURE_ARK_KEY);

    const cleared = applyProviderSettingsUpdate(
      stored,
      update({ seedream: { apiKey: "", clearApiKey: true } }),
    );
    expect(cleared.ok).toBe(true);
    expect(cleared.ok && cleared.settings.seedream).not.toHaveProperty("apiKey");
  });

  it("blank parameters fall back to adapter defaults (stored as absent)", () => {
    const result = applyProviderSettingsUpdate(
      emptyProviderSettings(),
      update({ seedream: { model: " ", size: "" }, wanxiang: { seed: null } }),
    );
    expect(result.ok && result.settings.seedream).toEqual({});
    expect(result.ok && result.settings.wanxiang).toEqual({});
  });

  it.each([
    ["unknown provider", update({ imageProvider: "gemini" })],
    ["model id with spaces", update({ seedream: { model: "bad model" } })],
    ["seedream size not WIDTHxHEIGHT", update({ seedream: { size: "big" } })],
    ["wan 4K preset (not valid with image input)", update({ wanxiang: { size: "4K" } })],
    ["seed above the official range", update({ wanxiang: { seed: 2_147_483_648 } })],
    ["negative seed", update({ wanxiang: { seed: -1 } })],
    ["fractional seed", update({ wanxiang: { seed: 1.5 } })],
    ["http base URL", update({ wanxiang: { baseUrl: "http://ws.example.com" } })],
    ["private base URL", update({ wanxiang: { baseUrl: "https://192.168.1.10" } })],
    ["key with spaces", update({ seedream: { apiKey: "abc def ghi jkl" } })],
    ["unknown field", update({ seedream: { guidance_scale: 3 } })],
  ])("rejects %s", (_label, body) => {
    const result = applyProviderSettingsUpdate(emptyProviderSettings(), body);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.length).toBeGreaterThan(0);
  });

  it("accepts a custom model id and an explicit pixel size", () => {
    const result = applyProviderSettingsUpdate(
      emptyProviderSettings(),
      update({ seedream: { model: "doubao-seedream-9-9-990101", size: "1280x720" } }),
    );
    expect(result.ok && result.settings.seedream).toEqual({
      model: "doubao-seedream-9-9-990101",
      size: "1280x720",
    });
  });
});

describe("resolveEffectiveProviderEnv", () => {
  const processEnv = {
    imageProvider: "seedream",
    arkApiKey: "env-ark",
    dashscopeApiKey: "env-dash",
    seedreamModel: "env-model",
  };

  it("falls back to the process environment when no settings file exists", () => {
    expect(resolveEffectiveProviderEnv(processEnv, null)).toMatchObject(processEnv);
  });

  it("lets settings-file values win over the environment", () => {
    const effective = resolveEffectiveProviderEnv(processEnv, {
      ...emptyProviderSettings(),
      imageProvider: "wanxiang",
      seedream: { apiKey: FIXTURE_ARK_KEY, model: "doubao-seedream-4-5-251128" },
      wanxiang: { seed: 3 },
    });
    expect(effective.imageProvider).toBe("wanxiang");
    expect(effective.arkApiKey).toBe(FIXTURE_ARK_KEY);
    expect(effective.seedreamModel).toBe("doubao-seedream-4-5-251128");
    expect(effective.dashscopeApiKey).toBe("env-dash");
    expect(effective.wanxiangSeed).toBe(3);
  });

  it("feeds the registry so the configured adapters are constructed", () => {
    const registry = buildImageAdapterRegistry(
      resolveEffectiveProviderEnv(
        {},
        {
          ...emptyProviderSettings(),
          seedream: { apiKey: FIXTURE_ARK_KEY, watermark: true },
          wanxiang: { apiKey: FIXTURE_DASH_KEY, model: "wan2.7-image-pro", seed: 9 },
        },
      ),
    );
    expect(registry.seedream).toBeInstanceOf(SeedreamImageGenerationAdapter);
    expect(registry.wanxiang).toBeInstanceOf(WanxiangImageGenerationAdapter);
  });
});

describe("buildProviderSettingsView", () => {
  it("never exposes a key — only presence, source and last four characters", () => {
    const view = buildProviderSettingsView(
      { dashscopeApiKey: FIXTURE_DASH_KEY },
      {
        ...emptyProviderSettings(),
        imageProvider: "seedream",
        seedream: { apiKey: FIXTURE_ARK_KEY },
      },
      "/tmp/settings.json",
    );
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(FIXTURE_ARK_KEY);
    expect(serialized).not.toContain(FIXTURE_DASH_KEY);
    expect(view.seedream.key).toEqual({ configured: true, source: "settings", last4: "0001" });
    expect(view.wanxiang.key).toEqual({ configured: true, source: "env", last4: "0002" });
    expect(view.activeProvider).toBe("seedream");
    expect(view.activeProviderSource).toBe("settings");
  });

  it("reports the mock default when nothing is configured", () => {
    const view = buildProviderSettingsView({}, null, "/tmp/settings.json");
    expect(view.activeProvider).toBe("mock");
    expect(view.activeProviderSource).toBe("default");
    expect(view.seedream.key).toEqual({ configured: false, source: "none", last4: "" });
  });

  it("does not reveal any characters of a short key", () => {
    const view = buildProviderSettingsView({ arkApiKey: "abc" }, null, "/tmp/settings.json");
    expect(view.seedream.key.last4).toBe("");
  });
});

describe("localhost gate", () => {
  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "localhost"])(
    "allows loopback host %s",
    (host) => {
      expect(isLocalSettingsRequestAllowed(headersOf({ host }))).toBe(true);
    },
  );

  it.each([
    "192.168.1.5:3000",
    "example.com",
    "localhost.example.com",
    "127.0.0.1.nip.io:3000",
    "",
  ])("refuses non-loopback host %j (incl. DNS-rebinding names)", (host) => {
    expect(isLocalSettingsRequestAllowed(headersOf(host === "" ? {} : { host }))).toBe(false);
  });

  it("refuses non-loopback forwarding headers", () => {
    expect(
      isLocalSettingsRequestAllowed(
        headersOf({ host: "localhost:3000", "x-forwarded-for": "10.0.0.8" }),
      ),
    ).toBe(false);
    expect(
      isLocalSettingsRequestAllowed(
        headersOf({ host: "localhost:3000", "x-forwarded-host": "app.example.com" }),
      ),
    ).toBe(false);
    expect(
      isLocalSettingsRequestAllowed(
        headersOf({ host: "localhost:3000", "x-forwarded-for": "127.0.0.1, ::1" }),
      ),
    ).toBe(true);
  });

  it("writes need a same-origin loopback Origin", () => {
    const base = { host: "127.0.0.1:3000" };
    expect(
      isLocalSettingsWriteAllowed(
        headersOf({ ...base, origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" }),
      ),
    ).toBe(true);
    expect(isLocalSettingsWriteAllowed(headersOf(base))).toBe(false);
    expect(
      isLocalSettingsWriteAllowed(headersOf({ ...base, origin: "https://evil.example" })),
    ).toBe(false);
    expect(
      isLocalSettingsWriteAllowed(headersOf({ ...base, origin: "http://localhost:3000" })),
    ).toBe(false);
    expect(
      isLocalSettingsWriteAllowed(
        headersOf({ ...base, origin: "http://127.0.0.1:3000", "sec-fetch-site": "cross-site" }),
      ),
    ).toBe(false);
  });
});

describe("settings file store", () => {
  let directory: string | undefined;

  afterEach(async () => {
    if (directory !== undefined) {
      await rm(directory, { recursive: true, force: true });
      directory = undefined;
    }
  });

  it("returns null when absent and round-trips a written file", async () => {
    directory = await mkdtemp(path.join(tmpdir(), "provider-settings-"));
    const filePath = path.join(directory, "nested", "provider-settings.json");
    expect(await readProviderSettings(filePath)).toBeNull();

    const settings: ProviderSettingsFile = {
      ...emptyProviderSettings(),
      imageProvider: "seedream",
      seedream: { apiKey: FIXTURE_ARK_KEY, size: "1280x720" },
    };
    await writeProviderSettings(settings, filePath);
    expect(await readProviderSettings(filePath)).toEqual(settings);
    expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(settings);
  });

  it("reports a corrupt file as a structured error", async () => {
    directory = await mkdtemp(path.join(tmpdir(), "provider-settings-"));
    const filePath = path.join(directory, "provider-settings.json");
    await writeFile(filePath, "{not json", "utf8");
    await expect(readProviderSettings(filePath)).rejects.toBeInstanceOf(ProviderSettingsFileError);
    await writeFile(filePath, JSON.stringify({ version: 1, imageProvider: "gemini" }), "utf8");
    await expect(readProviderSettings(filePath)).rejects.toBeInstanceOf(ProviderSettingsFileError);
  });
});
