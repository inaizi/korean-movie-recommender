<!-- movie-rec-app/README.md -->

# 韩语离线电影推荐 App

一个以韩语界面展示电影推荐、搜索、评分与收藏的 Android App。800 部电影的简介、海报和推荐模型全部随安装包提供；评分、收藏、屏蔽和偏好多样性参数保存在本机 SQLite。推荐计算在设备内执行，无需账号或后端服务。

项目使用 Expo SDK 57、React Native、TypeScript、Expo Router 和 Zustand。浅色界面采用暖白、墨绿与琥珀色，文案集中在 `src/i18n/ko.ts`。

[完整运行录屏](../movie-rec-demo.mp4)（7 分 18 秒，1080×2400）展示最终 APK 的八组离线原生验收，全部检查通过。[视频时间索引与测试结果](../validation/recording.md)。

## 开发环境

在 `movie-rec-app/` 下运行。`.nvmrc` 固定 Node 22.23.2；每次打开新终端应先切换到该版本。

```bash
nvm install
nvm use
npm ci
npm start
```

需要更新依赖时使用 `npm install` 并同步提交 `package-lock.json`。不要用旧 Node 或跳过 peer dependency 检查来掩盖版本不匹配。日常开发连接 Android 模拟器或设备后，可构建并启动 Android 开发版：

```bash
npm run android
```

开发服务器供调试使用。最终离线演示请安装 release APK；Metro 导出的 JavaScript 与 assets 目录本身不可安装。

## 页面与演示流程

| 页面 | 功能 |
| --- | --- |
| 온보딩 | 15 张电影卡；右滑喜欢、左滑不喜欢、上滑选择已看评分，也可跳过 |
| 홈 | 主推卡、个性化推荐、类型推荐、相似口味与热度栏目，附韩语推荐理由 |
| 상세 | 简介、演职员、评分、收藏、屏蔽、分项贡献和相似影片 |
| 검색 | 韩语/原标题检索、韩语初声 `초성` 检索、类型多选、推荐/评分/年份排序 |
| 찜 | 收藏与已评分分段列表，左滑移除、选择后批量移除及空状态引导 |
| 내 취향 | 类型偏好、四项动态权重、MMR λ、推荐耗时、三个演示画像和重置 |

首次启动完成 온보딩。右滑写入 4.5 分，左滑写入 2.0 分；“已看”可选 1–5 星，跳过不写入评分。完成后进入首页，打开一部推荐电影，修改评分并返回，观察推荐内容和理由变化；再在 `내 취향` 查看类型偏好与权重。

`내 취향` 提供惊悚片、爱情片和新用户三个画像。前两组各有 20 条预设评分，新用户组为空历史。应用前会明确提示替换范围并请求确认；取消保留当前评分，确认才替换，收藏与屏蔽仍保留。通过这三组可以比较相同目录在不同口味与冷启动状态下的推荐结果。

拖动 λ 滑块可改变多样性取舍。值越接近 1 越看重原始混合分；降低 λ 会惩罚列表中高度相似的影片。重启 App 后，评分、收藏及 λ 应恢复。执行“初始化”会清空本机用户数据并重新进入 온보딩。

离线验收时，先装好 APK，启用飞行模式后冷启动，完整走一遍上述流程，并检查海报加载、搜索、收藏、评分和重启后的数据恢复。具体设备、构建产物与已执行验证记录见 [PLAN.md](../PLAN.md)。

## 端上推荐引擎

`src/data/catalog.ts` 校验静态 JSON，并把数值模型解析到共享只读 `Float32Array`/`Int32Array`。`createEngine(catalog)` 在初始化时分配计算工作区，随后每次评分只更新本地画像并重新打分；返回结果不持有可复用工作区的引用。

四项分数分别为 ItemCF 邻居加权累加、32 维 SVD fold-in、64 维内容画像余弦与贝叶斯热度。四项独立 min-max 归一化后，按评分数 `n` 混合：

```text
t = min(n / 20, 1)
raw = (0.40t, 0.25t, 0.20t + 0.05, 0.60(1-t) + 0.05)
weights = raw / sum(raw)
```

无历史时主要使用热度，评分增加后 CF、SVD 和内容权重上升。评分达 20 条时四项占比约为 42.11%、26.32%、26.32%、5.26%。已评分与屏蔽影片会从个性化推荐中排除；收藏本身不会改变推荐画像。

混合得分最高的 200 个候选进入 MMR：

```text
MMR(i) = λ×score(i) - (1-λ)×max_selected sim(i, j)
```

默认 `λ=0.75`、返回 20 部。分项归因用于生成韩语推荐理由，详情页可查看加权贡献。算法实现和离线指标详见 [管线 README](../movie-rec-pipeline/README.md)：最终 CSV 中 Hybrid 的完整历史 NDCG@10 为 0.17585，ItemCF 为 0.18002；无历史时 Hybrid 为 0.04343，ItemCF 为 0.02278。无历史 ItemCF 的全零分按目录顺序打破并列。冷启动实验固定训练模型，仅缩短可见历史；设备计算速度以当前设备实测为准。

## 目录与持久化

| 路径 | 用途 |
| --- | --- |
| `app/` | Expo Router 路由：온보딩、四个 tab、电影详情 |
| `src/components/` | 页面组件、搜索、画像联动和交互 |
| `src/recommender/` | 四路打分、权重、fold-in、MMR、解释与入口 |
| `src/data/` | 目录加载、数据类型、静态海报映射 |
| `src/store/` | SQLite 与用户状态；写入成功后同步 Zustand |
| `src/i18n/ko.ts` | 韩语界面文案与插值模板 |
| `src/theme/` | 色板、字体、间距、圆角、阴影和动效参数 |
| `assets/data/` | 五份离线电影与模型 JSON，约 1.71 MiB |
| `assets/posters/` | 800 张本地海报，约 49.84 MiB |
| `assets/images/` | 온보딩、空收藏、空评分、空搜索与错误插图 |
| `__tests__/` | 自动化验证 |

SQLite 使用 `ratings`、`watchlist`、`blocked`、`app_state` 表。输入在存储层校验，SQL 使用参数绑定；用户操作串行执行，数据库失败时保留原有状态并显示韩语反馈。演示画像会先说明全部评分的替换或清空范围，确认后通过数据库事务执行，收藏与屏蔽保持。已评分片单使用“평가 삭제”，单项与批量删除均需确认；取消收藏单独处理。

## 验证

```bash
npm run typecheck
npm test
npm run test:coverage
npx expo export --platform android --output-dir dist
```

当前自动化测试 54 项通过；`src/recommender/` 与 `src/store/` 的行覆盖率为 91.73%，覆盖率命令对这两个目录设置 80% 门槛。该数字不代表全部页面的覆盖率。Python 管线另有 27 个测试，其中跨语言回归覆盖 30 组主评估和 18 组冷启动实际入口输入，重跑命令见 [管线 README](../movie-rec-pipeline/README.md)。

类型检查验证 TypeScript 契约，自动化测试验证推荐与状态逻辑，Expo export 验证 Metro 能解析路由、依赖和离线资源。最终 release APK 已完成构建、签名与安装，在 Pixel 6 / Android 15 模拟器飞行模式下通过八组原生验收；实体手机未实测。详情见 [验收记录](../validation/review.md) 与 [PLAN.md](../PLAN.md)。

## Android APK 构建

### 本地 APK

当前交付 [movie-rec-ko.apk](../movie-rec-ko.apk) 为 78.99 MB（75.33 MiB），arm64-v8a，独立 release 签名。安装文件摘要见 [build.json](../validation/build.json)。

先安装 JDK 17 和 Android SDK。脚本默认从 macOS Homebrew 的 `openjdk@17` 定位 JDK，Android SDK 默认路径为 `~/Library/Android/sdk`；其他环境可设置 `APK_JAVA_HOME` 和 `ANDROID_HOME`。SDK 版本按 Expo 生成的 Android 工程配置安装。首次原生构建需要联网下载 Gradle 与 Maven 依赖。

```bash
nvm use
npm run build:apk
```

该入口先跑类型检查和测试，再执行 Expo prebuild、启用 R8 的 release 构建、资源裁剪与 bundle compression，最后签名、验证签名并输出 SHA-256。体积检查采用严格的 80,000,000 bytes 上限。默认架构为 `arm64-v8a`、最低 Android API 24（Android 7），最终 APK 输出至项目根目录 `../movie-rec-ko.apk`。脚本在 `~/.android/keystores/movie-rec-ko/` 保存签名私钥与凭据，不写入源码目录；后续升级安装应保留同一签名。

需要覆盖架构或 JDK 时，例如为 x86_64 模拟器构建：

```bash
APK_ARCHITECTURES='x86_64' \
APK_JAVA_HOME='/path/to/jdk-17' npm run build:apk
```

连接已开启 USB 调试的 Android 设备后，在 `movie-rec-app/` 执行：

```bash
adb install -r ../movie-rec-ko.apk
```

排查原生工程时也可手动执行下列 Gradle 步骤；最终签名、复制和校验由 `build:apk` 统一完成。

```bash
npx expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

手动 Gradle 产物位于 `android/app/build/outputs/apk/release/app-release.apk`。重新运行 `prebuild --clean` 会重建原生目录，有手动原生修改时先保存相应配置。

### EAS 云构建

已有 Expo 账号时可使用云构建。项目的 `eas.json` 中 `preview` 为内部测试 APK，`production` 为 App Bundle，两个 profile 固定 Node 22.23.2。

```bash
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

按 EAS 提示关联项目与签名凭据，构建完成后从提供的下载地址保存 APK。`production` 的 AAB 面向商店发布，不能直接当作 APK 安装。

修改版本时同步更新 `app.json` 的 `expo.version` 与 `android.versionCode`；同一 package 的升级安装应递增 `versionCode`。本地构建无需 Expo 账号。

## 数据与素材

电影数据来源为 MovieLens、Wikidata 和韩语维基百科。条目首图可能包含海报、宣传图、剧照或场景照片，图片尺寸与可解码校验不等同于逐片内容鉴定。App 内 `내 취향` 展示来源署名；数据集使用说明随根目录 `data/ml-32m/README.txt` 保存。剧情文字、结构化数据和电影海报适用的来源条件不同，不能把文字的署名许可直接套用到全部海报。

界面状态插图由 Gemini 生成后逐张检查，统一采用暖白、墨绿与琥珀色，无图内文字；所有状态仍提供可访问的韩语标题与操作按钮，装饰图不进入辅助技术朗读顺序。重新训练或更新电影目录时，请先按管线 README 导出完整资源，再重建 App。
