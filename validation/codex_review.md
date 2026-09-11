> 本报告记录修复前的只读审阅。当前结论与关闭证据见 [修复后复核](review_followup.md) 和 [最终验收](review.md)。

## 严重问题 (CRITICAL)

未发现已证实的 CRITICAL 级问题。以下结论不包含尚未完成的 APK 真机验收。

## 中等问题 (MAJOR)

- [movie-rec-app/app/(tabs)/profile.tsx:44](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-app/app/(tabs)/profile.tsx:44>) **点击演示画像会直接覆盖用户评分，没有确认，也没有恢复入口。** `selectDemo()` 立即调用 `loadDemoProfile()`，存储层 `database.ts:249` 执行 `DELETE FROM ratings`。我用实际页面组件和 Store、替换数据库边界做了内存复现：原有 1 条评分，点击 `newUser` 后变成 0 条，确认弹窗调用次数为 **0**。界面把它描述为体验不同口味，未提示清空历史。修复方向：使用独立演示状态；或者明确提示替换范围，确认后执行，并允许恢复原画像。

- [movie-rec-app/src/components/WatchControls.tsx:60](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-app/src/components/WatchControls.tsx:60>) **已评分列表中的“取消收藏”实际删除评分。** 单项滑动按钮 `WatchRow.tsx:46` 和批量按钮都使用 `찜 취소`，意思是“取消收藏”；但 `WatchLibrary.tsx:54` 在 `rated` 分段调用 `unrate()`。复现同一影片同时有评分和收藏：操作后 **评分消失，收藏仍在**。这是会误导用户删除数据的文案与行为错配。修复方向：按分段分别使用“取消收藏”和“删除评分”，同步修改可访问性标签，并给批量删除评分提供确认或撤销。

- [movie-rec-app/src/recommender/explain.ts:36](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-app/src/recommender/explain.ts:36>) **推荐理由会把明确不喜欢的影片说成“给过高分的影片”。** `contributingTitle()` 从所有历史评分中选最大贡献，没有要求评分高于中性点，也没有要求贡献为正；零相似度也能成为解释依据。使用真实 800 部目录，将前 20 部全部评为 **1 星**，返回的 **20/20** 条推荐都出现“类似你给过高分的《쥬만지》”。贡献条形图的加权修复是正确的，但解释语义仍然错误。修复方向：高分理由必须有高分、正相似度和正贡献证据；没有正向证据时使用符合实际打分机制的其他解释。

- [movie-rec-pipeline/run_pipeline.py:274](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-pipeline/run_pipeline.py:274>) **已有切分缓存时，修改评估配置会被静默忽略。** `_load_split()` 只检查缓存文件是否存在，没有核对切分比例、评估用户上限、相关物品门槛或随机种子。内存修改配置为 `max_eval_users=1`、`test_ratio=0.4`、`min_test_interactions=999` 后，仍加载 **20,000 个用户，相关物品集合完全不变**。README 又明确允许“只改评估参数时运行 `--stage eval`”，因此使用者可能把旧实验当成新配置结果。修复方向：保存并校验缓存对应的配置和目录指纹；涉及切分变化时要求重新训练，用户抽样参数则重新应用。

- [movie-rec-pipeline/src/export/to_app_assets.py:176](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-pipeline/src/export/to_app_assets.py:176>) **两个可配置推荐参数没有导出，调整后会造成 Python 与 App 算法不一致。** 导出器遗漏 `mmr_pool_size` 和 `cf_neutral_rating`。App 在 `recommender/index.ts:42` 回退到候选池 200，在 `scorers.ts:23` 固定使用 `implicitThreshold - 0.5`。我将 Python 配置改为候选池 100、中性点 3.0，并在内存截获导出内容，两个参数均不存在。**当前默认配置恰好一致，24 组对照测试通过；问题发生在修改这些参数之后。** 修复方向：补齐导出、类型和加载校验，并加入非默认参数的跨语言对照。

## 轻微问题 (MINOR)

- [movie-rec-pipeline/make_figures.py:143](</Volumes/xxx的硬盘/硬盘/项目备份/0910/陈-0910-韩语APP-1500/movie-rec-pipeline/make_figures.py:143>) **冷启动图中接近的曲线不容易区分。** 四组算法都使用实线和实心圆，`fig4_cold_start.png` 在 `n=20、50` 附近，Hybrid 的蓝色标记覆盖了 ItemCF 的绿色标记。修复方向：使用不同形状或空心标记，配合不同线型。更新后的图 3 图例已经移到顶部，没有继续遮挡曲线。

## 我做的检查（说明你都看了什么文件、跑了什么命令）

- 全程只读，未修改项目文件，未启动 subagents。使用 `rg --files`、`rg -n`、`find`、`sed`、`nl -ba` 和 Python 文件遍历检查目录；复核了审稿过程中更新的代码与图表。
- 阅读了 `PLAN.md`、两个 README、`validation/review.md`、韩语提案书 DOCX 及生成脚本；检查了 App 全部路由、组件、推荐引擎、SQLite/Store、韩语文案、主题、测试和打包配置，以及离线管线的数据获取、筛选、特征、模型、评估、导出代码。
- 使用指定 **Node 22.23.2** 执行 `node scripts/test.cjs`：**38/38 通过**；执行 `tsc --noEmit --incremental false`：通过。
- 使用指定 **cc-tools Python** 执行 `test_evaluation.py`：**9/9 通过**；执行 `test_app_parity.py`：**24 组真实模型对照通过**，覆盖不同历史长度和 λ。
- 执行 `verify_assets.py`：**9615/9615 项通过**。完整解码扫描到的 **836 个图像文件**、解析 **529 个 JSON**，未发现损坏；逐张查看四张评估 PNG，以及 App 图标、启动和状态插图。800 张海报做了完整解码及结构检查，未逐部人工鉴定海报内容。
- 全量读取 MovieLens 四份原始 CSV 计算 MD5，均与数据集 README 相符，并读取数据样本。检查模型 NPZ 的形状和有限值；读取 **6,808,302 条训练记录**，核对 20,000 名评估用户的测试相关物品，训练与测试的 `(userId, movieId)` 交集为 **0**。
- 阅读三份结果 CSV，并扫描运行日志中的错误、重试和完成记录。最新日志已记录完整评估和导出完成；没有把历史抓取重试、正在构建的 APK、README 待更新数值或 PLAN 勾选状态列为缺陷。
- 对上述评分删除、错误解释、切分缓存和参数导出问题做了独立内存复现。没有重新运行会写文件的完整管线、缓存清理测试、覆盖率输出或 APK 构建；没有把组件测试当成真机 E2E。
- 提案书中的五篇算法与数据参考文献均能找到对应来源：[ItemCF 原文](https://ra.ethz.ch/cdstore/www10/papers/519/sdm2.html)、[Breese 等作者记录](https://heckerman.com/david/pubs-cf.htm)、[矩阵分解原文](https://gwern.net/doc/ai/tabular/2009-koren.pdf)、[MMR 作者记录](https://www.cs.cmu.edu/~jgc/publications.html)、[MovieLens 原文](https://files.grouplens.org/papers/harper-tiis2015.pdf)。未发现虚构文献。

## 认为没问题的部分（简要列）

- 指定复核的首次启动、λ 联动、搜索完整排名、加权贡献图、SQLite 恢复排序、Python 候选过滤和空推荐计零，当前实现与回归检查吻合。
- 数据和模型是真实产物，未发现训练测试评分直接重叠、模型 NaN 或资源 ID 错位。
- SQLite 参数绑定、事务、串行写入及失败后不发布错误内存状态的处理成立。
- **Hybrid 在热用户准确率上没有打过 ItemCF**，当前结果确实如此，文档也承认这一点；没有发现把它包装成全面最优的依据。
- App 的离线资源和本地持久化结构符合交付范围，无需补账号系统或后台。