# P0.2 回复草稿：《任务拆解与分工 v1.0》§6（待 Jorixry 确认后发出）

> 本文件是技术侧根据本仓库实际进展起草的**建议答复**，不是已确认的分工。发出前请 Jorixry 逐条确认或改写；Salmon/Hermes 的接受需要他们本人回执。

验收更新：本轮已完成独立工程核验及两处回归修复，交付分支为 `codex/creator-mvp-verification`，详见[验收记录](2026-10-25-independent-acceptance.md)。第 2 条关于原工作区未提交的描述为草稿起草时状态；当前提交按完整功能及证据文档两包整理，不宣称已获得双方分工回执。

1. **核心 / 非核心目录划分**：建议同意，并补充新目录归属——核心：`src/domain/`（含 `content-template.ts`、`storyboard-*.ts`、`framing.ts`）、`src/state/`、`src/features/storyboard-file/`、`src/features/export-package/zip-*.ts`、`scripts/lib/`、`content/schema/`；非核心：`src/app/`、`src/features/storyboard-board/`、`src/features/storyboard-editor/`、`src/features/creator-export/ExportPanel.tsx`、`content/templates/`、`content/composites/` 的 YAML 录入、`docs/`。
2. **分支约定**：建议改为“每包一个分支 → PR 进 main → Jorixry 合并”。现状说明：本轮 P9–P11 的实现目前全部在 `feature/local-settings` 工作区、尚未提交；建议先按包拆分提交（文档 / 内容格式迁移 / 领域与存储 / 界面 / 测试证据），再开 PR。
3. **验收方式**：建议 Jorixry 本人审 + Hermes 按 spec 核对；全套检查（unit / e2e / tsc / eslint / build）作为合并前门槛。
4. **包编号**：同意从 Prompt 9 写入 `docs/CODEX_PROMPTS.md`（已补充 9A–11E 任务卡与完成记录）。仓库决策编号与来件不同（来件 D034–D046 → 仓库 D036–D047，来件 D045 → 仓库 D035），请 Hermes 后续文档使用仓库编号。
5. **3D 参数草案审核意见**：见 [P9C2 审核意见](2026-10-25-p9c2-template-draft-review.md)。
