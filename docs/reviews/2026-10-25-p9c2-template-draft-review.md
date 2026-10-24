# P9C2 审核意见：《第一批模板 3D 参数草案 v0.1》

- 审核日期：2026-10-25 · 审核：技术侧（Jorixry 角色，P9C2）
- 草案原件：[references/2026-10-22-director-iteration/2026-10-22_第一批模板3D参数草案_v0.1.md](../references/2026-10-22-director-iteration/2026-10-22_第一批模板3D参数草案_v0.1.md)
- 结论：**数值通过，按原数值录入为 `engineering_ready`（P9C3 已完成）**；字段写法按下文调整；专业取舍待导演 G2。

## 1. 数值复核

用仓库 `camera-math.ts` 的视场角与 three.js `lookAt` 独立重算各关键点 NDC，与草案一致：

| 模板 | 复核结果 |
| --- | --- |
| reaction_close_up | 头顶 y 0.97、双眼 0.34、胸 −1.13（出画）；面部与相机夹角约 48° ✓ |
| pov_shot | 主体 x 0.00、双眼 0.27、腰 −0.74 ✓；slot_2 看向 slot_1 解析为 −60.9° ✓ |
| centered_symmetry | x ±0.27、头顶 0.42、脚 −0.91 ✓ |
| negative_space | x 0.53、人高约 27% 画高 ✓ |
| three_shot_triangle | x ±0.63 / 0.00；眼线 0.17–0.18 ✓ |
| OTS v3 交叉验证 | 前景 A 头部 x −0.90 ✓ |

工程约束（内容管线自动检查）：全部人物在房间内缩 0.3 m 范围内、间距 ≥ 0.6 m；相机与 target 在房间内、二者距离 ≥ 0.3 m。✓

## 2. 对检查清单的答复

1. **坐标约定**：房间范围、`rotationYDeg`（0 = 面向 +z）与引擎一致。`lookAtSlot` 语义一致，但写法改为槽位 ID：`lookAtSlot: slot_1`（不用 1 起始的数字）。槽位必须按 `slot_1..slot_n` 顺序编号。
2. **schema 扩展**：`role: viewer` 已纳入（P9B1）；`composite` 未放进模板 schema，而是单独的 `content/composites/` + `shot-composite.schema.json`（组合不含几何，不应与模板混用）。POV 保留 2 人模板。
3. **实渲染复核**：草案 NDC 与仓库计算一致；P9C4 预览图在 `/dev/template-preview` 生成，供导演 G2 使用。
4. **未填字段**：`directorRuleIds` 留空；`promptSemantics` 只填结构性 token（主体槽位、模板名、焦距、static_camera），不代替专业语义；`acceptance` 中引自知识图谱的口径照录，其余条目标注“【工程自检，待导演确认】”。显示文案的叙事目的 / 情绪 / 使用时机标为“待导演补充”。新规则 ID（如 `negative_space_direction`）登记在 `OPEN_QUESTIONS.md`。
5. **待定项**：反应镜头视线方向、对称构图朝向、负空间留白方向、三人顶点角色——随 G2 材料一并送导演。

## 3. 与草案不同的处理

- **OTS 迁移不加 `lookAtSlot`**（草案 §1 建议加）。D035 只覆盖纯格式迁移；看向跟随会在人物被移动后改变朝向，属新行为，另行评审。证据见 [格式迁移证据包](../approvals/2026-10-25-format-migration-evidence.md)。
- 景别新增 `medium_long`（中全景），用于三人镜头（P9D 枚举补齐）。
- 新模板无运动数据（创作者 MVP 为静态，D037），因此不在旧版 v1 高级导出路径中出现。
- 参考图未登记：`referenceImage: pending`，登记前界面不显示参考图。
