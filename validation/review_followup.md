# review_followup.md

2026-09-11 复核。范围为 `codex_review.md` 的五个 MAJOR、图 4 MINOR，以及首页移除 `Array.prototype.toSorted` 后的兼容性和不变性。只编辑本报告；未操作模拟器、构建 APK 或修改源码、PLAN、README。

最终结论：五个 MAJOR 与图 4 MINOR 均已闭合，首页排序兼容与不变性检查通过。本轮进一步发现的非默认候选池真实入口差异已修复，并经独立复现输入重跑确认。复核范围内未遗留已证实的阻塞错误；原生 E2E 与最终安装包由主代理另行验收。

| 上轮项目 | 复核结论 | 源码与回归证据 |
| --- | --- | --- |
| Profile 演示画像直接覆盖评分 | 已闭合原有“未经确认覆盖”问题 | `ProfileActions.tsx:19` 显示可取消确认框，文案明确替换或清空全部评分、保留收藏及屏蔽、不可恢复；`app/(tabs)/profile.tsx:47` 仅在确认回调中加载画像。`profileActions.test.tsx` 三项测试覆盖取消不变、确认预设、确认清空。当前采用明确告知的不可逆替换，没有实现撤销；不把它描述成可恢复演示模式。 |
| rated 列表“取消收藏”实际删除评分 | 已闭合 | `WatchRow.tsx` 与 `WatchControls.tsx` 按分段选择 `찜 취소` / `평가 삭제`；可访问性按钮、长按动作及提示同步。`WatchLibrary.tsx:85` 同时保护单项与批量删除，取消及 Android dismiss 均返回 false，批量取消保留选择。`watchRemoval.test.tsx` 八项回归通过，确认删除评分仍保留同片收藏，取消不改集合。 |
| 低分影片被描述为高分依据 | 已闭合 | `explain.ts:35` 仅接受评分达到 implicitThreshold、超过 cfNeutralRating、正相似度及正贡献的影片；没有证据时使用 `ko.reason.cfGeneral`。`recommender.test.ts:198` 以真实 800 部目录、前 20 部一星历史检查所有推荐，同时覆盖高分但无相似邻居；原有正向贡献片名测试继续通过。 |
| 评估缓存忽略配置变化 | 已闭合 | `evaluation/cache.py` 绑定训练参数、genre 维度顺序、目录内容、ratings.csv SHA-256，以及模型、labels、train.parquet 的内容摘要。`run_pipeline.py:284` eval 先验证训练缓存，再按 max_eval_users / min_test_interactions / random_state 判断重建测试目标；训练来源变更要求重训，export 同样验证。`test_training_cache.py` 11 项回归通过，覆盖来源、参数、顺序、采样、文件损坏、旧 metadata、export 入口及推理参数无需重训。 |
| mmr_pool_size / cf_neutral_rating 缺失导出 | 已闭合，含真实评估入口差异 | `to_app_assets.py:176` 完整导出六个在线默认参数，`data/types.ts` 声明新增项，`catalog.ts:153` 拒绝缺失或非法值，`scorers.ts:20` 和 `recommender/index.ts:40` 使用导出的中性点与候选池。主评估、冷启动与 lambda sweep 已统一候选池上限。默认 24 组、非默认 6 组直接验证生产主评估入口；另有非默认冷启动 18 组实际入口对照。 |
| 图 4 近重合曲线不可辨 | 已闭合 | 已用 `view_image` 目检当前 `figures/fig4_cold_start.png`。`make_figures.py:139` 用不同线型和标记；ItemCF 空心大菱形与 Hybrid 小实心圆在 n=20、50 的近重合处仍可分别识别，图例和中文坐标完整。未改数据或挪动数据点。 |

本轮发现并关闭的补充问题：非默认 pool 小于请求条数时，Python 真实入口曾自行扩池，App 保留配置容量。

首次复核时，`movie-rec-pipeline/src/evaluation/runner.py:155` 的主评估使用 `max(pool_size, list_length)`，`:250` 的冷启动使用 `max(pool_size, k)`；同文件 lambda sweep 的 `:336` 使用原始 pool_size。App `selectCandidates()` 和 `createMmrWorkspace()` 均以配置容量为上限。这曾导致 Python/App 及 Python 三套评估入口之间不一致。两处 `max()` 现已移除，统一使用配置上限。

独立只读复现使用现有 800 部真实模型、目录前 50 部循环评分 1–5，`mmr_pool_size=7`、`cf_neutral_rating=2.75`、`mmr_lambda=0.75`、请求 20 部。调用生产 `generate_recommendations('Hybrid', context, {1: ratings}, config, 20)`，并用 `export_stats()` 写入临时目录供实际 App loader/engine 读取：

| 入口 | 返回条数 | 前七部 movieId |
| --- | --- | --- |
| 修复前 Python 主评估 | 20 | 1387, 923, 1291, 1097, 1219, 1225, 5952 |
| 修复后 Python 主评估 | 7 | 1387, 923, 1291, 1097, 1219, 1240, 1197 |
| App（修复前后未变） | 7 | 1387, 923, 1291, 1097, 1219, 1240, 1197 |

原 `test_app_parity.py` 的 `compare_case()` 手动组合 `_rank_single(..., pool_size)` 与 `mmr_rerank()`，绕过生产入口的扩池逻辑。现在直接调用 `generate_recommendations()`，并新增 `test_cold_start_entry_matches_app_with_nondefault_parameters`：两组 pool/neutral 配置 `(7, 2.75)`、`(31, 4.25)`，三档 λ、三种历史长度 0/1/50，共 18 组。该测试只在指标计算边界记录实际推荐列表，评分、历史截断、候选选择和 MMR 均运行生产代码；同时比较电影 ID 顺序和全部评估指标。

我已读取 `logs/pool_cap_red.log`，新增真实入口回归在修复前有 4 个失败子用例；修复后独立重跑全套 Python 测试及上表输入均通过。`logs/pool_cap_verification.json` 另记录默认配置对照及产物摘要不变。默认 pool=200，大于当前主评估最大 K=50 与冷启动/扫描 K=10，原先的 `max()` 本就不会扩大它；这次上限修复不改变交付默认配置的评估定义。

首页兼容性检查通过。`HomeRecommendations.tsx:64` / `:65` 在 `filter()` 新数组上排序，`:75` 在 `map()` 新数组上排序，`:85` 在 `filter()` 新数组上排序，没有直接排序 catalog.movies、标签表或传入推荐数组。`homeDiversity.test.tsx:16` 临时移除 `Array.prototype.toSorted`，以真实目录和 engine 构造首页，断言推荐栏目非空并核对目录原顺序；本次通过。既有推荐引擎不变性测试也通过。该结论为源码与 Node 回归结果，不能替代 Hermes 原生流程验收。

本轮实际执行：

- App：Node 22.23.2，`npm test`，**54/54 通过**；`npx tsc --noEmit --incremental false`，退出码 0。测试含 SQLite 初始化/事务失败/恢复、启动路由保护、动作确认、解释、兼容性，以及新增真实目录韩语/分解 Hangul/초성/English 搜索、类型多选、三种排序与目录不变性回归；`react-test-renderer` deprecation 与 Node SQLite experimental 提示未造成失败。
- Pipeline：cc-tools Python，`PYTHONDONTWRITEBYTECODE=1 NODE_BINARY=/Users/xxx/.nvm/versions/node/v22.23.2/bin/node OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python -m unittest discover -s tests -v`，**27/27 通过**，其中默认 24 组、非默认 6 组主评估对照与非默认 18 组冷启动对照包含在 4 个 parity 测试方法内，不能把组数与测试方法数相加。
- 额外在修复前后执行上述非默认真实入口对照，确认从可重现差异变成 ID、条数、顺序完全相同；输出及输入已在本报告记录。缓存与导出回归仅写 TemporaryDirectory；没有重跑会覆盖项目产物的训练、评估、导出或制图命令，也没有输出覆盖率文件。
- 不将重构建中的 APK 体积、待同步文档数字或未完成原生 E2E 作为本轮代码缺陷；不推断未执行的原生验收结果。
