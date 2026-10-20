/**
 * Server-only persistence for the local provider settings (D034).
 *
 * The file lives at `.local/provider-settings.json` (git-ignored) unless
 * PROVIDER_SETTINGS_PATH points elsewhere (browser tests use a scratch path).
 * Reads are per request, so a saved change takes effect on the next
 * generation without restarting the server. Writes are atomic (temp + rename).
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  providerSettingsFileSchema,
  type ProviderProcessEnv,
  type ProviderSettingsFile,
} from "./settings";

/** The server-side environment surface (.env.local) the settings file overrides. */
export function providerProcessEnv(): ProviderProcessEnv {
  return {
    imageProvider: process.env.IMAGE_PROVIDER,
    arkApiKey: process.env.ARK_API_KEY,
    dashscopeApiKey: process.env.DASHSCOPE_API_KEY,
    dashscopeBaseUrl: process.env.DASHSCOPE_BASE_URL,
    seedreamModel: process.env.SEEDREAM_MODEL,
    seedreamSize: process.env.SEEDREAM_SIZE,
  };
}

export function providerSettingsPath(): string {
  const override = (process.env.PROVIDER_SETTINGS_PATH ?? "").trim();
  // Runtime-only location (never bundled): opt out of Turbopack's file tracing.
  return path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    override !== "" ? override : path.join(".local", "provider-settings.json"),
  );
}

export class ProviderSettingsFileError extends Error {
  constructor(filePath: string, detail: string) {
    super(`provider settings file ${filePath} is invalid: ${detail}`);
    this.name = "ProviderSettingsFileError";
  }
}

/** Returns null when no file exists; throws ProviderSettingsFileError when it is corrupt. */
export async function readProviderSettings(
  filePath = providerSettingsPath(),
): Promise<ProviderSettingsFile | null> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ProviderSettingsFileError(filePath, "not valid JSON");
  }
  const parsed = providerSettingsFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new ProviderSettingsFileError(filePath, parsed.error.issues[0]?.message ?? "schema");
  }
  return parsed.data;
}

export async function writeProviderSettings(
  settings: ProviderSettingsFile,
  filePath = providerSettingsPath(),
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(temporary, filePath);
}
