# 韩语电影推荐 App（Expo Go 纯前端 + 端上实时推荐算法）

> 2026-09-11 收尾完成：六阶段实现、最终签名 APK、两份 README、提案书和评估图表已交付。八组模拟器离线原生验收与双 review 闭环完成；实体手机尚未实测。

2026-09-12 补充完成 [运行录屏](movie-rec-demo.mp4)：7 分 18 秒、1080×2400、连续正常速度录制；同步重新执行八组离线原生验收，全部通过。[时间索引与本轮测试结果](validation/recording.md) 已归档。

## 当前交付状态（2026-09-11）

交付 [movie-rec-ko.apk](movie-rec-ko.apk)，78,986,577 bytes（78.99 MB / 75.33 MiB），通过严格 80,000,000 bytes 门槛；arm64-v8a，Android API 24 起，package `com.moviereco.ko`，版本 1.0.0。v2/v3 release 签名验证通过，模拟器安装文件与交付 APK 的 SHA-256 完全一致。校验详情及源码摘要见 [build.json](validation/build.json)。

App 自动化测试 **54/54**，TypeScript strict 检查通过；`src/recommender/` 与 `src/store/` 行覆盖率 **91.73%**、分支 **97.50%**、函数 **98.59%**，这些数字不代表整个 UI 的覆盖率。Expo doctor **21/21**。首次启动守卫、Hermes 首页排序兼容、持久化 λ、完整搜索排名、加权归因、低分解释、SQLite 顺序恢复与操作确认已修复并回归。

Python **27/27**，包括 **30 组主评估、18 组冷启动实际入口**的跨语言对照；资源验收 **9615/9615**。`data,train,eval,export` 四阶段已完整重跑，三份 CSV 与四组 PNG/PDF 已同步；后续缓存来源校验与非默认候选池修复不改变默认模型及结果，哈希和等价性证据已保存。最终指标以 [管线 README](movie-rec-pipeline/README.md) 和其链接的 CSV 为准。

Pixel 6 / Android 15 / arm64 模拟器在飞行模式下执行八组原生验收：首次引导、搜索与详情、空搜索、画像/λ与重启恢复、首页反馈与无效深链、评分/收藏删除、三个演示画像、重置。**17 个功能检查和总体验收通过**。本轮录屏时三次手动重算为 **8.22 / 8.37 / 7.35 ms**。最终 APK 从空数据开始，通过一次完整 `python3 scripts/android_e2e.py all` 执行；实际操作、截图及 APK 摘要见 [android_e2e.json](validation/android_e2e.json) 和 [主审记录](validation/review.md)。

两轮独立审阅的已证实问题均已关闭，见 [初始副审](validation/codex_review.md) 与 [修复后复核](validation/review_followup.md)。两波图标/插图、Pretendard 三字重和两份 README 均已接入。原始来源图片可包含海报、宣传图或场景照片，资源校验检查解码/尺寸/ID，不等同于逐片海报内容鉴定。

### 构建与验证范围

使用 Node 22.23.2、JDK 17、Android SDK 36、NDK 27.1。入口为 `movie-rec-app/scripts/build-apk.sh`（`npm run build:apk`），执行检查、prebuild、R8/资源裁剪/bundle compression、独立签名及体积校验，无需 Expo 账号。签名凭据在源码目录外，后续更新需保留同一签名。EAS 为可选路径，本轮未执行云构建。手动清理替代未提供的 `tidy` skill。

实体 Android 手机和 Expo Go 实体扫码未实测；本轮完成的是 Android 15 模拟器上的 release APK 验收，设备范围不外推。项目代码与 APK 交付已完成。

## 需求溯源

### 用户原 prompt（逐字摘录）

> 1. "需要一个带有算法的韩语app 用expogo如何"
> 2. "什么题目你推荐 电影推荐或者垃圾分类如何 ？"
> 3. "我们可以网上找数据 或者我自己的git上找算法 或者直接cc或者codex生成"
> 4. "我希望plan完成后 ops作为chef 控制codex来完成这个项目"
> 5. "注意代码风格是标准的学术化风格"
> 6. "前端素材我们可以用geminiskill"
> 7. "前端肯定要好看 然后得有电影封面什么的 动画都要考虑到哈"
> 8. "我觉得纯前端也够吧？？？"
> 9. （选题问答）选择 = "电影推荐"
> 10. （架构问答）"别问我了 你定"
> 11. （配色问答）选择 = "浅色"
> 12. （交付范围问答）选择 = "只要代码"
> 13. （算法来源问答）选择 = "从零实现"
> 14. （TMDB Key 问答）回答 = "无"
> 15. "最后得打包成apk 然后这个plan结束后帮我填一下 弄一个docx"（随附 `제안서` 韩语提案书表单照片）

### 需求清单

| # | 来源 | 原话 | 是否用户明确说？ | 实现位置 |
|---|------|------|----------------|---------|
| R01 | prompt 第 1 句 | "带有算法" | ✅ 用户明说 | 阶段 2（离线训练）+ 阶段 4（端上推荐引擎） |
| R02 | prompt 第 1 句 | "韩语app" | ✅ 用户明说 | 全部 UI 文案韩语 + Wikidata/韩语维基百科韩语元数据（阶段 1、4） |
| R03 | prompt 第 1 句 | "用expogo" | ✅ 用户明说 | 技术栈锁 Expo SDK 57 + Expo Go；禁用任何自定义原生模块 |
| R04 | 选题问答 | "电影推荐" | ✅ 用户明选 | 整个项目主题 |
| R05 | prompt 第 3 句 | "网上找数据" | ✅ 用户明说 | 阶段 1：MovieLens ml-32m + Wikidata SPARQL + 韩语维基百科 API |
| R06 | prompt 第 3 句 | "我自己的git上找算法" | ✅ 用户明说，问答后选定"从零实现" | 阶段 2 从零实现，不复用外部仓库 |
| R07 | prompt 第 3 句 | "直接cc或者codex生成" | ✅ 用户明说 | 见「执行编排」章节：Codex 负责代码生成 |
| R08 | prompt 第 4 句 | "plan完成后 ops作为chef 控制codex来完成这个项目" | ✅ 用户明说 | 见「执行编排」章节 + `ask-codex` skill |
| R09 | prompt 第 5 句 | "代码风格是标准的学术化风格" | ✅ 用户明说 | 见「代码风格规范」章节，五个阶段全程约束 |
| R10 | prompt 第 6 句 | "前端素材我们可以用geminiskill" | ✅ 用户明说 | 阶段 3、5：`academic-figure-gen` 两波素材 |
| R11 | prompt 第 7 句 | "前端肯定要好看" | ✅ 用户明说 | 「设计方向」章节 + `frontend-design` skill |
| R12 | prompt 第 7 句 | "得有电影封面" | ✅ 用户明说 | 阶段 1：海报离线预抓 800 张，本地打包 |
| R13 | prompt 第 7 句 | "动画都要考虑到" | ✅ 用户明说 | 阶段 4：每个页面的动画规格逐条列出 |
| R14 | prompt 第 8 句 + 第 10 句 | "纯前端也够吧" / "你定" | ✅ 用户明说 | 架构 = 零后端；Python 只在开发机离线跑，不随交付物运行 |
| R15 | R01 显然蕴含 | 有算法就要有效果验证 | ✅ 蕴含 | 阶段 2：离线评估（Precision@K / Recall@K / NDCG@K / Coverage / Novelty） |
| R16 | prompt 第 15 句 | "最后得打包成apk" | ✅ 用户明说 | 阶段 6：本地 Gradle 产出 Android APK；EAS 为可选路径 |
| R17 | prompt 第 15 句 + 随附照片 | "帮我填一下 弄一个docx"（제안서 表单） | ✅ 用户明说 | PLAN 完成后即产出：五栏韩语提案书 → `제안서.docx` |
| R18 | 配色问答 | "浅色" | ✅ 用户明选 | 「设计方向」章节：暖白 + 墨绿 + 琥珀 |
| R19 | 交付范围问答 | "只要代码" | ✅ 用户明选 | 不写论文/开题/答辩 PPT；交付物 = APK + 源码 + README + 제안서.docx |
| R20 | TMDB Key 问答 | "无" | ✅ 用户明说 | 「数据源」章节：改走 Wikidata + 韩语维基百科免登录链路 |

---

## 项目概述

一个 Expo Go 直接扫码运行的韩语电影推荐 App。用户通过滑卡冷启动建立口味画像，之后在首页得到实时个性化推荐；每次评分会更新推荐结果和推荐理由；收藏单独保存片单，不改变评分画像。

推荐系统采用离线训练 + 在线推理结构。Python 在开发机上跑一次数据管线和模型训练，产出电影元数据、item-item 相似度邻居表、SVD 隐向量、内容特征向量和统计参数五份 JSON 资源，连同 800 张海报一起打包进 App。TypeScript 在设备上做实时推理：用户画像折叠（fold-in）、混合打分、MMR 多样性重排、推荐理由归因。

开发期保留 Expo Go 工作流；本次交付通过 Expo prebuild 与本地 Gradle 构建独立 APK，EAS 云构建为可选路径。项目使用 Expo 模块及兼容的 React Native 依赖，不需要自建推荐服务。App 运行时不需要网络或 API Key；本次实际安装验证使用独立 APK，尚未验证实体手机 Expo Go 扫码。

交付物：Android APK、两个子项目源码、两份 README、韩语提案书 `제안서.docx`。

---

## 技术栈

### App 端

| 项 | 选型 | 来源 |
|---|------|------|
| 框架 | Expo SDK 57 + React Native | ✅ 用户指定 Expo Go；项目依赖锁定 SDK 57 |
| 语言 | TypeScript（`strict: true`） | 🔧 CC 推断 |
| 路由 | `expo-router`（file-based） | 🔧 CC 推断 |
| 状态 | `zustand` + `expo-sqlite`（用户评分/收藏持久化） | 🔧 CC 推断 |
| 图片 | `expo-image`（blurhash 占位 + 渐进加载 + 磁盘缓存） | 🔧 CC 推断 |
| 动画 | `react-native-reanimated` + `react-native-gesture-handler` | ✅ R13 "动画都要考虑到" |
| 视觉 | `expo-linear-gradient`、`expo-blur`、`expo-haptics` | ✅ R11 "前端肯定要好看" |
| 字体 | `expo-font` + Pretendard（韩语开源 UI 字体） | ✅ R02 韩语界面 |
| 图标 | `lucide-react-native`（禁止 Emoji） | 🔧 CC 推断 |
| 打包 | 本地 Expo prebuild + Gradle + release 签名；EAS preview APK 配置保留可选 | ✅ R16 "打包成apk" |

项目无自定义业务原生模块，使用 Expo/React Native 依赖。Expo doctor 和 Android 原生构建已通过；Expo Go 实体手机兼容性仍以实际扫码验证为准。

### 离线管线端（只在开发机运行，源码随项目交付，不进入 APK）

| 项 | 选型 | 来源 |
|---|------|------|
| Python | 3.12，conda 环境 `cc-tools` | 🔧 CC 推断（沿用全局约定） |
| 数值 | `numpy`、`scipy.sparse`、`pandas` | 🔧 CC 推断 |
| 矩阵分解 | `scipy.sparse.linalg.svds`，不引入 `surprise` | 🔧 CC 推断 |
| 网络 | `httpx`（异步并发拉 Wikidata / 韩语维基） | 🔧 CC 推断 |
| 绘图 | `matplotlib`（走 `scientific-figure-making` skill 风格） | ✅ R15 蕴含 |

---

## 数据源

### MovieLens ml-32m

- 地址：https://files.grouplens.org/datasets/movielens/ml-32m.zip
- 规模：32,000,204 条评分 / 87,585 部电影 / 200,948 个用户
- 关键文件：`ratings.csv`（用户-电影-评分-时间戳）、`movies.csv`（标题 + 类型）、`links.csv`（`movieId` → `imdbId` / `tmdbId`）
- 用途：训练 ItemCF 与 SVD。用户数据只用于训练，**不进 App**
- 落地：项目根目录 `data/ml-32m/`（约 250MB，超出代码文件夹范围）

> 备选：`ml-latest-small`（100,836 评分 / 610 用户）。仅在 ml-32m 下载失败时降级使用。

### 韩语元数据与海报：Wikidata + 韩语维基百科（免登录链路）

韩语片名、简介、海报走免登录的维基系数据源，以 MovieLens `links.csv` 的 `imdbId` 为主键：

**第一跳 —— Wikidata SPARQL**（`https://query.wikidata.org/sparql`，需自定义 User-Agent，每批 100 个 IMDb ID）

按 `P345`（IMDb ID）反查条目，取：

| 字段 | 属性 | 说明 |
|------|------|------|
| 韩语片名 | `rdfs:label` @ko | 缺失则回退 `skos:altLabel` @ko，再缺失则该片剔除 |
| 导演 | `P57` → ko label | 最多 2 人 |
| 主演 | `P161` → ko label | 最多 5 人 |
| 片长 | `P2047` | 分钟 |
| 上映年 | `P577` | 取最早值 |
| 韩语维基条目名 | `schema:about` sitelink @kowiki | 第二跳的入参 |

**第二跳 —— 韩语维基百科 API**（`https://ko.wikipedia.org/w/api.php`，当前配置每批 20 个条目名）

```
action=query&format=json&prop=extracts|pageimages
&exintro=1&explaintext=1&exsentences=4
&pithumbsize=500
&titles={批量条目名}
```

- `extract` → 韩语简介（取导语前 4 句）
- `thumbnail.source` → 海报图 URL（影片条目的信息框首图即海报），下载存本地

**类型与评分不走网络**

- 类型：MovieLens `movies.csv` 自带 18 个英文类型，用固定映射表转韩语（`Action`→`액션`、`Sci-Fi`→`SF`、`Film-Noir`→`느와르` 等 18 条），映射表写死在 `config.yaml`
- 评分：用 ml-32m 自己的贝叶斯平均分，详情页标注 `MovieLens 평점`

**署名**：「내 취향」页底部标注数据来源 —— `데이터 출처: MovieLens (GroupLens) · Wikidata · 한국어 위키백과 (CC BY-SA 4.0)`

**升级路径**：`config.yaml` 预留 `tmdb_token` 字段，目前没有 TMDB 客户端实现；现有完整路径为维基链路。未来添加客户端时需保持同一份 `movies.json` schema。

### 选片规则

从 ml-32m 按评分数降序取 **Top-5000 作为候选池**（评分数 ≥ 500、`imdbId` 非空），逐条走上述两跳，满足以下全部条件的入选，按评分数顺序取满 **800 部**：

- Wikidata 有韩语标签
- 有韩语维基条目且导语非空
- 条目首图存在且下载成功（非 0 字节、可解码）

当前候选池已扩到 5000 并筛出 800 部，未使用降至 500 部的后备路径。目录结果见阶段 1 与管线 README。

---

## 目录结构

```
陈-0910-韩语APP-1500/                    ← 项目根目录
├── PLAN.md                              ← 本文件
├── 제안서.docx                          ← 韩语提案书（已产出，交付件）
├── movie-rec-ko.apk                     ← Android 安装包（阶段 6 产出，交付件）
├── data/                                ← 大数据集（约 250MB，不进代码文件夹）
│   └── ml-32m/                          ← MovieLens 原始 csv（ratings/movies/links）
├── scripts/                             ← 过程脚本
│   └── build_proposal_docx.py           ← 生成 제안서.docx
├── movie-rec-pipeline/                  ← 子项目 1：Python 离线管线（不随交付物运行）
│   ├── README.md
│   ├── requirements.txt
│   ├── config.yaml                      ← 数据路径、Top-N、SVD 维度、类型韩语映射表、抓取并发数等
│   ├── src/
│   │   ├── data/
│   │   │   ├── download.py              ← 下载并解压 ml-32m
│   │   │   ├── select_movies.py         ← Top-5000 候选池 → 筛出 800 部
│   │   │   ├── wikidata_client.py       ← SPARQL 批量反查韩语片名/演职员/片长
│   │   │   ├── kowiki_client.py         ← 韩语维基 API 批量取简介 + 海报缩略图
│   │   │   └── genre_map.py             ← MovieLens 18 类型 → 韩语映射
│   │   ├── features/
│   │   │   └── content_vector.py        ← 类型 one-hot + 年代 bucket + 演职员 + TF-IDF → 64 维
│   │   ├── models/
│   │   │   ├── item_cf.py               ← IUF 加权余弦 item-item 相似度 → Top-50 邻居
│   │   │   ├── svd.py                   ← 稀疏截断 SVD，k=32，导出 item 隐向量
│   │   │   └── popularity.py            ← 贝叶斯平均分基线
│   │   ├── evaluation/
│   │   │   ├── metrics.py               ← Precision@K / Recall@K / NDCG@K / Coverage / Novelty
│   │   │   └── protocol.py              ← 按时间戳留出法切分
│   │   └── export/
│   │       └── to_app_assets.py         ← 导出 App 静态资源 + 生成 posterMap.ts
│   ├── run_pipeline.py                  ← 一键跑通全流程
│   ├── results/                         ← 评估结果 csv/json
│   ├── figures/                         ← matplotlib 生成的评估对比图
│   └── logs/
└── movie-rec-app/                       ← 子项目 2：Expo App（交付物）
    ├── README.md
    ├── package.json
    ├── app.json
    ├── eas.json                         ← 可选 EAS 配置（preview → APK；本次未用云构建）
    ├── tsconfig.json
    ├── app/                             ← expo-router 路由
    │   ├── _layout.tsx
    │   ├── onboarding.tsx               ← 온보딩：滑卡冷启动
    │   ├── (tabs)/
    │   │   ├── _layout.tsx              ← 毛玻璃 tab bar
    │   │   ├── index.tsx                ← 홈
    │   │   ├── search.tsx               ← 검색
    │   │   ├── watchlist.tsx            ← 찜한 목록
    │   │   └── profile.tsx              ← 내 취향
    │   └── movie/[id].tsx               ← 상세
    ├── src/
    │   ├── recommender/                 ← 端上推荐引擎（核心算法）
    │   │   ├── types.ts
    │   │   ├── profile.ts               ← 画像计算 + SVD fold-in
    │   │   ├── scorers.ts               ← CF / SVD / Content / Popularity 四个打分器
    │   │   ├── weights.ts               ← 动态权重混合
    │   │   ├── diversify.ts             ← MMR 重排
    │   │   ├── explain.ts               ← 归因 → 韩语推荐理由
    │   │   └── index.ts                 ← recommend() 唯一出口
    │   ├── data/
    │   │   ├── catalog.ts               ← 加载静态资源到 Float32Array
    │   │   └── posterMap.ts             ← 管线生成，800 条 require() 映射
    │   ├── store/                       ← zustand + expo-sqlite 持久化
    │   ├── components/
    │   ├── theme/                       ← 色板 / 字号 / 间距 / 动效时长常量
    │   └── i18n/ko.ts                   ← 全部韩语文案集中一处
    ├── assets/
    │   ├── data/                        ← 管线导出的五份 JSON
    │   ├── posters/                     ← 800 张海报（约 49.84 MiB，实际尺寸随来源）
    │   ├── images/                      ← Gemini 生成的素材
    │   └── fonts/                       ← Pretendard
    └── __tests__/                       ← 引擎、状态、启动、联动、海报与资源回归
```

**分层约束**：`data/` 放大数据集；`scripts/` 放一次性过程脚本；两个英文子项目各自封闭，产出（`results/` `figures/` `logs/`）留在子项目内部，不外溢到根目录。

---

## 代码风格规范（R09 "标准的学术化风格"）

### Python 侧

- 每个 `.py` 文件头一行文件名注释（如 `# src/models/item_cf.py`）
- 模块级 docstring 说明该模块实现的算法，公式用 LaTeX 写在 docstring 里
- 公开函数全部带类型标注 + numpy 风格 docstring（`Parameters` / `Returns` / `Notes`）
- 变量名对齐公式符号：`sim_matrix`、`user_factors`、`item_factors`、`iuf_weights`，不用 `tmp`、`data2`、`res`
- 算法超参集中在 `config.yaml`，代码里不出现魔法数字
- 数值计算走向量化（`scipy.sparse` / `numpy` 广播），不写 Python 层三重循环

### TypeScript 侧

- 每个文件头一行文件名注释（如 `// src/recommender/hybrid.ts`）
- 推荐引擎的每个打分器写成纯函数：输入画像 + 目录，输出 `Float32Array`，不读全局状态、不做副作用
- 算法模块的 JSDoc 写清打分公式和复杂度
- 不可变：状态更新一律返回新对象，禁止原地改 props / store 字段
- 文件 200–400 行，超 800 行拆分
- 无 `console.log`，无硬编码常量（色值、时长、权重全进 `theme/` 或 `config`）
- `strict: true`，禁止 `any`（第三方类型缺失时用 `as unknown as T` 并注明）

---

## 算法设计

> 本节保留原设计推导与界面解释方案。实现阶段已加入 SVD 物品偏置、全局均分中心化、Top-200 MMR 及稳定并列规则；最终公式、类型契约和评估协议以 [管线 README](movie-rec-pipeline/README.md) 与 [App README](movie-rec-app/README.md) 为准，调整记录见阶段 2。

### 离线部分（Python）

**ItemCF —— IUF 加权余弦相似度**

对入选的 800 部电影，把评分矩阵二值化为隐式反馈（评分 ≥ 4.0 记为正反馈），逐用户统计物品共现。活跃用户对相似度的贡献用逆用户频率惩罚：

```
w_u = 1 / log(1 + |N(u)|)
C[i][j] = Σ_{u ∈ N(i) ∩ N(j)} w_u
sim(i,j) = C[i][j] / sqrt(|N(i)| · |N(j)|)
```

每部电影保留 Top-50 邻居，导出 `(neighborId, sim)` 对。

**SVD —— 稀疏截断分解**

对中心化后的评分矩阵 `R - μ` 做 `svds(k=32)`，导出 800×32 的 item 隐向量 `Q`。用户隐向量**不导出**，在设备上由已评分物品实时折叠得到。

**内容向量 —— 64 维**

类型 one-hot（MovieLens 18 个类型，18 维）+ 十年代 bucket（8 维）+ 导演/主演 top-K 命中（20 维）+ 韩语简介 TF-IDF 降维（18 维），共 64 维，L2 归一化。

韩语简介用字符级 2-gram + 3-gram 的 TF-IDF，再用 `TruncatedSVD` 降到 18 维。不引入 KoNLPy。

**离线评估**

按 `timestamp` 全局切分：每个用户最后 20% 的交互作测试集。对比四组配置：

| 配置 | 说明 |
|------|------|
| Popularity | 贝叶斯平均分排序（基线） |
| ItemCF | 仅协同过滤 |
| SVD | 仅矩阵分解 |
| Hybrid | 本项目的混合方案 |

指标：Precision@10、Recall@10、NDCG@10、Coverage（推荐覆盖的物品占比）、Novelty（推荐物品的平均流行度倒数）。Coverage 和 Novelty 用于验证 MMR 重排确实提升了多样性。

### 在线部分（TypeScript，跑在设备上）

**用户画像**

```ts
interface UserProfile {
  readonly ratings: ReadonlyMap<number, number>   // movieId → 1..5
  readonly userFactors: Float32Array              // 32 维，SVD fold-in
  readonly contentProfile: Float32Array           // 64 维，内容偏好
  readonly interactionCount: number
}
```

每次评分后重算（全部 O(|ratings|)，毫秒级）：

```
userFactors = Σ_{i ∈ rated} (r_i - μ) · Q[i] / |rated|
contentProfile = Σ_{i ∈ rated} (r_i - 3) · contentVec[i], 然后 L2 归一化
```

**混合打分**

```
score(i) = α·CF(i) + β·SVD(i) + γ·Content(i) + δ·Pop(i)

CF(i)      = Σ_{j ∈ rated ∩ neighbors(i)} sim(i,j)·(r_j - c)      c = 3.5
SVD(i)     = dot(userFactors, Q[i])
Content(i) = cosine(contentProfile, contentVec[i])
Pop(i)     = 归一化贝叶斯平均分
```

四个分项各自 min-max 归一化到 [0,1] 后再加权，避免量纲不一致。

**动态权重**（缓解冷启动，随交互次数 n 平滑过渡）

```
t = min(n / 20, 1)
α = 0.40·t
β = 0.25·t
γ = 0.20·t + 0.05
δ = 0.60·(1-t) + 0.05
```

四项归一化到和为 1。n=0 时几乎全靠热度，n≥20 后协同过滤主导。
内容权重随 t **递增**——一两条评分构造的画像是噪声，画像质量随评分数增长。
权重实时值在「내 취향」页可视化展示。

**MMR 多样性重排**

```
MMR(i) = λ·score(i) - (1-λ)·max_{j ∈ selected} sim(i,j)      λ = 0.75
```

贪心选取 Top-N，避免推荐列表全是同一系列或同一类型。

**推荐理由归因**

取四个加权分项中贡献最大的一项，套对应韩语模板：

| 主导项 | 韩语模板 |
|-------|---------|
| CF | `회원님이 높게 평가한 《{title}》과 비슷해요` |
| SVD | `회원님의 취향 패턴과 잘 맞아요` |
| Content | `즐겨 보시는 {genre} 장르예요` |
| Pop | `지금 많은 분들이 보고 있어요` |

**性能预算**：800 部候选、32+64 维向量、`Float32Array` 运算，单次完整推荐（打分 + MMR + 归因）目标 < 30ms，在 `__tests__` 里加基准断言。

---

## 设计方向

**主色调**（用户选定浅色，R18）：

| 角色 | 色值 |
|------|------|
| 页面底 | 暖白 `#FAF7F2` |
| 卡片面 | 纯白 `#FFFFFF` |
| 主色 | 墨绿 `#14524A` |
| 强调 | 琥珀 `#E9B44C` |
| 主文字 | `#1C1A17` |
| 次文字 | `#7C776E` |
| 分隔线 | `#E9E3D8` |

**风格关键词**：暖调纸感、编辑排版感、海报作为唯一高饱和元素、大留白、卡片靠柔和长阴影分层

**海报在浅底上的处理规则**（浅色方案的核心约束，execute 必须遵守）：

- 海报卡一律 12px 圆角 + 柔和长阴影 `0 8px 24px rgba(28,26,23,0.10)`，让海报边缘与暖白底之间有过渡
- 卡片最小间距 14px，横滑 carousel 的卡片不允许贴边相接
- 详情页顶部**不用渐变压暗**。改为：提取海报主色 → 8% 透明度铺满顶部安全区做晕染底 → 海报居中悬浮带阴影，形成"画框"效果
- 首页主推大卡：海报与信息**分区并置**，信息放在白色卡片区，不覆盖在海报上
- 所有覆盖在海报上的元素（收藏心形）加白色半透明底圆 + 细阴影，保证在任意海报色上可读

**字体**：Pretendard（韩语 UI 事实标准，开源）。标题 `Pretendard-Bold`，正文 `Pretendard-Regular`，数字与评分 `Pretendard-SemiBold`

**布局**：底部 tab bar（4 项，白底 + 顶部 1px 分隔线 + 轻毛玻璃）+ 纵向分区列表，每区一条横滑 carousel

**动画策略**：共享元素转场（海报卡片 → 详情页画框）、滚动视差、手势驱动的滑卡、弹性评分星标、骨架屏 shimmer、列表项 stagger 入场

**绝对禁止**：
- 紫色渐变背景（`#7C3AED` / `#8B5CF6` 等）
- Element Plus / Ant Design 默认蓝（`#409EFF` / `#1677FF`）
- 页面中出现 Emoji 表情符号（用 `lucide-react-native`）
- 纯 CSS 渐变代替素材图
- 占位图残留（`placeholder.com` / Unsplash 临时图）

---

## 前端页面规格

### 页面 1: 온보딩（Onboarding）

**路由**: `/onboarding`（仅首次启动进入，完成后写入 SQLite 标记）

**功能组件**:
- 卡片堆叠区: 3 层堆叠海报卡（后两层缩放 0.95 / 0.90 + 纵向偏移），显示海报大图 + 韩语片名 + 类型标签 + 年份
- 手势层: 左滑 = `관심 없어요`，右滑 = `좋아요`，上滑 = `봤어요`（进入 5 星快评）
- 进度条: 顶部细条，`{n} / 15`，随滑动填充
- 底部按钮组: 圆形「싫어요」（墨绿描边）/「좋아요」（琥珀填充）/「건너뛰기」文字按钮
- 完成页: 画像生成动画 + `취향 분석 완료` + 「추천 받으러 가기」主按钮

**选片策略**: 从 800 部中跨类型分层采样 15 部，保证覆盖至少 8 个类型且都是高知名度影片

**交互细节**:
- 拖拽: 卡片跟手位移 + 旋转（`interpolate` 位移 → ±12°），左右方向浮现「LIKE」/「NOPE」水印，透明度跟随位移
- 释放: 超过屏宽 25% 触发飞出（`withSpring` 300ms），否则弹回（`withSpring` damping 15）
- 触觉: 每次判定触发 `Haptics.impactAsync(Light)`
- 空状态: 不存在（固定 15 张）
- loading: 首屏海报解码期显示 blurhash 占位

### 页面 2: 홈（Home）

**路由**: `/(tabs)/index`

**功能组件**:
- 顶部栏: App 名 + 「내 취향 업데이트됨」实时角标（画像变化时出现）
- 主推区: `오늘의 추천` —— 全宽白色大卡，左侧海报（2:3，带阴影圆角）+ 右侧信息区（片名 + 韩语类型标签 + 推荐理由句 + MovieLens 평점 星级 + 「자세히 보기」按钮）。海报与信息分区并置，不做压暗覆盖
- 分区 carousel（每区横滑，标题 + 「더보기」）:
  - `회원님을 위한 추천`（Hybrid Top-20）
  - `{genre} 좋아하시죠?`（画像 Top-2 类型各一行）
  - `비슷한 취향의 사람들이 본 영화`（纯 ItemCF Top-20）
  - `지금 인기 있는 영화`（Popularity Top-20）
- 每张卡: 海报 + 片名 + 一行推荐理由（`explain.ts` 生成）+ 右上角收藏心形

**交互细节**:
- hover/press: 卡片按下缩放至 0.96（`withTiming` 120ms）
- click: 共享元素转场到详情页，海报从卡片位置放大到全屏顶部
- 滚动: 主推区海报以 0.5 倍速反向位移形成视差
- 入场: 列表项 stagger 淡入 + 上移 12px，间隔 40ms
- 空状态: 不存在（永远有热度兜底）
- loading: 首次加载显示 4 行骨架屏 shimmer

**数据来源**: `recommend()` 本地调用，无网络

### 页面 3: 상세（Detail）

**路由**: `/movie/[id]`

**功能组件**:
- 顶部画框区: 从海报提取主色 → 8% 透明度铺满顶部安全区作晕染底 → 海报居中悬浮（宽度 62%，2:3，圆角 + 长阴影），底部平滑过渡到暖白页面底
- 信息区: 韩语片名 + 原名 + 年份 · 片长 · 韩语类型标签组 + MovieLens 평점
- 评分组件: 5 星，点击/拖拽打分，打分后立即触发画像更新
- 操作行: 「찜하기」（心形填充切换）、「관심 없어요」（从推荐中屏蔽）
- 简介区: 韩语 `overview`，超 3 行折叠，「더보기」展开
- 演职员区: 导演 + 主演 5 人横滑
- 推荐理由卡: 高亮框展示本片被推荐的归因句 + 四个分项的贡献条形图
- `비슷한 영화` 横滑区: 该片 ItemCF Top-10 邻居

**交互细节**:
- 进入: 共享元素转场（海报从首页卡片位置飞到画框位），晕染底同步淡入，信息区延迟 100ms 淡入上移
- 滚动: 画框区随下拉放大（下拉 100px → scale 1.15），上滑时标题渐显在导航栏
- 星标点击: 弹性缩放 1.0 → 1.3 → 1.0（`withSequence`）+ `Haptics.selectionAsync()`
- 收藏点击: 心形描边 → 填充，伴随粒子扩散（3 个小圆点向外淡出）
- 打分后: 顶部滑入 toast `취향에 반영했어요`，首页角标同步亮起
- loading: 无（数据全在本地）

### 页面 4: 검색（Search）

**路由**: `/(tabs)/search`

**功能组件**:
- 搜索框: 顶部固定，占位 `영화 제목을 검색하세요`，右侧清除按钮
- 类型筛选行: 横滑 chip 组（19 个韩语类型），可多选
- 排序切换: `추천순` / `평점순` / `최신순`
- 结果网格: 3 列海报网格，卡片下方片名 + 年份
- 空状态: 插图 + `검색 결과가 없어요` + 「다른 키워드로 검색해 보세요」

**搜索实现**: 韩语片名 + 原名（英文）双字段匹配，韩语支持초성（首音）检索（`ㄱㅅㅊ` → `기생충`），本地全量扫描 800 条

**交互细节**:
- 输入: 60ms 防抖，结果网格交叉淡入
- chip 选中: 背景填充琥珀 + 缩放 1.05 回弹
- 空状态: 插图 400ms 淡入 + 上移

### 页面 5: 찜한 목록（Watchlist）

**路由**: `/(tabs)/watchlist`

**功能组件**:
- 分段控件: `찜한 영화` / `평가한 영화`
- 列表: 横向卡片（左海报 + 右信息 + 我的评分星级）
- 左滑操作: 露出「삭제」红色按钮
- 空状态: 插图 + `아직 찜한 영화가 없어요` + 「추천 보러 가기」按钮跳首页

**交互细节**:
- 删除: 行高度收缩 + 淡出（`Layout` 动画）
- 分段切换: 内容横向滑动切换
- 长按: 触觉反馈 + 进入多选模式

### 页面 6: 내 취향（My Taste）

**路由**: `/(tabs)/profile`

这一页是算法可见化页面，把端上推荐引擎的内部状态直接展示出来。

**功能组件**:
- 画像卡: 用户已评分数 + 平均分 + 冷启动进度环（`n/20`）
- 类型偏好图: 横向条形，Top-8 类型 + 归一化偏好值，条长随画像变化实时动画
- 算法权重面板: 四条进度条（협업 필터링 α / 잠재 요인 β / 콘텐츠 γ / 인기도 δ），显示当前实时权重值，随评分数变化平滑动画
- 多样성 슬라이더: MMR 的 λ 参数（0.5–1.0），拖动后首页推荐立即重算
- 「추천 다시 계산」按钮: 手动触发重算，显示耗时（`{n}ms` —— 演示端上性能）
- 「취향 초기화」按钮: 清空画像回到 온보딩
- 页脚: `데이터 출처: MovieLens (GroupLens) · Wikidata · 한국어 위키백과 (CC BY-SA 4.0)`

**交互细节**:
- 条形图: 数值变化时用 `withSpring` 过渡，不是跳变
- 权重面板: 每次评分后自动泛起一次高亮扫光
- 滑块拖动: 实时触觉刻度反馈

### 功能完整性检查表

- [x] 六个页面列出的所有组件全部实现，不允许占位符
- [x] 每个按钮有实际功能，不允许 TODO / coming soon
- [x] 所有列表页面有数据（800 部内置目录 + 预置演示画像）
- [x] CRUD 完整：能收藏就能取消，能评分就能改分能清空
- [x] 界面操作文案由 `i18n/ko.ts` 集中管理为韩语；影片原标题与来源名保留原文

---

## 前端素材生成计划

**素材风格关键词**: `light warm paper, off-white #FAF7F2 background, deep teal-green #14524A, warm amber #E9B44C accent, subtle paper grain, minimal editorial illustration, thin confident linework, generous whitespace, no purple, no dark background, no cartoon, no emoji, no text`

### 第一波：基础素材（App 开发前生成）

原设计规格保留为目标；实际交付采用 Expo 自适应布局，文件如下：

- [x] App 图标：设计目标 1024×1024；实际 `assets/icon.png` 为 1024×1024 PNG。
- [x] Android 自适应前景：设计目标 1024×1024 透明底；实际 `assets/adaptive-icon.png` 为 1024×1024 PNG，配暖白背景。
- [x] Splash：原设计屏幕目标 1284×2778；实际用 1024×1024 `assets/splash-icon.png` 配暖白全屏背景，由 Expo 按设备尺寸居中。
- [x] 온보딩 背景：原目标 1242×2688；实际 `assets/images/onboarding_bg.png` 为 768×1376，由页面适配展示。
- [x] 온보딩 完成插图：原目标 800×800 透明底；实际 `assets/images/onboarding_done.png` 为 1024×1024 暖白底，配色与页面一致。

历史阶段使用 `academic-figure-gen` 脚本生成基础图，收尾完成了文件、字体与原生配置接入。以上尺寸为当前实际文件，不声称与原目标像素尺寸相同。

### 第二波：补充素材（App 骨架跑通后按需生成）

已按实际空状态生成四张无文字插图并逐张目检：

- [x] 空收藏：`empty_watchlist.jpg`
- [x] 空评分：`empty_ratings.jpg`
- [x] 空搜索：`empty_search.jpg`
- [x] 数据异常/加载失败：`error_state.jpg`，在多个错误状态共用

均为 1024×1024，接入 `StateIllustration.tsx`。生成器返回 JPEG 数据，收尾按真实格式更正扩展名并增加 AAPT 文件签名回归；不再保留 JPEG 内容却命名 `.png` 的资源。重置确认沿用原生对话框，无需额外插图。本轮已实际使用 `academic-figure-gen`。

### 风格约束

- 主色严格限定暖白 `#FAF7F2` + 墨绿 `#14524A` + 琥珀 `#E9B44C`
- 禁止深色背景（与浅色主题冲突）、禁止紫色渐变、禁止卡通卖萌、禁止素材内含任何文字（文案由代码渲染，保证韩语正确）
- 五张第一波素材必须同一插画语言（同样的线条粗细、同样的纸纹强度）
- 禁止 matplotlib / Pillow / 在线模板 / 截图凑数
- 禁止用 `placeholder.com`、Unsplash 临时图

---

## 演示闭环方案

**演示场景**: 客户/评审打开 Expo Go 扫码 → 온보딩 滑 15 张卡 → 进入首页看到个性化推荐与推荐理由 → 点开一部详情打 5 星 → 返回首页，推荐流已变化，角标提示「내 취향 업데이트됨」→ 进「내 취향」页看到类型偏好条与算法权重实时移动，点「추천 다시 계산」显示耗时 ms 数

**外部依赖**: 无。目录、模型、海报全部内置，不联网、不需要服务器、不需要 API Key

**预置数据**:
- 800 部电影元数据 + 海报（内置）
- 三个演示画像（`데모: 스릴러 팬` / `데모: 로맨스 팬` / `데모: 신규 사용자`），在「내 취향」页可一键切换，用于快速对比不同画像下推荐结果的差异

**一键演示**: 「내 취향」页的演示画像切换按钮 —— 点击后立即载入预设评分历史并跳转首页，跳过 15 张滑卡，用于时间紧张时直接展示推荐效果差异

---

## 阶段划分

### 阶段 1: 数据管线与韩语元数据

**目标**: `data/ml-32m/`、800 部电影韩语元数据与本地海报就位。
**状态**: 已完成；2026-09-11 重跑 data 阶段与资源校验通过。标题允许维基保留的 `E.T.` 等原名，韩语要求落实在简介与界面文案。

**本阶段必须调用的 skill**: 无

**原并行分工**: 下载与元数据客户端独立实现，汇合到选片与导出；本轮由主代理统筹复跑与副审。

任务清单:
- [x] 管线骨架、`requirements.txt`、`config.yaml` 就位；parquet 所需依赖已补齐。
- [x] `src/data/download.py` 下载解压 MovieLens 并校验完整性，已有完整本地数据。
- [x] `src/data/select_movies.py` 按评分数 ≥500、IMDb ID 有效构建 Top-5000 候选池。
- [x] Wikidata 批量查询、User-Agent、限流、重试与缓存。
- [x] 韩语维基简介与首图抓取，当前配置每批 20 条。
- [x] 18 个 MovieLens 类型映射，排除无有效类型影片。
- [x] 筛选标题、简介、可解码竖版海报齐全的 800 部电影。
- [x] 800 张海报本地保存，生成 BlurHash 和尺寸元数据；损坏缓存恢复已有回归。
- [x] 资源校验 9615/9615：目录与映射一致、简介合格、图像完整、数值形状有效。

**实现调整记录**

下载端处理了证书校验、断流续传与服务器忽略 Range 的场景；`pageimages` 显式请求可用首图，随后再检查图像形状，不能把任意首图视为海报。最终有效海报宽高比为 0.48–0.82、最小宽度 240px。缓存命中不执行网络节流。Wikidata `P161` 无主演排序，页面按 `출연진`（出演）展示。

全量候选池已扩至 Top-5000 并选足 800 部，原来的“全量覆盖率待验证”已解除。最新文件体积与数据协议见 [管线 README](movie-rec-pipeline/README.md)。

### 阶段 2: 模型训练与离线评估

**目标**: 四路模型、主评估/冷启动/λ 扫描及 App 资源导出完成。
**状态**: 已完成；2026-09-11 完整重跑 `data,train,eval,export`，三份 CSV 与四组 PNG/PDF 已更新。

**使用的 skill**: 历史记录已调用 `scientific-figure-making`；本轮重跑 `make_figures.py` 更新四组图。

**原并行分工**: ItemCF、SVD、Content、评估分别实现，主会话汇合训练、评估与导出。

任务清单:
- [x] ItemCF：IUF 加权相似度、最小共现门槛、Top-50 邻居。
- [x] SVD：32 维物品隐向量、全局均分与收缩物品偏置、设备侧 fold-in。
- [x] Popularity：贝叶斯平均评分与 min-max 归一化。
- [x] Content：18 类型 + 8 年代 + 20 演职员 + 18 文本 = 64 维，L2 归一化。
- [x] 按用户时间顺序留出最后 20% 交互，相关测试评分阈值为 4.0。
- [x] Precision、Recall、NDCG、Coverage、Novelty；空推荐用户计零已有回归。
- [x] 主评估四组配置及 K 扫描写入 `results/evaluation.csv`。
- [x] 历史截断评估写入 `results/cold_start.csv`；λ 扫描与不重排参照写入 `results/lambda_sweep.csv`。
- [x] 配置对比、NDCG–K、MMR 取舍、冷启动四组 PNG/PDF 图表。
- [x] 五份 JSON 与 `posterMap.ts` 导出并通过资源验收。
- [x] Python 测试 27/27；其中跨语言 parity 覆盖 800 部真实目录的 30 组主评估和 18 组冷启动实际入口输入。

**算法修正与当前评估结论**

CF 使用 `Σsim·(rating-3.5)` 累加排序，不除以相似度和；内容画像以全局均分中心化；SVD 使用物品偏置中心化残差。动态权重按总和归一化，内容权重随有效历史增加；MMR 使用 Top-200 候选并排除历史与屏蔽物品。候选不足时不混入历史，并列排序与 TS 保持一致。

最终主评估、冷启动和 λ 消融的具体数值统一引用 [管线 README 的评估章节](movie-rec-pipeline/README.md#评估协议与结果) 及三份 CSV。旧轮次的示例 RMSE、耗时和 NDCG 表不再作为验收证据。当前结果中，热用户 ItemCF 准确性高于 Hybrid；Hybrid 在无历史时能由热度兜底；降低 λ 可增加覆盖率但会损失部分 NDCG。没有置信区间或显著性检验，不宣称全面最优。双轴图中曲线的视觉交点不代表最佳 λ。

冷启动实验固定已训练的物品模型，仅截断评估用户最早的可见历史，并非完全独立的新用户采样。关于配置变更后的缓存有效性、非默认推荐参数导出等副审发现项，最终修复复核仍由主代理记录，不由默认参数下的 parity 通过代替。

### 阶段 3: App 骨架、设计系统与第一波素材

**目标**: Expo SDK 57、主题系统、韩语文案、Pretendard 与路由就位。
**状态**: 实现完成，原生构建与六路由关键离线流程已通过；详见阶段 5 的实际验收证据。

**Skill 记录**: 第一波使用 `academic-figure-gen` 脚本；`frontend-design` 历史调用记录尚未核实，不补勾为已调用。既有设计规格继续保留。

**原并行分工**: 主题/字体、韩语文案、目录与持久化独立实现，主会话汇合路由与运行验证。

任务清单:
- [x] Expo SDK 57 项目与 TypeScript strict 配置。
- [x] Expo/React Native 依赖对齐，Node 22.23.2 固定到 `.nvmrc`；Expo doctor 21/21。
- [x] 主题色板、字阶、间距、圆角、阴影与动效常量就位。
- [x] 第一波图标、自适应前景、Splash、온보딩 背景与完成插图接入。
- [x] Pretendard Regular / SemiBold / Bold 字体落盘并预加载；模拟器引导页韩文可显示。
- [x] `src/i18n/ko.ts` 集中管理页面、反馈与理由模板。
- [x] `src/data/catalog.ts` 加载并校验五份 JSON，解析数值缓冲区，记录加载耗时。
- [x] SQLite 与 Zustand 保存评分、收藏、屏蔽、引导标记及 λ；启动守卫与失败重试已有回归。
- [x] Expo Router 路由与 tab bar 已实现；持久化加载前不挂载业务页面。
- [x] Pixel 6 / Android 15 / arm64 模拟器安装 release APK，飞行模式下首启与引导动作可运行。
- [ ] 实体 Android 手机 Expo Go 扫码与独立 APK 验证：尚未执行。

### 阶段 4: 端上推荐引擎与六个页面

**目标**: 推荐引擎与六个页面实现，保留上文所有交互、视觉与动画规格。
**状态**: 实现与验收完成；54/54 App 测试、类型检查和关键原生流程通过，副审发现项均已修复并复核。

**本阶段必须调用的 skill**: 无

**原并行分工**: 引擎、引导、首页/详情、搜索/片单、画像分别实现；主代理汇合测试与原生验收。

任务清单:
- [x] `src/recommender/types.ts` 画像、目录、结果与推荐理由类型。
- [x] `src/recommender/profile.ts` SVD fold-in、内容画像与类型偏好。
- [x] `src/recommender/scorers.ts` 四路打分与 min-max。
- [x] `src/recommender/weights.ts` 动态权重与加权合成。
- [x] `src/recommender/diversify.ts` 候选过滤、MMR 与 λ。
- [x] `src/recommender/explain.ts` 分项加权归因与韩语理由；低分或无正向证据不再描述为高分影片。
- [x] 引擎自动化覆盖冷启动、评分历史、排除、MMR、不可变输入、缓冲区复用与 <30ms 基准；30 组主评估、18 组冷启动 Python/TS 实际入口对照已通过。
- [x] 온보딩 页面及滑卡、评分、跳过、进度与完成交互实现；模拟器已走完全部引导动作。
- [x] 홈 页面及主推、分区、收藏、推荐理由、视差、入场和骨架实现；Hermes 排序错误已修复并在最终 APK 验证。
- [x] 상세 页面及评分、收藏、屏蔽、简介、演职员、贡献图、相似影片实现；评分、改分、收藏、屏蔽与贡献区域已原生走查。
- [x] 검색 页面及防抖、초성、类型筛选、排序、网格与空状态实现；持久化 λ 和完整排名已加回归。
- [x] 찜 页面及分段、单项/批量移除、行收缩与空状态实现；评分删除使用独立文案和确认框，回归与原生走查通过。
- [x] 내 취향 页面及偏好、权重、λ、重算、预设画像、重置与署名实现；演示画像明确提示替换范围并确认，原生取消/确认均通过。
- [x] 首页和相似电影的海报起点测量传入详情，目标偏移测量前隐藏首帧；reducedMotion 回退已有回归。
- [x] 海报晕染使用 BlurHash DC 的平均 sRGB 色、8% 透明度，无效值回退主题墨绿；不是 dominant-color 聚类。
- [x] TypeScript strict 检查通过；核心引擎/Store 行覆盖率 91.73%，80% 门槛通过。
- [x] 六页面操作入口已代码复核，八组关键原生离线流程和最终 review 通过。

### 阶段 5: 第二波素材、验收与文档

**目标**: 补充素材、两份 README、演示闭环与交付 review 完成。
**状态**: 素材、文档、原生 E2E、双 review 修复复核与交付整理完成。

**Skill 记录**:
- [x] `academic-figure-gen`：第二波四张插图实际生成、逐张目检并接入。
- [x] `review`：主审、独立副审与修复后复核均完成。
- `tidy`：当前未提供该 skill，以手动清理替代，不记作 skill 已调用。

**并行分工**: 素材/文档与独立代码副审并行；主代理负责原生 E2E、汇合修复与最终验收。

任务清单:
- [x] 按空收藏、空评分、空搜索、加载失败生成四张插图。
- [x] 插图接入并验证文件实际格式，统一暖白/墨绿/琥珀风格。
- [x] 三个演示画像的预置数据已存在，分别为惊悚、爱情与空历史。
- [x] 三个演示画像取消/确认与切换原生验证通过。
- [x] 模拟器离线 E2E：온보딩 → 홈 → 상세评分 → 首页变化 → 画像/λ → 搜索/片单 → 重启恢复，八组通过。
- [ ] 实体 Android 手机安装与同流程验证：尚未执行。
- [x] [管线 README](movie-rec-pipeline/README.md)：真实算法、数据协议、最新 CSV、测试与重跑说明。
- [x] [App README](movie-rec-app/README.md)：运行、页面、端上引擎、测试、签名与构建说明。
- [x] 主审与独立副审发现项修复、复核通过，最终结论见 `validation/`。
- [x] 第一轮手动整理素材与目录，合并保留使用中的资源，替代 `tidy` skill。
- [x] 构建/E2E 完成后清理失败截图、重复素材与临时产物，交付目录已核对。

### 阶段 6: APK 打包与交付验收

**目标**: 产出可直接安装的 Android APK，并验证离线完整流程。
**成功标准**: release APK 签名可验证、体积 ≤80,000,000 bytes，完整离线 E2E 通过；模拟器与实体手机的执行范围分别记录。
**状态**: 最终独立签名 APK 已构建、安装并通过八组离线原生验收，体积满足严格预算。

**本阶段必须调用的 skill**: 无

**构建环境**: Node 22.23.2、JDK 17、Android SDK 36、NDK 27.1。使用本地构建，不依赖 Expo 账号。

任务清单:
- [x] `eas.json` 保留 preview APK / production AAB 配置；云构建为可选路径，本次未执行。
- [x] `app.json` 配置 `com.moviereco.ko`、versionCode、自适应图标、Splash 与权限限制。
- [x] Expo prebuild 与本地 Gradle release 构建成功；Metro export 与原生编译分开验收。
- [x] `scripts/build-apk.sh` 统一 typecheck、测试、prebuild、R8 压缩、独立 release 签名与验签；密钥保存在源码目录外。
- [x] 最终 APK 输出到根目录 `movie-rec-ko.apk`，78,986,577 bytes / 75.33 MiB。
- [x] 启用 `android.enableBundleCompression=true` 重建，体积和 SHA-256 已记录在 `validation/build.json`。
- [x] Pixel 6 / Android 15 / arm64 模拟器安装最终 APK，飞行模式下关键流程全部通过。
- [x] 首页原生排序错误修复，六页面关键离线交互与重启持久化验证通过。
- [ ] 实体 Android 手机验证：尚未执行，不由模拟器结果代替。
- [x] App README 已包含本地构建、签名、版本号和可选 EAS 说明。
- [x] 最终包与源码摘要、已安装 APK 哈希一致性、双 review 和交付目录复核通过。

> 韩语提案书 `제안서.docx` 已在 PLAN 完成后单独产出，见项目根目录。生成脚本 `scripts/build_proposal_docx.py`。

---

## 执行编排（R08 "ops作为chef 控制codex"）

以下保留原 ops/Codex 分工约定。2026-09-11 用户要求 Codex 接手收尾后，当前由 Codex 主代理统筹、独立任务 agent 实现与副审；已授权的修复持续执行，主代理负责最终 E2E 和状态更新。

### 交给 Codex 的任务包

| 阶段 | Codex 任务包 | 验收命令 |
|------|------------|---------|
| 1 | 数据管线五个模块（download / select / wikidata / kowiki / genre_map） | `python run_pipeline.py --stage data` + 校验脚本 |
| 2 | 四个模型 + 评估框架 + 导出器 | `python run_pipeline.py --stage train,eval` + 核对 `results/evaluation.csv` |
| 3 | theme / i18n / catalog / store 四组基建 | `npm run typecheck` + 模拟器 APK 首启；实体手机扫码未执行 |
| 4 | 推荐引擎 + 六个页面（分五个并行任务包） | `npm test` + typecheck + 原生模拟器 E2E（已通过） |
| 5 | 两份 README | 人工审阅 |
| 6 | 本地构建脚本、签名与打包配置；EAS 可选 | `npm run build:apk` + 字节/签名核验 + 模拟器离线 E2E |

### 下发规则

- 每个任务包必须附带：本 PLAN.md 的相关章节原文 + 「代码风格规范」全文 + 已完成模块的接口签名
- Codex 不允许自行改动 `config.yaml` 的算法超参、不允许改 `types.ts` 的公共类型、不允许新增依赖（需要新依赖时先报给 ops）
- 每个任务包交付后由 ops 跑验收命令，不通过则带着报错原文退回，同一任务包最多退回 3 次，3 次不过由 ops 接管重写
- 历史由 ops 处理素材、图表、验收与清理；当前 Codex 接手执行。未提供的 `tidy` 以手动清理替代，不虚报调用记录。

### 调用方式

历史任务通过 Codex 任务包下发；本轮使用内置协作 agent 并行分工，不把这种调用记作 `ask-codex` skill 已运行。

---

## 学术图表规划

| 图编号 | 描述 | 画面构成 | 用什么 skill |
|--------|------|---------|------------|
| 图 1 | 四组配置的 Precision@10 / Recall@10 / NDCG@10 对比 | 分组柱状图，数字可视化 | `scientific-figure-making` |
| 图 2 | K 值（5/10/20/50）扫描下的 NDCG 曲线 | 折线图，数字可视化 | `scientific-figure-making` |
| 图 3 | MMR 的 λ 与 Coverage / NDCG 的权衡曲线 | 双轴折线图，数字可视化 | `scientific-figure-making` |
| 图 4 | 四组配置的 NDCG@10 随可见历史长度变化 | 冷启动折线图，数字可视化 | `scientific-figure-making` |

四张图全部是数字可视化，走 matplotlib。本项目当前范围内不需要架构图/流程图（用户未要求论文，见 R19 交付范围）。

---

## Skill 调用清单

本表只记录可核验的调用，任务实现完成不自动等于对应 skill 已调用。

- `frontend-design`：既有视觉方案已落地，历史 skill 调用未核实，不补写已调用。
- [x] `academic-figure-gen` (1/2)：历史脚本调用生成第一波基础素材。
- [x] `scientific-figure-making`：历史调用有记录；本轮重跑四组 PNG/PDF 图表。
- `ask-codex`：历史有任务包派发记录，但本轮使用内置协作 agent，不冒记此 skill 调用。
- [x] `academic-figure-gen` (2/2)：本轮生成并目检四张空态/错误插图。
- [x] `review`：最终主审/副审与修复后复核通过。
- `tidy`：未提供，使用手动清理替代；最终清理与复核已完成。
- `docx-pitfalls`：韩语提案书与生成脚本已存在，历史 skill 调用未核实，不补写已调用。

未列入的 skill 及原因：
- `thesis-frontend` — 本项目是 React Native 移动端，不是学术 B/S web
- `windows-deploy-script` — 交付物是 APK，无部署链路
- `paper-outline-pack` / `thesis-writer` / `defense-deck` / `thesis-format-apply` — 用户选定"只要代码"（R19）
- `academic-svg-diagrams` — 当前范围无架构图需求

---

## 不确定项

已拍板（不再是不确定项）：算法从零实现（R06）、浅色主题（R18）、只交付代码不写论文（R19）、无 TMDB Key 走维基链路（R20）。

已解决与仍需验收的事项：

- **U1 — 韩语维基覆盖率：已解决。** Top-5000 候选池已筛出 800 部，资源校验通过，无需降至 500 部。
- **U2 — 数据来源条件：保留说明。** 文字、结构化数据与海报的使用条件不能混为一谈；来源署名与说明已写入两份 README。商业分发不是本次任务范围，TMDB 客户端当前也未实现。
- **U3 — Expo 账号：不再阻塞。** 本次使用已具备的 JDK 17 与 Android SDK 在本机构建；独立 release APK 已成功产出，EAS 仅保留可选配置。
- **U4 — APK 体积：已验收。** 目录固定 800 部；最终 78,986,577 bytes，低于严格 80,000,000 bytes 预算。
- **U5 — 模型参数：当前默认值已评估。** SVD 32 维、MMR λ=0.75、过渡点 20；三份 CSV 支持默认配置与 λ 扫描结果，没有把未执行的全参数搜索写成最优参数结论。非默认参数与主评估/冷启动实际入口一致性已修复并复验。
- **U6 — 原生运行：模拟器验收完成。** Pixel 6 / Android 15 / arm64 的八组飞行模式原生验收通过；实体手机未实测。

---

## 进度追踪

- [x] 项目创建与需求/设计计划制定
- [x] 阶段 1：数据管线与 800 部韩语目录实现，全阶段重跑与资源校验完成
- [x] 阶段 2：四路模型、评估、导出与四组图表完成；副审问题已关闭
- [x] 阶段 3：App 骨架、设计系统、字体与第一波素材实现，模拟器首启验证完成
- [x] 阶段 4：端上引擎与六页面实现，自动化与关键原生流程验证完成
- [x] 阶段 5 素材与文档：第二波插图、两份 README 完成
- [x] 阶段 5 最终验收：原生 E2E、双 review 发现项修复与最终手动清理
- [x] 阶段 6 首版 APK：本地 Gradle、独立签名、模拟器安装已执行
- [x] 阶段 6 最终包：严格 80,000,000 bytes、八组离线原生流程与包/源码一致性验收通过
- [x] 韩语提案书 `제안서.docx`
- [x] 评估图表重跑：配置对比、NDCG–K、MMR 取舍、冷启动，均有 PNG/PDF
- [ ] 实体 Android 手机验证：尚未执行
- [x] 项目最终交付

---

## 需求覆盖自检

- 用户原 prompt 句子总数：15 条（含四次问答选择与一张随附表单照片）
- 来源文档关键段落数：1 份（`제안서` 韩语提案书表单，五栏）
- 需求清单条目数：20 条
- 其中「✅ 用户明确说」：19 条
- 其中「✅ 显然蕴含」：1 条（R15 算法效果验证）
- 其中「🔧 CC 推断（待确认）」：0 条计入需求清单（技术栈内的 CC 推断项已在技术栈表逐项标注）
- 胡编扫描发现并删除的项：3 条
- 遗漏扫描补充的项：4 条
- 模糊化扫描修正的项：2 条

### 删除的胡编项

- [删除] 「用户注册登录 + 账号系统」— 用户未提，纯前端单机 App 不需要
- [删除] 「观影记录云同步」— 用户未提，且与 R14 纯前端矛盾
- [删除] 「论文线（大纲/正文/答辩 PPT）」— 用户在交付范围问答中选定"只要代码"

### 补充的遗漏项

- [新增 R06] prompt 第 3 句"我自己的git上找算法"初稿漏了 → 补进需求清单，问答后确认为"从零实现"
- [新增 R09] prompt 第 5 句"代码风格是标准的学术化风格"初稿只在技术栈里一笔带过 → 补出独立的「代码风格规范」章节，Python / TypeScript 两侧各列具体约束
- [新增 R16] prompt 第 15 句"最后得打包成apk" → 补出阶段 6，技术栈补 EAS Build，素材计划补 Android 自适应图标
- [新增 R17] prompt 第 15 句"帮我填一下 弄一个docx"+ 随附 `제안서` 表单照片 → 补出 `제안서.docx` 交付件与 `scripts/build_proposal_docx.py`

### 修正的模糊化

- [修正] 「使用主流推荐算法」→ 「ItemCF（IUF 加权余弦）+ 截断 SVD（k=32）+ 内容向量（64 维）+ MMR 重排」，公式写进「算法设计」章节
- [修正] 「丰富的动画效果」→ 六个页面各自的动画规格逐条列出（手势位移映射、弹簧参数、时长、触觉时机）

### 拍板后回改的项

- [回改] 深色主题 → 浅色（R18）。设计方向整节重写，新增「海报在浅底上的处理规则」5 条硬约束；素材风格关键词由 `dark cinematic` 改为 `light warm paper`；홈 主推卡由"渐变压暗"改为"海报信息分区并置"；상세 顶部由"双向渐变"改为"主色晕染画框"
- [回改] TMDB 链路 → Wikidata + 韩语维基百科（R20）。数据源整节重写；`tmdb_client.py` 拆为 `wikidata_client.py` + `kowiki_client.py` + `genre_map.py`；类型改用 MovieLens 18 类的韩语映射表；评分改用 MovieLens 贝叶斯平均分；内容向量维度由 19+8+20+17 调为 18+8+20+18；候选池由 Top-800 扩到 Top-2500
