# 模板格式迁移证据包（P9B3 / G1 材料）

- 日期：2026-10-25
- 依据：[D035 导演确认](2026-10-22-format-migration-confirmation.md)（纯格式迁移、几何数值不变、白模图逐像素一致的，沿用原书面批准）
- 原书面批准：[2026-10-11 OTS v3 书面批准](2026-10-11-ots-v3-written-approval.md)
- 状态：**工程证据已生成；导演 G1 对本证据的确认待回执**。在回执前，OTS v4 依 D035 保持 `approved`；若导演对证据有异议，回退为 v3 内容即可（迁移前 YAML 原样存于 `tests/fixtures/legacy-templates/`）。

## 1. 迁移映射

| 模板 | 迁移前 | 迁移后 | reviewStatus | 迁移内容 |
| --- | --- | --- | --- | --- |
| `dialogue_ots_a_to_b` | v3（approved，2026-10-11 书面批准） | v4 | approved（D035 沿用） | `characters` → `slots`；语义 token `character_a/b` → `slot_1/2` |
| `dialogue_ots_b_to_a` | v3（approved，同上） | v4 | approved（D035 沿用） | 同上 |
| `dialogue_medium_two_shot` | v2（engineering_ready） | v3 | engineering_ready（不变） | 同上；仍需 3D 评审 + 书面批准 |

每个迁移后模板带 `formatMigration: { fromVersion, kind: format_only, evidence }` 字段，指回本文件。迁移**未新增** `lookAtSlot`（看向跟随是新行为，不属于格式迁移；见 §5）。

## 2. 数值对照（程序生成）

[comparison.md](evidence/2026-10-25-format-migration/comparison.md) 由 `tests/e2e/format-migration-evidence.spec.ts` 生成。逐项比对迁移前 YAML 与迁移后 YAML 的画幅、相机 position/target/焦距/景别、运动数据（start/end/时长/缓动）、每个人物的站位与朝向、语义 token（经遗留视图还原）、验收线和 reviewStatus：**全部相同**。

## 3. 白模图逐像素比对

同一构建、同一浏览器（Playwright Desktop Chrome）、1280×720、DPR 1、无名字标签，经与导出相同的就绪门控采集，解码为 RGBA 后逐像素比较，零容差：

| 模板 | 迁移前 vs 迁移后（创作者路径：空镜头 + 两名成人角色 + 套模板） | 迁移前 vs 迁移后（旧会话迁移路径） |
| --- | --- | --- |
| dialogue_medium_two_shot | 0 个不同像素 | 0 个不同像素 |
| dialogue_ots_a_to_b | 0 个不同像素 | 0 个不同像素 |
| dialogue_ots_b_to_a | 0 个不同像素 | 0 个不同像素 |

图片：[evidence/2026-10-25-format-migration/](evidence/2026-10-25-format-migration/)（`*-before-v*.png` 为迁移前，`*-after-v*-applied.png` / `*-migrated.png` 为迁移后）。

## 4. 验收线复核

白模图逐像素相同，构图验收线与迁移前的评审状态相同：OTS 两模板按 2026-10-11 批准时的达标状态不变（前景肩占比、B/A 胸上入画、双眼上三分之一、未越轴）；验收线原文逐字未改。原批准覆盖范围：16:9 相机视图。本迁移不扩展到 9:16 或新画幅。

## 5. 不在本证据覆盖范围内（需另行评审）

- 看向跟随（`lookAtSlot`）、POV、身高档、候场位、3 人等新行为：未加入这三个模板；新模板使用时须走 G2。
- 新编辑器中对模板应用后的任何手动修改：属于用户编辑，不受模板批准覆盖（导出时会标出与模板的差异）。
- 旧 prompt golden 的变化：六份旧 v1 golden 仅第 2 行 `template=<id>@v<N>` 的版本号随迁移 +1（medium v2→v3，OTS v3→v4），正文逐字节不变。

## 6. 请导演确认（G1）

请确认：上述三模板的格式迁移满足 D035 条件（几何数值不变、白模图逐像素一致），OTS v4 沿用 2026-10-11 书面批准；medium v3 仍待 3D 评审与书面批准。回复后归档至 `docs/approvals/`。
