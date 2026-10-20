/**
 * Local provider settings (D034) — pure core.
 *
 * The localhost-only settings page lets the developer pick the single active
 * image provider (D027 single-active is unchanged), write its API key, choose
 * a model and tune the officially documented parameters. The values live in a
 * git-ignored server-side JSON file; this module owns its schema, the merge
 * with the process environment, the masked view sent to the browser and the
 * loopback/same-origin request gate.
 *
 * Pure module: no Next.js imports, no filesystem, no process.env reads.
 *
 * Parameter policy: only parameters documented in docs/PROVIDER_SPIKE.md are
 * exposed. Seedream's seed/guidance_scale are cross-validated only (the
 * official page could not be fetched), so they are deliberately NOT offered.
 */
import { z } from "zod";

import { assertAllowedProviderUrl } from "@/adapters/image-generation/provider-http";
import { SEEDREAM_DEFAULT_MODEL } from "@/adapters/image-generation/seedream";
import {
  WANXIANG_DEFAULT_MODEL,
  WANXIANG_DEFAULT_SIZE,
} from "@/adapters/image-generation/wanxiang";

import { IMAGE_PROVIDER_IDS } from "../enhanced-frame/adapter-selection";
import type { ProductionAdapterEnv } from "../enhanced-frame/registry";

export const PROVIDER_SETTINGS_VERSION = 1;

/** Model ids recorded in docs/PROVIDER_SPIKE.md / D027; custom ids are also accepted. */
export const KNOWN_PROVIDER_MODELS = {
  seedream: [SEEDREAM_DEFAULT_MODEL, "doubao-seedream-4-5-251128", "doubao-seedream-4-0-250828"],
  wanxiang: [WANXIANG_DEFAULT_MODEL, "wan2.7-image-pro"],
} as const;

/** Wan 2.7 size presets valid with image input (4K is text-to-image pro only). */
export const WANXIANG_SIZE_PRESETS = ["1K", "2K"] as const;

/** Official Wan 2.7 seed range. */
export const WANXIANG_SEED_MAX = 2_147_483_647;

/** Defaults shown as placeholders in the form. */
export const PROVIDER_PARAMETER_DEFAULTS = {
  seedreamModel: SEEDREAM_DEFAULT_MODEL,
  wanxiangModel: WANXIANG_DEFAULT_MODEL,
  wanxiangSize: WANXIANG_DEFAULT_SIZE,
} as const;

const modelIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, "model id may contain only letters, digits, . _ -");

const pixelSizeSchema = z
  .string()
  .trim()
  .regex(/^\d{3,5}x\d{3,5}$/, 'size must be WIDTHxHEIGHT, e.g. "1280x720"');

const apiKeySchema = z
  .string()
  .trim()
  .min(8, "API key looks too short")
  .max(512)
  .regex(/^[\x21-\x7e]+$/, "API key must be printable ASCII without spaces");

const seedreamSettingsSchema = z.strictObject({
  apiKey: apiKeySchema.optional(),
  model: modelIdSchema.optional(),
  /** Omitted = derive WIDTHxHEIGHT from the composition PNG (adapter default). */
  size: pixelSizeSchema.optional(),
  watermark: z.boolean().optional(),
});

const wanxiangSettingsSchema = z.strictObject({
  apiKey: apiKeySchema.optional(),
  model: modelIdSchema.optional(),
  size: z.union([z.enum(WANXIANG_SIZE_PRESETS), pixelSizeSchema]).optional(),
  seed: z.number().int().min(0).max(WANXIANG_SEED_MAX).optional(),
  watermark: z.boolean().optional(),
  baseUrl: z
    .string()
    .trim()
    .refine((value) => {
      try {
        assertAllowedProviderUrl(value);
        return value.startsWith("https://");
      } catch {
        return false;
      }
    }, "base URL must be a public https:// URL")
    .optional(),
});

/** Shape of the git-ignored settings file. Every field is optional (env fallback). */
export const providerSettingsFileSchema = z.strictObject({
  version: z.literal(PROVIDER_SETTINGS_VERSION),
  imageProvider: z.enum(IMAGE_PROVIDER_IDS).optional(),
  seedream: seedreamSettingsSchema.default({}),
  wanxiang: wanxiangSettingsSchema.default({}),
});

export type ProviderSettingsFile = z.infer<typeof providerSettingsFileSchema>;

export function emptyProviderSettings(): ProviderSettingsFile {
  return { version: PROVIDER_SETTINGS_VERSION, seedream: {}, wanxiang: {} };
}

/**
 * Update request from the settings page. Key semantics: an omitted/blank
 * `apiKey` keeps the stored key; `clearApiKey: true` removes it. Parameter
 * fields are replaced wholesale (null/omitted = back to the default).
 */
const keyUpdateFields = {
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
};

export const providerSettingsUpdateSchema = z.strictObject({
  imageProvider: z.enum(IMAGE_PROVIDER_IDS),
  seedream: z.strictObject({
    ...keyUpdateFields,
    model: z.string().optional(),
    size: z.string().optional(),
    watermark: z.boolean().optional(),
  }),
  wanxiang: z.strictObject({
    ...keyUpdateFields,
    model: z.string().optional(),
    size: z.string().optional(),
    seed: z.number().nullable().optional(),
    watermark: z.boolean().optional(),
    baseUrl: z.string().optional(),
  }),
});

export type ProviderSettingsUpdate = z.infer<typeof providerSettingsUpdateSchema>;

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? undefined : trimmed;
}

function nextKey(
  current: string | undefined,
  update: { apiKey?: string; clearApiKey?: boolean },
): string | undefined {
  if (update.clearApiKey === true) {
    return undefined;
  }
  return blankToUndefined(update.apiKey) ?? current;
}

function dropUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/**
 * Applies an update to the stored settings and validates the result. Returns
 * the field-level messages on failure; never throws for bad input.
 */
export function applyProviderSettingsUpdate(
  current: ProviderSettingsFile,
  rawUpdate: unknown,
): { ok: true; settings: ProviderSettingsFile } | { ok: false; errors: string[] } {
  const parsedUpdate = providerSettingsUpdateSchema.safeParse(rawUpdate);
  if (!parsedUpdate.success) {
    return { ok: false, errors: formatIssues(parsedUpdate.error) };
  }
  const update = parsedUpdate.data;
  const candidate = {
    version: PROVIDER_SETTINGS_VERSION,
    imageProvider: update.imageProvider,
    seedream: dropUndefined({
      apiKey: nextKey(current.seedream.apiKey, update.seedream),
      model: blankToUndefined(update.seedream.model),
      size: blankToUndefined(update.seedream.size),
      watermark: update.seedream.watermark,
    }),
    wanxiang: dropUndefined({
      apiKey: nextKey(current.wanxiang.apiKey, update.wanxiang),
      model: blankToUndefined(update.wanxiang.model),
      size: blankToUndefined(update.wanxiang.size),
      seed: update.wanxiang.seed ?? undefined,
      watermark: update.wanxiang.watermark,
      baseUrl: blankToUndefined(update.wanxiang.baseUrl),
    }),
  };
  const validated = providerSettingsFileSchema.safeParse(candidate);
  if (!validated.success) {
    return { ok: false, errors: formatIssues(validated.error) };
  }
  return { ok: true, settings: validated.data };
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) =>
    issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
  );
}

/** The process-environment surface the enhanced-frame route already reads. */
export interface ProviderProcessEnv extends ProductionAdapterEnv {
  imageProvider?: string;
}

/** Fully resolved adapter environment: settings-file values win over process env. */
export interface EffectiveProviderEnv extends ProviderProcessEnv {
  seedreamWatermark?: boolean;
  wanxiangModel?: string;
  wanxiangSize?: string;
  wanxiangSeed?: number;
  wanxiangWatermark?: boolean;
}

export function resolveEffectiveProviderEnv(
  processEnv: ProviderProcessEnv,
  settings: ProviderSettingsFile | null,
): EffectiveProviderEnv {
  const file = settings ?? emptyProviderSettings();
  return {
    imageProvider: file.imageProvider ?? processEnv.imageProvider,
    arkApiKey: file.seedream.apiKey ?? processEnv.arkApiKey,
    dashscopeApiKey: file.wanxiang.apiKey ?? processEnv.dashscopeApiKey,
    dashscopeBaseUrl: file.wanxiang.baseUrl ?? processEnv.dashscopeBaseUrl,
    seedreamModel: file.seedream.model ?? processEnv.seedreamModel,
    seedreamSize: file.seedream.size ?? processEnv.seedreamSize,
    seedreamWatermark: file.seedream.watermark,
    wanxiangModel: file.wanxiang.model,
    wanxiangSize: file.wanxiang.size,
    wanxiangSeed: file.wanxiang.seed,
    wanxiangWatermark: file.wanxiang.watermark,
  };
}

export type KeySource = "settings" | "env" | "none";

export interface MaskedKey {
  configured: boolean;
  source: KeySource;
  /** Last four characters only; the full key never leaves the server. */
  last4: string;
}

function maskKey(fileKey: string | undefined, envKey: string | undefined): MaskedKey {
  const fromFile = blankToUndefined(fileKey);
  const fromEnv = blankToUndefined(envKey);
  const key = fromFile ?? fromEnv;
  return {
    configured: key !== undefined,
    source: fromFile !== undefined ? "settings" : fromEnv !== undefined ? "env" : "none",
    last4: key !== undefined && key.length >= 8 ? key.slice(-4) : "",
  };
}

/** Browser-safe view of the effective settings. Contains no secret. */
export interface ProviderSettingsView {
  storagePath: string;
  activeProvider: string;
  activeProviderSource: "settings" | "env" | "default";
  seedream: {
    key: MaskedKey;
    model: string;
    size: string;
    watermark: boolean;
  };
  wanxiang: {
    key: MaskedKey;
    model: string;
    size: string;
    seed: number | null;
    watermark: boolean;
    baseUrl: string;
  };
  knownModels: typeof KNOWN_PROVIDER_MODELS;
  wanxiangSizePresets: typeof WANXIANG_SIZE_PRESETS;
  defaults: typeof PROVIDER_PARAMETER_DEFAULTS;
}

export function buildProviderSettingsView(
  processEnv: ProviderProcessEnv,
  settings: ProviderSettingsFile | null,
  storagePath: string,
): ProviderSettingsView {
  const file = settings ?? emptyProviderSettings();
  const effective = resolveEffectiveProviderEnv(processEnv, file);
  const envProvider = blankToUndefined(processEnv.imageProvider);
  return {
    storagePath,
    activeProvider: blankToUndefined(effective.imageProvider) ?? "mock",
    activeProviderSource:
      file.imageProvider !== undefined ? "settings" : envProvider !== undefined ? "env" : "default",
    seedream: {
      key: maskKey(file.seedream.apiKey, processEnv.arkApiKey),
      model: effective.seedreamModel ?? "",
      size: effective.seedreamSize ?? "",
      watermark: effective.seedreamWatermark ?? false,
    },
    wanxiang: {
      key: maskKey(file.wanxiang.apiKey, processEnv.dashscopeApiKey),
      model: effective.wanxiangModel ?? "",
      size: effective.wanxiangSize ?? "",
      seed: effective.wanxiangSeed ?? null,
      watermark: effective.wanxiangWatermark ?? false,
      baseUrl: effective.dashscopeBaseUrl ?? "",
    },
    knownModels: KNOWN_PROVIDER_MODELS,
    wanxiangSizePresets: WANXIANG_SIZE_PRESETS,
    defaults: PROVIDER_PARAMETER_DEFAULTS,
  };
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Hostname part of a Host header value ("localhost:3000" -> "localhost"). */
function hostnameOf(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed : trimmed.slice(0, end + 1);
  }
  const colon = trimmed.lastIndexOf(":");
  return colon === -1 ? trimmed : trimmed.slice(0, colon);
}

export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (typeof hostHeader !== "string" || hostHeader.trim() === "") {
    return false;
  }
  return LOOPBACK_HOSTNAMES.has(hostnameOf(hostHeader));
}

/**
 * Gate for the settings page and API. The Host check rejects DNS-rebinding and
 * non-loopback access; any forwarding header must also be loopback. The
 * servers bind 127.0.0.1 (package.json), so a LAN peer cannot connect at all —
 * the header checks are the second layer, not the only one.
 */
export function isLocalSettingsRequestAllowed(headers: {
  get(name: string): string | null;
}): boolean {
  if (!isLoopbackHost(headers.get("host"))) {
    return false;
  }
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost !== null && !forwardedHost.split(",").every((h) => isLoopbackHost(h))) {
    return false;
  }
  const forwardedFor = headers.get("x-forwarded-for");
  if (
    forwardedFor !== null &&
    !forwardedFor.split(",").every((address) => {
      const value = address.trim().toLowerCase();
      return value === "::1" || value === "::ffff:127.0.0.1" || /^127\.\d+\.\d+\.\d+$/.test(value);
    })
  ) {
    return false;
  }
  return true;
}

/**
 * Extra gate for writes (anti-CSRF): the browser must send a loopback Origin
 * whose host equals the Host header, and must not mark the request cross-site.
 */
export function isLocalSettingsWriteAllowed(headers: {
  get(name: string): string | null;
}): boolean {
  if (!isLocalSettingsRequestAllowed(headers)) {
    return false;
  }
  const origin = headers.get("origin");
  if (origin === null) {
    return false;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  if (!isLoopbackHost(originHost) || originHost !== (headers.get("host") ?? "").toLowerCase()) {
    return false;
  }
  const fetchSite = headers.get("sec-fetch-site");
  return fetchSite === null || fetchSite === "same-origin";
}
