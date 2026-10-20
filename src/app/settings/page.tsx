/**
 * Local generation settings page (D034).
 *
 * Exists only for loopback requests: any other Host (or a non-loopback
 * forwarding header) gets the ordinary 404, so the page is invisible outside
 * the developer's own machine. The initial view is the masked, secret-free
 * projection; API keys are write-only from the browser's point of view.
 */
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProviderSettingsForm } from "@/features/provider-settings/ProviderSettingsForm";
import {
  providerProcessEnv,
  providerSettingsPath,
  readProviderSettings,
} from "@/features/provider-settings/file-store";
import {
  buildProviderSettingsView,
  isLocalSettingsRequestAllowed,
} from "@/features/provider-settings/settings";

export const metadata: Metadata = {
  title: "本地生成设置 · Storyboard Director MVP",
  robots: { index: false, follow: false },
};

export default async function LocalSettingsPage() {
  if (!isLocalSettingsRequestAllowed(await headers())) {
    notFound();
  }
  const filePath = providerSettingsPath();
  let loadError: string | null = null;
  let settings = null;
  try {
    settings = await readProviderSettings(filePath);
  } catch (error) {
    loadError = error instanceof Error ? error.message : String(error);
  }
  const view = buildProviderSettingsView(providerProcessEnv(), settings, filePath);
  return (
    <main className="settings-page">
      <header className="settings-header">
        <h1>本地生成设置</h1>
        <p className="control-hint">
          仅在本机（localhost）可见。API key 只保存在服务端的本地文件中，不会回传到浏览器、不进入
          git、不写入导出包。同一时间只启用一个图像服务商（D027
          单活）；保存后下一次生成立即生效，无需重启。
        </p>
        <p>
          <Link href="/">← 返回工作台</Link>
        </p>
      </header>
      {loadError !== null && (
        <p className="command-warning" data-testid="settings-load-error">
          现有设置文件无法读取：{loadError}。重新保存将以空设置覆盖（原文件中的 key 不会保留）。
        </p>
      )}
      <ProviderSettingsForm initialView={view} />
    </main>
  );
}
