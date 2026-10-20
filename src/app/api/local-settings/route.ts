/**
 * GET/PUT /api/local-settings (D034) — localhost-only provider settings.
 *
 * Answers 404 to any request that is not loopback (Host + forwarding headers),
 * so the endpoint is indistinguishable from a missing route elsewhere. Writes
 * additionally require a same-origin loopback Origin (anti-CSRF). Responses
 * never contain an API key — only the masked view (last four characters).
 */
import {
  ProviderSettingsFileError,
  providerProcessEnv,
  providerSettingsPath,
  readProviderSettings,
  writeProviderSettings,
} from "@/features/provider-settings/file-store";
import {
  applyProviderSettingsUpdate,
  buildProviderSettingsView,
  emptyProviderSettings,
  isLocalSettingsRequestAllowed,
  isLocalSettingsWriteAllowed,
} from "@/features/provider-settings/settings";

const NO_STORE = { "Cache-Control": "no-store" };

function notFound(): Response {
  return new Response("Not Found", { status: 404, headers: NO_STORE });
}

export async function GET(request: Request): Promise<Response> {
  if (!isLocalSettingsRequestAllowed(request.headers)) {
    return notFound();
  }
  const filePath = providerSettingsPath();
  try {
    const settings = await readProviderSettings(filePath);
    return Response.json(buildProviderSettingsView(providerProcessEnv(), settings, filePath), {
      headers: NO_STORE,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json(
      { error: "settings_unreadable", message },
      { status: 500, headers: NO_STORE },
    );
  }
}

export async function PUT(request: Request): Promise<Response> {
  if (!isLocalSettingsRequestAllowed(request.headers)) {
    return notFound();
  }
  if (!isLocalSettingsWriteAllowed(request.headers)) {
    return Response.json(
      {
        error: "cross_origin_write_refused",
        message: "settings can only be saved from this local page",
      },
      { status: 403, headers: NO_STORE },
    );
  }
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return Response.json(
      { error: "invalid_body", message: "body must be application/json" },
      { status: 415, headers: NO_STORE },
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "invalid_body", message: "body is not valid JSON" },
      { status: 400, headers: NO_STORE },
    );
  }

  const filePath = providerSettingsPath();
  let current;
  try {
    current = (await readProviderSettings(filePath)) ?? emptyProviderSettings();
  } catch (error) {
    // A corrupt file must not block recovery: start from empty settings, but
    // keys stored in the corrupt file are not carried over.
    if (!(error instanceof ProviderSettingsFileError)) {
      throw error;
    }
    current = emptyProviderSettings();
  }
  const applied = applyProviderSettingsUpdate(current, body);
  if (!applied.ok) {
    return Response.json(
      { error: "invalid_settings", message: applied.errors.join("; "), errors: applied.errors },
      { status: 400, headers: NO_STORE },
    );
  }
  await writeProviderSettings(applied.settings, filePath);
  return Response.json(
    buildProviderSettingsView(providerProcessEnv(), applied.settings, filePath),
    {
      headers: NO_STORE,
    },
  );
}
