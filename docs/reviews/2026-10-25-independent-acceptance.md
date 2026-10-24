# P9–P11 独立工程验收（2026-10-25）

结论：**工程验收通过，允许交接导演试用；不代表 G1/G2/G3 已确认。**

范围：ITER-00–ITER-10 / P9A–P11E。独立检查 `feature/local-settings` 的未提交实现，以 `0e16813` 为基线；交付分支为 `codex/creator-mvp-verification`。保留基线中的 D034 本地设置功能。开发者本轮明确授权修复已确认问题并提交推送。

## 发现与修复

1. **替换保存失败后不能重试**：原 `saveDraft` 先替换内存分镜板，再写 IndexedDB；写入失败后草稿仍指向已消失的原镜头 ID，再次保存报“要替换的镜头不存在”。现改为事务成功后才发布分镜板变更，失败保留原格位、草稿及渲染图片。
2. **组合镜头在中间格位保存时不相邻**：原第二镜统一追加到分镜板末尾。现按组件顺序插入到第一镜后方，保留其他镜头的相对顺序。

最初新增的两个回归用例均在旧实现失败；修复后通过。补充第三个用例验证组合保存失败后重试不遗留重复镜头。浏览器用例注入一次 IndexedDB 写入失败，检查草稿图片仍在、再次保存成功、组合顺序正确，刷新后图片及顺序仍在。

修改：`src/state/storyboard-store.ts`、`tests/unit/storyboard-store.test.ts`、`tests/e2e/creator-flow.spec.ts`。没有改变数据格式、导演参数或专业批准状态。

## 独立证据

| 检查 | 结果 |
| --- | --- |
| 修复前全量单测 | 40 文件 / 611 项通过 |
| 修复后全量 `npm test` | 41 文件 / 614 项通过 |
| 修复前完整 `CI=1 npx playwright test --retries=0` | 61 项通过，包含既有视觉基线 |
| 修复后 creator-flow + storyboard-persistence | 6 项通过，含新增故障重试用例；无自动重试 |
| `npm run validate:content` | 8 个模板、1 个组合、2 个 adapter 配置通过 |
| `npm run typecheck`、`npm run lint` | 修复后通过 |
| `npm run format:check` | 通过；仓库配置默认排除 docs/content/fixtures，不能当作这些文件的格式证据 |
| `npm run build` | 修复后通过 |
| D035 数值/像素复现 | 三模板 × 两条路径，均为零差异像素 |
| 迁移前 YAML 来源 | 三个 fixture 与 `0e16813:content/templates/dialogue/` 逐字节相同 |
| 六份旧 prompt golden | 规范化模板版本号后逐字节一致；仅第 2 行版本 +1 |
| 新模板可见性 | 五个新模板与组合均为 engineering_ready；默认编辑器使用 production loader，仅批准模板可选，dev=1 显式开放评审内容 |
| 冻结版本导出 | 已核对版本选择、白模 hash、prompt 源校验、JSON/diff 及名字标签重渲染均使用所选版本状态；单测及主流程验证编辑不覆盖旧版导出 |

环境说明：首次单测在系统沙箱临时目录发生旧 provider-settings 测试的 rename EPERM；TEMP/TMP 改为仓库 `tmp/acceptance-20261025` 后全量通过。首次沙箱构建发生 `.next` mkdir EPERM；获准在沙箱外执行构建和本地浏览器测试后通过。没有放宽断言或更新视觉基线。测试 provider 设置使用隔离路径；没有外部 AI 调用或 API 费用。

视觉检查包括 OTS A→B 迁移后白模图；像素测试只证明同一环境中的格式迁移一致性，不能替代导演的专业评审。三角色性能用例测得约 60.4 fps，是本机 headless 环境的观测值，不是所有设备的性能承诺。

## 提交与交接边界

- 源码、内容和配套测试互相依赖，作为一个完整功能提交；决策、来源、G1/G2 材料和本验收记录另作文档提交。不声称每个历史任务包已分别独立提交。
- 功能提交：`ed82266`。暂存内容的 whitespace 检查除外部来源草案的七处原有 Markdown 行尾双空格外通过；保留原文，未为清理格式改写协作证据。
- `.claude/` 与 `1.4验证及问题修复/` 留在本地，不纳入本轮提交；没有读取或提交 provider 密钥与 `.local/`。
- 工程检查通过不关闭导演 G1 迁移证据回执、G2 新模板与 medium v3 专业评审、G3 试用反馈。
- Salmon/Hermes 仍需本人接受分工并采用仓库决策编号；P0.2 答复仍是待 Jorixry 确认的草稿。本会话未向任何人发送消息。
- 儿童比例、景别/角度映射、相机高度和间距等工程默认值仍待导演校准。

后续入口：[G1 证据](../approvals/2026-10-25-format-migration-evidence.md)、[G2 评审请求](2026-10-25-g2-review-request.md)、[G3 试用指南](2026-10-25-g3-trial-guide.md)、[分工回复草稿](2026-10-25-p02-division-reply-draft.md)。
