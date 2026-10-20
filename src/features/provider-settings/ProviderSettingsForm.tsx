"use client";

/**
 * Local generation settings form (D034).
 *
 * Imports types only from ./settings — the validation core stays on the
 * server (it pulls node:net through the outbound-URL policy). API key inputs
 * are write-only: the browser only ever sees the masked last four characters,
 * a blank key field keeps the stored key, and "clear" removes it.
 */
import { useState, type FormEvent } from "react";

import type { MaskedKey, ProviderSettingsView } from "./settings";

const CUSTOM = "__custom__";

type ProviderId = "mock" | "seedream" | "wanxiang";

const PROVIDER_LABELS: Record<ProviderId, string> = {
  mock: "mock（确定性本地模拟，不联网、不计费）",
  seedream: "Seedream（火山方舟，主用）",
  wanxiang: "万相 Wan 2.7（阿里云百炼，备用）",
};

function keySummary(key: MaskedKey): string {
  if (!key.configured) {
    return "未配置";
  }
  const source = key.source === "settings" ? "本页设置" : "环境变量 .env.local";
  return `已配置 ····${key.last4}（来源：${source}）`;
}

function ModelPicker({
  testId,
  value,
  known,
  defaultModel,
  onChange,
}: {
  testId: string;
  value: string;
  known: readonly string[];
  defaultModel: string;
  onChange: (value: string) => void;
}) {
  const [customMode, setCustomMode] = useState(value !== "" && !known.includes(value));
  const selectValue = customMode ? CUSTOM : value === "" ? defaultModel : value;
  return (
    <div className="settings-field">
      <label>
        模型
        <select
          data-testid={`${testId}-model`}
          value={selectValue}
          onChange={(event) => {
            if (event.target.value === CUSTOM) {
              setCustomMode(true);
              onChange("");
            } else {
              setCustomMode(false);
              onChange(event.target.value);
            }
          }}
        >
          {known.map((model) => (
            <option key={model} value={model}>
              {model}
              {model === defaultModel ? "（默认）" : ""}
            </option>
          ))}
          <option value={CUSTOM}>自定义模型 ID…</option>
        </select>
      </label>
      {customMode && (
        <input
          type="text"
          data-testid={`${testId}-model-custom`}
          placeholder="控制台「模型 API」页上的完整模型 ID"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

function KeyField({
  testId,
  label,
  current,
  value,
  clear,
  onValue,
  onClear,
}: {
  testId: string;
  label: string;
  current: MaskedKey;
  value: string;
  clear: boolean;
  onValue: (value: string) => void;
  onClear: (clear: boolean) => void;
}) {
  return (
    <div className="settings-field">
      <label>
        {label}
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          data-testid={`${testId}-api-key`}
          placeholder={current.configured ? "留空 = 保持现有 key" : "粘贴 API key"}
          value={value}
          disabled={clear}
          onChange={(event) => onValue(event.target.value)}
        />
      </label>
      <p className="control-hint" data-testid={`${testId}-key-status`}>
        {keySummary(current)}
      </p>
      {current.source === "settings" && (
        <label className="settings-inline">
          <input
            type="checkbox"
            data-testid={`${testId}-clear-key`}
            checked={clear}
            onChange={(event) => onClear(event.target.checked)}
          />
          清除本页保存的 key
        </label>
      )}
      {current.source === "env" && (
        <p className="control-hint">此 key 来自 .env.local；在这里填写新 key 会优先使用新 key。</p>
      )}
    </div>
  );
}

export function ProviderSettingsForm({ initialView }: { initialView: ProviderSettingsView }) {
  const [view, setView] = useState(initialView);
  const [provider, setProvider] = useState<ProviderId>(
    (["mock", "seedream", "wanxiang"] as const).find((id) => id === initialView.activeProvider) ??
      "mock",
  );

  const [seedreamKey, setSeedreamKey] = useState("");
  const [seedreamClear, setSeedreamClear] = useState(false);
  const [seedreamModel, setSeedreamModel] = useState(initialView.seedream.model);
  const [seedreamSize, setSeedreamSize] = useState(initialView.seedream.size);
  const [seedreamWatermark, setSeedreamWatermark] = useState(initialView.seedream.watermark);

  const [wanKey, setWanKey] = useState("");
  const [wanClear, setWanClear] = useState(false);
  const [wanModel, setWanModel] = useState(initialView.wanxiang.model);
  const [wanSize, setWanSize] = useState(initialView.wanxiang.size);
  const [wanSeed, setWanSeed] = useState(
    initialView.wanxiang.seed === null ? "" : String(initialView.wanxiang.seed),
  );
  const [wanWatermark, setWanWatermark] = useState(initialView.wanxiang.watermark);
  const [wanBaseUrl, setWanBaseUrl] = useState(initialView.wanxiang.baseUrl);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const wanSizeIsPreset = (view.wanxiangSizePresets as readonly string[]).includes(wanSize);
  const [wanSizeCustom, setWanSizeCustom] = useState(wanSize !== "" && !wanSizeIsPreset);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    const seedText = wanSeed.trim();
    const seed = seedText === "" ? null : Number(seedText);
    if (seed !== null && !Number.isInteger(seed)) {
      setMessage({ kind: "error", text: "seed 必须是整数（留空 = 随机）" });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/local-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageProvider: provider,
          seedream: {
            apiKey: seedreamKey,
            clearApiKey: seedreamClear,
            model: seedreamModel,
            size: seedreamSize,
            watermark: seedreamWatermark,
          },
          wanxiang: {
            apiKey: wanKey,
            clearApiKey: wanClear,
            model: wanModel,
            size: wanSize,
            seed,
            watermark: wanWatermark,
            baseUrl: wanBaseUrl,
          },
        }),
      });
      const payload = (await response.json()) as ProviderSettingsView & { message?: string };
      if (!response.ok) {
        setMessage({ kind: "error", text: `保存失败：${payload.message ?? response.status}` });
        return;
      }
      setView(payload);
      setSeedreamKey("");
      setWanKey("");
      setSeedreamClear(false);
      setWanClear(false);
      setMessage({ kind: "ok", text: "已保存。下一次生成增强首帧将使用这些设置。" });
    } catch (error) {
      setMessage({
        kind: "error",
        text: `保存失败：${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const activeKeyMissing =
    (provider === "seedream" && !view.seedream.key.configured && seedreamKey.trim() === "") ||
    (provider === "wanxiang" && !view.wanxiang.key.configured && wanKey.trim() === "");

  return (
    <form className="settings-form" data-testid="provider-settings-form" onSubmit={submit}>
      <fieldset className="control-group">
        <legend className="control-group-label">当前启用的图像服务商</legend>
        {(Object.keys(PROVIDER_LABELS) as ProviderId[]).map((id) => (
          <label key={id} className="settings-inline">
            <input
              type="radio"
              name="imageProvider"
              value={id}
              data-testid={`settings-provider-${id}`}
              checked={provider === id}
              onChange={() => setProvider(id)}
            />
            {PROVIDER_LABELS[id]}
          </label>
        ))}
        <p className="control-hint" data-testid="settings-active-provider">
          已生效：{view.activeProvider}（来源：
          {view.activeProviderSource === "settings"
            ? "本页设置"
            : view.activeProviderSource === "env"
              ? "环境变量 IMAGE_PROVIDER"
              : "默认"}
          ）
        </p>
        {provider !== "mock" && (
          <p className="command-warning">
            真实服务商按次计费：每次点击「生成增强首帧」都可能产生费用；超时或网络失败时也可能已计费。
          </p>
        )}
        {activeKeyMissing && (
          <p className="command-warning" data-testid="settings-key-missing">
            所选服务商还没有 API key，生成时会返回「凭据缺失」。
          </p>
        )}
      </fieldset>

      <fieldset className="control-group" data-testid="settings-seedream">
        <legend className="control-group-label">Seedream（火山方舟 Ark）</legend>
        <KeyField
          testId="seedream"
          label="ARK API key"
          current={view.seedream.key}
          value={seedreamKey}
          clear={seedreamClear}
          onValue={setSeedreamKey}
          onClear={setSeedreamClear}
        />
        <ModelPicker
          testId="seedream"
          value={seedreamModel}
          known={view.knownModels.seedream}
          defaultModel={view.defaults.seedreamModel}
          onChange={setSeedreamModel}
        />
        <div className="settings-field">
          <label>
            输出尺寸
            <input
              type="text"
              data-testid="seedream-size"
              placeholder="留空 = 按构图图尺寸自动（如 1280x720）"
              value={seedreamSize}
              onChange={(event) => setSeedreamSize(event.target.value)}
            />
          </label>
          <p className="control-hint">格式 WIDTHxHEIGHT。建议留空，保持与构图一致的宽高比。</p>
        </div>
        <label className="settings-inline">
          <input
            type="checkbox"
            data-testid="seedream-watermark"
            checked={seedreamWatermark}
            onChange={(event) => setSeedreamWatermark(event.target.checked)}
          />
          添加 AI 生成水印
        </label>
        <p className="control-hint">
          seed、guidance_scale 等参数尚未经官方文档确认（见 docs/PROVIDER_SPIKE.md），暂不开放。
        </p>
      </fieldset>

      <fieldset className="control-group" data-testid="settings-wanxiang">
        <legend className="control-group-label">万相 Wan 2.7（阿里云百炼 DashScope）</legend>
        <KeyField
          testId="wanxiang"
          label="DashScope API key"
          current={view.wanxiang.key}
          value={wanKey}
          clear={wanClear}
          onValue={setWanKey}
          onClear={setWanClear}
        />
        <ModelPicker
          testId="wanxiang"
          value={wanModel}
          known={view.knownModels.wanxiang}
          defaultModel={view.defaults.wanxiangModel}
          onChange={setWanModel}
        />
        <div className="settings-field">
          <label>
            输出尺寸
            <select
              data-testid="wanxiang-size"
              value={wanSizeCustom ? CUSTOM : wanSize === "" ? view.defaults.wanxiangSize : wanSize}
              onChange={(event) => {
                if (event.target.value === CUSTOM) {
                  setWanSizeCustom(true);
                  setWanSize("");
                } else {
                  setWanSizeCustom(false);
                  setWanSize(event.target.value);
                }
              }}
            >
              {view.wanxiangSizePresets.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                  {preset === view.defaults.wanxiangSize ? "（默认）" : ""}
                </option>
              ))}
              <option value={CUSTOM}>自定义 WIDTHxHEIGHT…</option>
            </select>
          </label>
          {wanSizeCustom && (
            <input
              type="text"
              data-testid="wanxiang-size-custom"
              placeholder="如 1280x720"
              value={wanSize}
              onChange={(event) => setWanSize(event.target.value)}
            />
          )}
          <p className="control-hint">
            带图输入时输出宽高比跟随构图图；4K 仅 pro 文生图可用，此处不提供。
          </p>
        </div>
        <div className="settings-field">
          <label>
            seed
            <input
              type="number"
              min={0}
              step={1}
              data-testid="wanxiang-seed"
              placeholder="留空 = 随机"
              value={wanSeed}
              onChange={(event) => setWanSeed(event.target.value)}
            />
          </label>
          <p className="control-hint">范围 0–2147483647；固定 seed 便于对比不同参数的效果。</p>
        </div>
        <label className="settings-inline">
          <input
            type="checkbox"
            data-testid="wanxiang-watermark"
            checked={wanWatermark}
            onChange={(event) => setWanWatermark(event.target.checked)}
          />
          添加「AI生成」角标
        </label>
        <div className="settings-field">
          <label>
            专属域名（可选）
            <input
              type="text"
              data-testid="wanxiang-base-url"
              placeholder="https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com"
              value={wanBaseUrl}
              onChange={(event) => setWanBaseUrl(event.target.value)}
            />
          </label>
        </div>
      </fieldset>

      <div className="control-group">
        <button type="submit" data-testid="settings-save" disabled={saving}>
          {saving ? "保存中…" : "保存设置"}
        </button>
        {message !== null && (
          <p
            className={message.kind === "ok" ? "control-hint" : "command-warning"}
            data-testid="settings-message"
            role="status"
          >
            {message.text}
          </p>
        )}
        <p className="control-hint" data-testid="settings-storage-path">
          保存位置：{view.storagePath}
        </p>
      </div>
    </form>
  );
}
