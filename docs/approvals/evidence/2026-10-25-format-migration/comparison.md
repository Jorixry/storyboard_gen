# 格式迁移证据（程序生成，勿手改）

由 `tests/e2e/format-migration-evidence.spec.ts` 在 `WRITE_EVIDENCE=1` 下生成。
迁移前数据：`tests/fixtures/legacy-templates/`（最后一个 format-1 提交的逐字节副本）；迁移后数据：`content/templates/dialogue/`。

## 数值对照

| 模板 | 字段 | 迁移前 | 迁移后 | 结果 |
| --- | --- | --- | --- | --- |
| dialogue_medium_two_shot | scene.aspectRatio | `"16:9"` | `"16:9"` | 相同 |
| dialogue_medium_two_shot | camera.position | `[0,1.62,1.5]` | `[0,1.62,1.5]` | 相同 |
| dialogue_medium_two_shot | camera.target | `[0,1.68,0]` | `[0,1.68,0]` | 相同 |
| dialogue_medium_two_shot | camera.focalLengthMm | `35` | `35` | 相同 |
| dialogue_medium_two_shot | camera.shotSize | `"medium_two_shot"` | `"medium_two_shot"` | 相同 |
| dialogue_medium_two_shot | movement | `{"type":"static","start":{"position":[0,1.62,1.5],"target":[0,1.68,0],"focalLengthMm":35},"end":{"position":[0,1.62,1.5],"target":[0,1.68,0],"focalLengthMm":35},"durationSeconds":4,"easing":"linear"}` | `{"type":"static","start":{"position":[0,1.62,1.5],"target":[0,1.68,0],"focalLengthMm":35},"end":{"position":[0,1.62,1.5],"target":[0,1.68,0],"focalLengthMm":35},"durationSeconds":4,"easing":"linear"}` | 相同 |
| dialogue_medium_two_shot | character_a -> slot_1 position/rotationYDeg | `[[-0.5,0,0],90]` | `[[-0.5,0,0],90]` | 相同 |
| dialogue_medium_two_shot | character_b -> slot_2 position/rotationYDeg | `[[0.5,0,0],-90]` | `[[0.5,0,0],-90]` | 相同 |
| dialogue_medium_two_shot | promptSemantics (legacy view) | `{"subjects":["character_a_and_character_b_equal_prominence"],"composition":["medium_two_shot","chest_up_framing","side_eye_level_view","heads_at_same_height","balanced_left_right"],"optics":["focal_35mm","eye_level"],"motion":["static_camera"],"continuity":["maintain_axis","preserve_eyeline","balanced_two_shot"]}` | `{"subjects":["character_a_and_character_b_equal_prominence"],"composition":["medium_two_shot","chest_up_framing","side_eye_level_view","heads_at_same_height","balanced_left_right"],"optics":["focal_35mm","eye_level"],"motion":["static_camera"],"continuity":["maintain_axis","preserve_eyeline","balanced_two_shot"]}` | 相同 |
| dialogue_medium_two_shot | acceptance | `["两人胸部以上同时完整入画","左右均衡，任一方不超过画面约40%","平视且两人头部同高","两人面部均清晰可读","两人之间的物理间距清晰可辨","相机未越过两人对话轴线"]` | `["两人胸部以上同时完整入画","左右均衡，任一方不超过画面约40%","平视且两人头部同高","两人面部均清晰可读","两人之间的物理间距清晰可辨","相机未越过两人对话轴线"]` | 相同 |
| dialogue_medium_two_shot | reviewStatus | `"engineering_ready"` | `"engineering_ready"` | 相同 |
| dialogue_ots_a_to_b | scene.aspectRatio | `"16:9"` | `"16:9"` | 相同 |
| dialogue_ots_a_to_b | camera.position | `[-2.15,1.45,0.8]` | `[-2.15,1.45,0.8]` | 相同 |
| dialogue_ots_a_to_b | camera.target | `[0.85,1.55,-0.2]` | `[0.85,1.55,-0.2]` | 相同 |
| dialogue_ots_a_to_b | camera.focalLengthMm | `75` | `75` | 相同 |
| dialogue_ots_a_to_b | camera.shotSize | `"medium_close_up"` | `"medium_close_up"` | 相同 |
| dialogue_ots_a_to_b | movement | `{"type":"dolly_in","start":{"position":[-2.15,1.45,0.8],"target":[0.85,1.55,-0.2],"focalLengthMm":75},"end":{"position":[-1.95,1.43,0.2],"target":[0.85,1.55,-0.2],"focalLengthMm":75},"durationSeconds":4,"easing":"ease_in_out"}` | `{"type":"dolly_in","start":{"position":[-2.15,1.45,0.8],"target":[0.85,1.55,-0.2],"focalLengthMm":75},"end":{"position":[-1.95,1.43,0.2],"target":[0.85,1.55,-0.2],"focalLengthMm":75},"durationSeconds":4,"easing":"ease_in_out"}` | 相同 |
| dialogue_ots_a_to_b | character_a -> slot_1 position/rotationYDeg | `[[-0.8,0,0],90]` | `[[-0.8,0,0],90]` | 相同 |
| dialogue_ots_a_to_b | character_b -> slot_2 position/rotationYDeg | `[[0.8,0,0],-90]` | `[[0.8,0,0],-90]` | 相同 |
| dialogue_ots_a_to_b | promptSemantics (legacy view) | `{"subjects":["character_b_primary","character_a_shoulder_soft_foreground"],"composition":["over_the_shoulder","character_a_shoulder_left_foreground","character_b_chest_up_framing","eyes_upper_third"],"optics":["medium_close_up","focal_75mm","soft_foreground"],"motion":["subtle_dolly_in"],"continuity":["maintain_axis","preserve_eyeline","foreground_shoulder_frame","matched_reverse_pair"]}` | `{"subjects":["character_b_primary","character_a_shoulder_soft_foreground"],"composition":["over_the_shoulder","character_a_shoulder_left_foreground","character_b_chest_up_framing","eyes_upper_third"],"optics":["medium_close_up","focal_75mm","soft_foreground"],"motion":["subtle_dolly_in"],"continuity":["maintain_axis","preserve_eyeline","foreground_shoulder_frame","matched_reverse_pair"]}` | 相同 |
| dialogue_ots_a_to_b | acceptance | `["前景A后脑与肩占画面约1/4-1/3、虚化、不露侧脸不露躯干","B胸部以上入画，双眼位于画面上三分之一附近","B面部清晰可读、为主要对焦对象","运镜全程未跨越两人对话轴线","前景A肩部位置全程保持一致","与同场反打镜头 dialogue_ots_b_to_a 的视线方向在屏幕上相交"]` | `["前景A后脑与肩占画面约1/4-1/3、虚化、不露侧脸不露躯干","B胸部以上入画，双眼位于画面上三分之一附近","B面部清晰可读、为主要对焦对象","运镜全程未跨越两人对话轴线","前景A肩部位置全程保持一致","与同场反打镜头 dialogue_ots_b_to_a 的视线方向在屏幕上相交"]` | 相同 |
| dialogue_ots_a_to_b | reviewStatus | `"approved"` | `"approved"` | 相同 |
| dialogue_ots_b_to_a | scene.aspectRatio | `"16:9"` | `"16:9"` | 相同 |
| dialogue_ots_b_to_a | camera.position | `[2.15,1.45,0.8]` | `[2.15,1.45,0.8]` | 相同 |
| dialogue_ots_b_to_a | camera.target | `[-0.85,1.55,-0.2]` | `[-0.85,1.55,-0.2]` | 相同 |
| dialogue_ots_b_to_a | camera.focalLengthMm | `75` | `75` | 相同 |
| dialogue_ots_b_to_a | camera.shotSize | `"medium_close_up"` | `"medium_close_up"` | 相同 |
| dialogue_ots_b_to_a | movement | `{"type":"dolly_in","start":{"position":[2.15,1.45,0.8],"target":[-0.85,1.55,-0.2],"focalLengthMm":75},"end":{"position":[1.95,1.43,0.2],"target":[-0.85,1.55,-0.2],"focalLengthMm":75},"durationSeconds":4,"easing":"ease_in_out"}` | `{"type":"dolly_in","start":{"position":[2.15,1.45,0.8],"target":[-0.85,1.55,-0.2],"focalLengthMm":75},"end":{"position":[1.95,1.43,0.2],"target":[-0.85,1.55,-0.2],"focalLengthMm":75},"durationSeconds":4,"easing":"ease_in_out"}` | 相同 |
| dialogue_ots_b_to_a | character_a -> slot_1 position/rotationYDeg | `[[-0.8,0,0],90]` | `[[-0.8,0,0],90]` | 相同 |
| dialogue_ots_b_to_a | character_b -> slot_2 position/rotationYDeg | `[[0.8,0,0],-90]` | `[[0.8,0,0],-90]` | 相同 |
| dialogue_ots_b_to_a | promptSemantics (legacy view) | `{"subjects":["character_a_primary","character_b_shoulder_soft_foreground"],"composition":["over_the_shoulder","character_b_shoulder_right_foreground","character_a_chest_up_framing","eyes_upper_third"],"optics":["medium_close_up","focal_75mm","soft_foreground"],"motion":["subtle_dolly_in"],"continuity":["maintain_axis","preserve_eyeline","foreground_shoulder_frame","matched_reverse_pair"]}` | `{"subjects":["character_a_primary","character_b_shoulder_soft_foreground"],"composition":["over_the_shoulder","character_b_shoulder_right_foreground","character_a_chest_up_framing","eyes_upper_third"],"optics":["medium_close_up","focal_75mm","soft_foreground"],"motion":["subtle_dolly_in"],"continuity":["maintain_axis","preserve_eyeline","foreground_shoulder_frame","matched_reverse_pair"]}` | 相同 |
| dialogue_ots_b_to_a | acceptance | `["前景B后脑与肩占画面约1/4-1/3、虚化、不露侧脸不露躯干","A胸部以上入画，双眼位于画面上三分之一附近","A面部清晰可读、为主要对焦对象","运镜全程未跨越两人对话轴线","前景B肩部位置全程保持一致","与同场反打镜头 dialogue_ots_a_to_b 的视线方向在屏幕上相交"]` | `["前景B后脑与肩占画面约1/4-1/3、虚化、不露侧脸不露躯干","A胸部以上入画，双眼位于画面上三分之一附近","A面部清晰可读、为主要对焦对象","运镜全程未跨越两人对话轴线","前景B肩部位置全程保持一致","与同场反打镜头 dialogue_ots_a_to_b 的视线方向在屏幕上相交"]` | 相同 |
| dialogue_ots_b_to_a | reviewStatus | `"approved"` | `"approved"` | 相同 |

## 白模图逐像素比对（解码后 RGBA，零容差）

| 迁移前 | 迁移后 | 尺寸 | 不同像素数 |
| --- | --- | --- | --- |
| dialogue_medium_two_shot-before-v2.png | dialogue_medium_two_shot-after-v3-applied.png | 1280×720 | 0 |
| dialogue_medium_two_shot-before-v2.png | dialogue_medium_two_shot-after-v3-migrated.png | 1280×720 | 0 |
| dialogue_ots_a_to_b-before-v3.png | dialogue_ots_a_to_b-after-v4-applied.png | 1280×720 | 0 |
| dialogue_ots_a_to_b-before-v3.png | dialogue_ots_a_to_b-after-v4-migrated.png | 1280×720 | 0 |
| dialogue_ots_b_to_a-before-v3.png | dialogue_ots_b_to_a-after-v4-applied.png | 1280×720 | 0 |
| dialogue_ots_b_to_a-before-v3.png | dialogue_ots_b_to_a-after-v4-migrated.png | 1280×720 | 0 |
