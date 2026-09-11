<!-- movie-rec-pipeline/README.md -->

# 韩语电影推荐：离线数据管线

本项目把 MovieLens 评分、Wikidata 演职员信息、韩语维基百科简介与海报整理为 800 部电影的离线目录，训练推荐模型并导出给 [React Native App](../movie-rec-app/README.md)。App 运行时使用随包数据与设备内 SQLite，无需请求本管线或远程推荐服务。

## 环境与运行

使用 Python 3.12。下列命令均在 `movie-rec-pipeline/` 中执行；`config.yaml` 内的相对路径由配置加载器按本目录解析。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
python run_pipeline.py --stage data,train,eval,export
python verify_assets.py
MPLBACKEND=Agg python make_figures.py
```

已有定稿目录、原始评分与海报时，可校验并复用数据缓存，重跑训练、评估和导出：

```bash
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
python run_pipeline.py --stage data,train,eval,export --reuse-data
```

`--reuse-data` 会检查目录数量与 ID 唯一性，逐张解码海报并核对尺寸及筛选规则，再沿用定稿选片；更新选片条件或元数据时运行普通 `data` 阶段。普通 `data` 会复用已命中的维基响应及海报，但可能重新下载之前被淘汰清理的候选图。BLAS 线程数设为 1 可以避免小矩阵计算中多线程开销。

阶段也可单独执行：

```bash
python run_pipeline.py --stage data
python run_pipeline.py --stage train,eval
python run_pipeline.py --stage export
```

`data` 下载数据集并抓取元数据，首次运行需要联网；其余阶段读取本地目录与缓存。训练阶段会重新生成时间切分，Parquet 读写依赖已列入 `requirements.txt` 的 `pyarrow`。仅更改评估人数、相关物品下限或评估抽样随机种子时，可运行 `--stage eval`，程序会重新建立评估用户集合。更改时间切分比例、数据目录、模型或特征参数后，必须依次重跑 `train,eval,export`，随后重新构建 App。缓存通过配置、genre 维度顺序、目录、原始评分和训练产物的 SHA-256 绑定来源；缺少 metadata 或校验不一致时明确要求重训，不会静默使用旧模型。

当前数据、模型、评估 CSV 和导出资源已经保留。已有 App 使用者只需安装 App，无需准备 Python 或重新训练。

## 数据来源与选片

评分与类型来自 [MovieLens 32M 数据集说明](../data/ml-32m/README.txt)，电影关联使用其 `links.csv` 中的 IMDb ID。Wikidata 提供韩语标题、韩语条目名、导演和演员；韩语维基百科提供导语与页面首图。代码实现的抓取路径是维基链路，不需要 TMDB API Key；`config.yaml` 中预留的 `tmdb_token` 目前没有对应客户端。

候选池按评分数量降序选取 Top-5000，至少有 500 条评分，再筛选出韩语标题、至少 40 字简介与可用竖版海报齐全的影片。最终目标 800 部，不足时允许降至 500 部。海报宽度至少 240px，宽高比在 0.48–0.82 之间；无有效类型的影片不进入目录。导出目录共有 800 部、18 个类型，年份为 1921–2022。演员在 Wikidata 中没有主演排序，因此 App 使用 `출연진`（出演）标题。

抓取器使用缓存、限流和重试，配置集中在 `config.yaml`。电影海报与各来源条目的许可不应混为一谈；项目保留数据来源署名，具体使用条件应查阅随数据集附带的说明及相应维基来源页。App 内的署名字符串位于 `assets/data/stats.json`。

## 四路打分与 MMR

`src/models/` 中实现训练与 Python 推理参照，`src/features/` 中生成内容特征。物品行顺序统一为升序 MovieLens ID，所有物品向量使用 `float32`。

| 分项 | 实现与默认参数 |
| --- | --- |
| ItemCF | 评分 ≥4.0 为正反馈；IUF 加权共现除以物品正反馈人数几何平均；共现至少 5 次，每片保留 50 个邻居 |
| SVD | 先减全局均分和收缩物品偏置，再对稀疏残差矩阵做 32 维截断 SVD；偏置收缩强度为 25 |
| Content | 64 维：18 维类型、8 维年代、20 维高频演职员、18 维韩语简介字符 TF-IDF 降维；拼接后 L2 归一化 |
| Popularity | 贝叶斯平均评分，先验强度取目录中有训练评分物品的训练评分数量中位数，最后 min-max 归一化 |

ItemCF 用相似邻居的有符号评分贡献累加进行 Top-N 排序：

```text
CF(i) = Σ_j sim(j, i) × (rating(j) - 3.5)
```

这里只遍历已评分物品的 Top-50 邻居，不除以相似度总和。高于 3.5 的评分提高相似片得分，低于中性点的评分降低得分。

SVD 仅导出物品参数。新用户隐向量通过已有评分 fold-in 得到，不重新训练矩阵：

```text
Q = V × sqrt(Σ)
p_u = Σ_i (rating(i) - μ - b_i) × Q[i] / max(1, n)
SVD(i) = μ + b_i + p_u · Q[i]
```

内容画像为 `Σ_i (rating(i) - μ) × contentVec[i]`，归一化后与每个电影向量求余弦相似度。四路得分各自 min-max 到 `[0, 1]`，常量分项变为零，再按评分条数 `n` 混合：

```text
t = min(n / 20, 1)
raw = (0.40t, 0.25t, 0.20t + 0.05, 0.60(1-t) + 0.05)
(α, β, γ, δ) = raw / sum(raw)
score = α×CF + β×SVD + γ×Content + δ×Popularity
```

无评分时内容画像为零，推荐主要由热度支持；随着评分增多，CF、SVD 与内容权重增加。达到 20 条评分后的权重约为 42.11%、26.32%、26.32%、5.26%。

先从候选中移除已交互物品，再取混合分 Top-200；候选不足时按实际数量返回，同分按目录顺序排列，与 TS 保持一致。使用 MMR 贪心选出推荐列表：

```text
MMR(i) = λ×score(i) - (1-λ)×max_selected sim(i, j)
```

这里的冗余相似度取邻居表两方向相似度的较大值；不在邻居表中的物品对为零。默认 `λ=0.75`，越低越偏向减少相似影片重复，`λ=1` 等价于不做 MMR 重排。

## 评估协议与结果

评估在固定的 800 部目录内进行。每位用户按时间排序，最后 20% 交互留作测试；测试评分 ≥4.0 为相关物品，至少有 5 个相关测试物品的用户才参与指标计算。最多抽取 20,000 位用户，随机种子为 42。推荐时排除该用户训练期已交互影片，使用完整目录作为候选，不做负样本抽样。

Precision@K 是命中数除以 K；Recall@K 是命中数除以测试相关物品数；NDCG@K 按排序位置折损并归一化。准确性在固定评估用户集合上平均，空推荐用户计零。Coverage 为所有评估用户推荐列表并集占目录的比例；Novelty 先对每位有推荐的用户计算训练集物品交互概率 `p(i)` 的平均 `-log2(p(i))`，再按这些用户平均，单位为 bit；全部为空时取零。

下表直接摘自 [results/evaluation.csv](results/evaluation.csv)，保留 5 位小数。最终主评估有 16 行、λ 扫描有 7 行、冷启动有 28 行，每行均为 20,000 位评估用户。四种配置为三个单模型基线与完整 Hybrid，不是逐项去除所有组件的完整消融实验。

| 配置 | Precision@10 | Recall@10 | NDCG@10 | Coverage@10 | Novelty@10 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Popularity | 0.06388 | 0.06481 | 0.08108 | 0.12250 | 8.09352 |
| ItemCF | 0.14475 | 0.15243 | 0.18002 | 0.89000 | 7.81603 |
| SVD | 0.12454 | 0.12824 | 0.15929 | 0.39500 | 8.48599 |
| Hybrid | 0.13968 | 0.14745 | 0.17585 | 0.73250 | 8.22115 |

完整历史上 ItemCF 的 NDCG@10 高于 Hybrid；K=50 时也有相同趋势（0.28647 对 0.26284）。当前结果不支持“混合始终比单模型更准确”的结论。Hybrid 的价值在于稀疏历史时的兜底、统一解释与可调的重排取舍。

### 冷启动

[results/cold_start.csv](results/cold_start.csv) 固定已训练的物品模型，只把评估用户的可见历史截断为最早的 `n` 条，同时只排除这些可见物品。该实验模拟信息稀疏，不是对完全独立的新用户重新采样训练；测试目标仍来自原来的时间留出集。

| 可见历史 n | Popularity NDCG@10 | ItemCF NDCG@10 | SVD NDCG@10 | Hybrid NDCG@10 |
| --- | ---: | ---: | ---: | ---: |
| 0 | 0.04270 | 0.02278 | 0.04313 | 0.04343 |
| 1 | 0.04545 | 0.04278 | 0.04683 | 0.04632 |
| 3 | 0.04780 | 0.05487 | 0.05351 | 0.05308 |
| 5 | 0.04971 | 0.06120 | 0.05610 | 0.05849 |
| 10 | 0.05302 | 0.07244 | 0.06660 | 0.07158 |
| 20 | 0.05860 | 0.09185 | 0.08464 | 0.09161 |
| 50 | 0.06893 | 0.13627 | 0.12630 | 0.13698 |

无历史时 ItemCF 全部打分相同，固定按 MovieLens ID 升序打破并列；SVD 仍可使用全局均分与物品偏置。Hybrid 在 `n=0` 明显优于没有个性化信号的 ItemCF，在部分其他历史长度上仍低于单模型。这里固定模型保留了评估用户的完整训练期交互，不能将结果解释为完全移除这些用户后训练的独立新用户实验。

### MMR 消融与 λ 扫描

[results/lambda_sweep.csv](results/lambda_sweep.csv) 保持混合打分与 Top-200 候选池不变，只改变 λ。`λ=1.0` 是去掉重排的参照组。

| λ | NDCG@10 | Coverage@10 | Novelty@10 |
| --- | ---: | ---: | ---: |
| 1.00 | 0.17635 | 0.65875 | 8.12849 |
| 0.95 | 0.17635 | 0.66500 | 8.14238 |
| 0.85 | 0.17631 | 0.68375 | 8.17533 |
| 0.75 | 0.17585 | 0.73250 | 8.22115 |
| 0.70 | 0.17535 | 0.74625 | 8.25064 |
| 0.60 | 0.17366 | 0.80125 | 8.32944 |
| 0.50 | 0.17087 | 0.87500 | 8.45269 |

从 λ=1.0 调到 0.5，覆盖率从 65.875% 增至 87.5%，增加 21.625 个百分点（相对增加 32.83%）；NDCG@10 从 0.17635 降至 0.17087，相对下降 3.11%。默认 λ=0.75 相比 λ=1.0，覆盖率增加 7.375 个百分点（相对增加 11.20%），NDCG 相对下降约 0.28%。两条不同量纲曲线在双轴图中的视觉交点不代表数学最优值。

本评估未提供置信区间或显著性检验；目录先按完整 MovieLens 评分数量与维基覆盖情况筛选，因此结论只适用于该目录，不能直接推广到全部电影或一般用户总体。

## 产物与代码位置

| 路径 | 内容 |
| --- | --- |
| `config.yaml` | 数据路径、限流、选片、模型及评估参数 |
| `src/data/` | 数据下载、选片、维基抓取、海报检查与类型映射 |
| `src/features/` | 64 维内容向量 |
| `src/models/` | ItemCF、SVD、Popularity、Hybrid 与模型持久化 |
| `src/evaluation/` | 时间切分、指标、主评估、冷启动和 λ 扫描 |
| `src/export/` | App 静态资源与海报映射导出 |
| `cache/catalog.json` | 定稿电影目录 |
| `cache/models.npz`、`cache/model_labels.json` | 物品模型与特征标签 |
| `cache/train.parquet`、`cache/split.npz` | 训练交互与留出测试集合 |
| `results/` | 三份评估 CSV，重新评估会覆盖更新 |
| `figures/` | 四组 PNG/PDF：配置对比、NDCG–K、MMR 取舍、冷启动曲线 |
| `tests/` | Python 回归与真实目录跨语言测试，使用标准库 unittest |

App 导出共有五份 JSON：`movies.json`、`neighbors.json`、`svd_factors.json`、`content_vectors.json`、`stats.json`，另生成 `src/data/posterMap.ts`。`stats.json` 完整导出 `mmrPoolSize`（默认 200）和 `cfNeutralRating`（默认 3.5），App 不再依赖隐式回退参数。当前 JSON 合计 1,798,037 bytes，约 1.71 MiB；800 张海报合计 52,264,023 bytes，约 49.84 MiB。`verify_assets.py` 检查目录行一致性、韩语简介、海报完整性、数值维度、有限性与邻居有效性，最终 9615/9615 项通过；它是资源校验，不等于训练算法的单元测试或 Android E2E 测试。

## 自动化验证

在 App 目录先运行 `nvm use`、`npm ci`，确保 Node 与 TypeScript 已安装；然后回到管线目录执行：

```bash
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
python -m unittest discover -s tests -v
```

当前 27 个测试全部通过。跨语言回归调用真实 TS 引擎，直接与生产主评估入口比较 800 部目录上的 30 组输入，其中 24 组使用默认参数：历史长度为 `0/1/3/5/20/50/600/616`，各自使用 `λ=0.5/0.75/1.0`；检查 Top20 顺序一致及分项误差不超过 `1e-4`，容差对应 JSON 五位小数量化。另 6 组使用非默认候选池和 CF 中性点；还对实际 cold-start 入口进行 18 组非默认参数/历史长度对照。4 组缺失或非法参数必须被 App 拒绝。候选池始终遵守配置容量，容量小于请求条数时返回较短列表，三套 Python 评估与 App 口径一致。其余测试覆盖训练/切分缓存指纹与配置变更、历史排除、稳定并列顺序、空候选、空推荐用户计零、手算指标及损坏海报缓存。测试运行器使用标准库 `unittest`，没有额外测试包依赖。

需要指定 Node 可设置 `NODE_BINARY=/path/to/node`；仅运行 Python 评估回归可使用 `python -m unittest discover -s tests -p 'test_evaluation.py' -v`。完整运行证据保存在 `logs/final_pipeline.log`、`logs/final_tests.log`、`logs/final_assets.log` 与 `logs/final_figures.log`。

`make_figures.py` 直接读取三份 CSV；图表中文字体可用性由本机字体决定。项目交付与设备运行的最新实测记录见根目录 [PLAN.md](../PLAN.md)。
