# 导演复看单 · 2026-12-15

请分别回复两个版本的「批准」或「需修改」及具体意见。下表按 16:9、成人白模、静态机位渲染。黑色面片表示朝向，无法独立表达眼球方向。

| 模板 | 上次送审 | 本次复看 |
| --- | --- | --- |
| 反应近景 | ![v1](../2026-10-25-g2-template-preview/reaction_close_up-camera.png) | ![v2](reaction_close_up-camera.png) |
| 双人中景 | ![v3](../2026-10-25-g2-template-preview/dialogue_medium_two_shot-camera.png) | ![v4](dialogue_medium_two_shot-camera.png) |

1. **reaction_close_up@v2**　[俯视图](reaction_close_up-top.svg)。保持 85 mm，水平距离从 1.47 m 缩至 1.39 m，目标高度从 1.50 m 调至 1.52 m。人物朝向由 −30° 调至 10°，与镜头方向相差约 8°，按球形头部直径估算占画高约 67%。请确认偏转方向和取景。
2. **dialogue_medium_two_shot@v4**　[俯视图](dialogue_medium_two_shot-top.svg)。机位 1.62 → 1.42 m，35 mm、站位和目标高度 1.68 m 保持不变，仰角约 9.8°。请确认上方留白和仰角是否合适。原模板为胸上，图谱 4.2 为腰上且平视，是否保留本镜特例？
3. 请核对 [L4 预填表](L4.md)，补充情绪效果和未单列的验收线。三人镜头后方顶点按本次书面意见作为被夹击者，图谱通用理论另列。

## 已确认与待办

依据 [KAY YAN 12 月 8 日书面回件](feedback.md)，G1 已确认两支过肩 v4 沿用原批准。双人中景 v3 仅确认迁移一致性。G2 批准 pov_shot、centered_symmetry、negative_space、three_shot_triangle 和组合 shot_reverse_pair，均为 v1。组合验收增加「两镜视线在屏幕上相交」。儿童比例、景别与角度快捷键、6 m 上限及 0.4 m 最小间距均无异议。

[全套白模与俯视图](index.md) · [G3 试用路线](../2026-10-25-g3-trial-guide.md)。G3 由 Salmon 协调，尚无实际试用记录。

## 工程记录

v3 归入 content/legacy-import，仍经 JSON Schema、Zod 和规则校验，仅参与旧会话导入。v2、v3 沿用原机位，v4 不声明纯格式迁移。历史像素比对读取 v3。此轮未修改工程文件格式或数据库版本。

2026-12-15 验证通过 620 项单测及 64 项本机 Chrome 测试（无重试），包含 D035 像素比对、旧会话和导出。生产构建、lint 和格式检查通过。未请求外部模型。
