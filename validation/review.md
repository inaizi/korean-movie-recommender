# 收尾验收记录

2026-09-11，Codex 主审与两轮独立副审完成。已证实的阻塞问题全部修复并回归，最终签名 APK 在 Android 15 模拟器飞行模式下完成八组原生验收。

交付文件为 [movie-rec-ko.apk](../movie-rec-ko.apk)：78,986,577 bytes（78.99 MB / 75.33 MiB），arm64-v8a，版本 1.0.0，最低 API 24，target API 36。v2/v3 release 签名有效，体积低于严格 80,000,000 bytes。已从模拟器读取实际安装的 base.apk，比对 SHA-256 与交付文件一致；摘要及源码文件摘要见 [build.json](build.json)。

2026-09-12 同一 APK 已补充完整 [运行录屏](../movie-rec-demo.mp4)，并同步重跑八组原生验收，全部通过。[录屏与时间索引](recording.md) 记录本轮结果；下列原生日志和截图已更新为本轮。

## 修复与复核

| 问题 | 最终处理与证据 |
| --- | --- |
| 首次安装绕过引导、深链绕过初始化 | SQLite hydrate 完成前不挂业务路由；首次用户完成引导后才开放首页和详情。组件回归、空数据启动及重置后重启通过。 |
| Node 测试通过但 Hermes 首页报错 | 移除首页对 Array.toSorted 的依赖，在 map/filter 的新数组上排序。缺少该 API 的回归先失败后通过；最终原生首页与反馈更新通过。 |
| λ 保存了但首页/搜索未生效 | 首页各个性化栏目和完整搜索排名使用持久化 λ；恢复前不显示默认结果。SQLite 与组件联动回归、拖动后原生重启恢复通过。 |
| 搜索只有 Top20 有推荐排名 | 搜索实例为所有符合条件的影片计算排名；覆盖完整目录、不同 λ、韩语/分解 Hangul/초성/English、类型多选和三种排序。 |
| 详情贡献图未乘权重、低分被说成高分依据 | 展示 weight × score 的占比；高分解释须有高分、正相似度和正贡献，否则使用通用 CF 解释。真实低分历史与正向历史回归均通过。 |
| SQLite 恢复后顺序变化 | 按保存时间与 ID 稳定恢复，改单片评分后移到最新位置；写入事务失败不发布错误内存状态。实际 SQLite 集成与原生重启通过。 |
| 演示直接替换历史、删除评分却标为取消收藏 | 演示先明确提示替换/清空全部评分且不可恢复，确认后执行；收藏和屏蔽保留。评分删除使用独立文案，单项/批量均有确认；取消不改数据。回归和原生确认/取消通过。 |
| Python 小候选池混入历史、空推荐用户被跳过 | 排除在截取候选前生效，空推荐按零分计入准确性分母，稳定处理并列。评估、稠密历史及跨语言回归通过。 |
| 训练/评估缓存静默忽略新配置 | 参数、genre 顺序、目录、原始评分与模型产物均有内容指纹；训练来源变化拒绝旧缓存，抽样参数变化重新选评估用户。11 项缓存回归通过。 |
| 非默认参数未导出、真实评估入口擅自扩池 | 导出并校验 mmrPoolSize/cfNeutralRating，统一遵守池容量。30 组主评估、18 组 cold-start 实际生产入口与 App 对照通过。默认模型、CSV、App JSON 哈希未变。 |
| 字体缺失、素材后缀错误、原生配置及构建未完成 | 嵌入 Pretendard 三字重，按实际文件格式使用 JPEG；完善图标/Splash/package、依赖和本地签名脚本。AAPT、R8、签名、安装通过。 |
| 冷启动图重叠线不可辨 | ItemCF 空心菱形虚线、Hybrid 小圆实线，保持原数据；两名审阅者目检通过。 |

初始只读报告保留于 [codex_review.md](codex_review.md)，它记录的是修复前问题；当前闭环结论见 [review_followup.md](review_followup.md)。主审没有把“副审提出”直接当成已修复，每项都结合源码、回归或实际输入复验。

## 自动化与原生证据

| 验证 | 结果与范围 |
| --- | --- |
| TypeScript strict | 通过，零错误 |
| App 测试 | 54/54，含推荐、真实 SQLite、页面/Store 联动、操作确认和检索 |
| 核心覆盖率 | recommender + store：行/语句 91.73%，分支 97.50%，函数 98.59%；四项 80% 门槛均通过，不代表全部 UI |
| Python 测试 | 27/27；48 组跨语言对照包含在测试方法内，不与方法数相加 |
| 资源验收 | 9615/9615；800 部目录和图片、五份模型 JSON |
| 数据管线 | data/train/eval/export 完整重跑；后续缓存修复重训与非默认池修复均确认默认产物不变 |
| Expo doctor | 21/21，依赖对齐；npm ci 依赖解析检查通过 |
| 原生构建 | Node 22.23.2、JDK 17、SDK 36、NDK 27.1；本地脚本从检查到 release 签名成功 |
| 原生离线 E2E | 8 组，17 个功能检查 + 总体验收；最终 APK、Pixel 6 / Android 15 / arm64、飞行模式 |
| 原生重算 | 本轮录屏时三次手动重算 8.22、8.37、7.35 ms；特定模拟器与当前画像测量，不外推所有设备 |
| 应用退出/错误 | ReactNativeJS error 记录为 0；退出记录仅为测试强制停止和更新安装，没有应用崩溃记录 |

原生操作记录：[android_e2e.json](android_e2e.json) 和 [完整运行日志](android_e2e.log)。最终 APK 从空数据开始，一次完整执行 `python3 scripts/android_e2e.py all`，退出码为 0。驱动的只读 ADB 查询最多重试三次，评分、删除等写操作不自动重试。测试覆盖右/左/上滑及评分、跳过与完成，搜索/排序/空态，详情改分/收藏，λ/重算/重启，首页屏蔽排除、无效深链，评分删除取消/确认与独立取消收藏，三种演示画像取消/确认，重置取消/确认及再次冷启动。

主要截图：[引导](screenshots/onboarding.png)、[首页](screenshots/home.png)、[详情](screenshots/detail.png)、[搜索](screenshots/search_toy.png)、[片单](screenshots/watchlist.png)、[画像设置](screenshots/profile_controls.png)、[归因](screenshots/detail_explanation.png)、[删除确认](screenshots/rating_delete_confirmation.png)、[重置确认](screenshots/reset_confirmation.png)。截图与 XML 均来自实际运行，没有后期拼图或替换界面。

复跑原生检查：安装最终 APK，启动 Pixel 6 / Android 15、1080×2400 的测试模拟器，在根目录执行 `python3 scripts/android_e2e.py all`。该命令会清空指定测试设备中本 App 的本地数据，再开启飞行模式；默认设备为 emulator-5554，可通过 ANDROID_SERIAL 指定。其他分辨率应调整驱动中的固定栏边界。

## 验证边界

没有连接实体 Android 手机，因此未声称实体手机验收通过，也未实测 Expo Go 实体扫码或 EAS 云构建。APK 使用本地 Gradle 构建，无需 Expo 账号；iOS 不在本次 APK 验收范围。

资源自动校验和抽样目检不等同于逐片海报内容鉴定。维基条目首图可能包含宣传图、剧照或场景照片；原始来源与使用说明保留在 README。原生交互检查覆盖核心流程，未把截图当成帧率或真实触觉测量。

本记录用于工程验收；研究指标以最终 CSV、评估口径和管线 README 为准。
