# make_figures.py
"""由 `results/` 下的评估结果生成四张图，输出 PNG/PDF 到 `figures/`。

- 图 1 四组配置的 Precision / Recall / NDCG@10 对比
- 图 2 NDCG 随截断位置 K 的变化
- 图 3 MMR 的 λ 在准确性与覆盖率之间的权衡
- 图 4 冷启动：NDCG@10 随可见历史长度的变化

用法::

    python make_figures.py
"""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from src.config import load_config

PALETTE = {
    "Hybrid": "#0F4D92",
    "ItemCF": "#2E7D32",
    "SVD": "#8BCF8B",
    "Popularity": "#B64342",
}
ORDER = ("Popularity", "SVD", "ItemCF", "Hybrid")
DPI = 300

plt.rcParams.update({
    "font.family": ["Arial Unicode MS", "Hiragino Sans GB", "STHeiti", "Arial", "DejaVu Sans"],
    "axes.unicode_minus": False,
    "font.size": 16,
    "axes.spines.right": False,
    "axes.spines.top": False,
    "axes.linewidth": 2.0,
    "legend.frameon": False,
    "svg.fonttype": "none",
    "pdf.fonttype": 42,
})


def _save(figure: plt.Figure, path: Path) -> None:
    figure.tight_layout(pad=2)
    for suffix in (".png", ".pdf"):
        output = path.with_suffix(suffix)
        figure.savefig(output, dpi=DPI, bbox_inches="tight")
        print(f"  {output.name}")
    plt.close(figure)


def figure_config_comparison(evaluation: pd.DataFrame, out_dir: Path) -> None:
    """图 1：四组配置在 K=10 上的三项准确性指标。"""
    table = evaluation[evaluation["k"] == 10].set_index("configuration")
    metrics = [("precision", "Precision@10"), ("recall", "Recall@10"), ("ndcg", "NDCG@10")]
    x = np.arange(len(metrics))
    width = 0.2

    figure, axis = plt.subplots(figsize=(11, 6))
    for offset, name in enumerate(ORDER):
        values = [table.loc[name, column] for column, _ in metrics]
        bars = axis.bar(
            x + (offset - 1.5) * width, values, width,
            label=name, color=PALETTE[name], edgecolor="black", linewidth=1.5,
        )
        for bar, value in zip(bars, values):
            axis.text(
                bar.get_x() + bar.get_width() / 2, value + 0.004, f"{value:.3f}",
                ha="center", va="bottom", fontsize=11,
            )

    axis.set_xticks(x)
    axis.set_xticklabels([label for _, label in metrics])
    axis.set_ylabel("指标值")
    axis.set_ylim(0, table[["precision", "recall", "ndcg"]].to_numpy().max() * 1.28)
    axis.legend(loc="upper center", bbox_to_anchor=(0.5, 1.13), ncol=4)
    _save(figure, out_dir / "fig1_config_comparison.png")


def figure_ndcg_vs_k(evaluation: pd.DataFrame, out_dir: Path) -> None:
    """图 2：NDCG 随截断位置的变化。"""
    figure, axis = plt.subplots(figsize=(9, 6))
    for name in ORDER:
        subset = evaluation[evaluation["configuration"] == name].sort_values("k")
        axis.plot(
            subset["k"], subset["ndcg"], marker="o", markersize=8, linewidth=2.5,
            label=name, color=PALETTE[name], markeredgecolor="black", markeredgewidth=1.2,
        )
    axis.set_xlabel("截断位置 K")
    axis.set_ylabel("NDCG@K")
    axis.set_xticks(sorted(evaluation["k"].unique()))
    axis.legend(loc="upper left")
    axis.grid(axis="y", alpha=0.25, linewidth=1)
    _save(figure, out_dir / "fig2_ndcg_vs_k.png")


def figure_mmr_tradeoff(sweep: pd.DataFrame, out_dir: Path, default_lambda: float) -> None:
    """图 3：MMR 的 λ 在 NDCG 与覆盖率之间的权衡。"""
    sweep = sweep.sort_values("lambda")
    figure, left = plt.subplots(figsize=(9.5, 6))
    right = left.twinx()
    right.spines["top"].set_visible(False)

    line_ndcg = left.plot(
        sweep["lambda"], sweep["ndcg"], marker="o", markersize=8, linewidth=2.5,
        color=PALETTE["Hybrid"], markeredgecolor="black", markeredgewidth=1.2,
        label="NDCG@10",
    )
    line_cov = right.plot(
        sweep["lambda"], sweep["coverage"], marker="s", markersize=8, linewidth=2.5,
        color=PALETTE["Popularity"], markeredgecolor="black", markeredgewidth=1.2,
        linestyle="--", label="Coverage",
    )

    left.set_xlabel("MMR 权衡系数 λ")
    left.set_ylabel("NDCG@10", color=PALETTE["Hybrid"])
    right.set_ylabel("Coverage", color=PALETTE["Popularity"])
    left.tick_params(axis="y", colors=PALETTE["Hybrid"])
    right.tick_params(axis="y", colors=PALETTE["Popularity"])

    left.axvline(default_lambda, color="#666666", linewidth=1.5, linestyle=":")
    left.text(
        default_lambda, left.get_ylim()[0], "  默认取值",
        va="bottom", ha="left", fontsize=12, color="#666666",
    )

    handles = line_ndcg + line_cov
    left.legend(
        handles, [handle.get_label() for handle in handles],
        loc="upper center", bbox_to_anchor=(0.5, 1.13), ncol=2,
    )
    _save(figure, out_dir / "fig3_mmr_tradeoff.png")


def figure_cold_start(cold: pd.DataFrame, out_dir: Path) -> None:
    """图 4：冷启动阶段各配置的表现。"""
    figure, axis = plt.subplots(figsize=(9.5, 6))
    styles = {
        "Popularity": {"marker": "s", "linestyle": ":", "markersize": 7},
        "SVD": {"marker": "^", "linestyle": "-.", "markersize": 8},
        "ItemCF": {"marker": "D", "linestyle": "--", "markersize": 10,
                   "markerfacecolor": "none"},
        "Hybrid": {"marker": "o", "linestyle": "-", "markersize": 5.5},
    }
    for name in ORDER:
        subset = cold[cold["configuration"] == name].sort_values("history_size")
        axis.plot(
            subset["history_size"], subset["ndcg"], **styles[name],
            linewidth=2.5, label=name, color=PALETTE[name],
            markeredgecolor="black", markeredgewidth=1.2,
        )
    axis.set_xlabel("可见历史长度 n（用户已评分数）")
    axis.set_ylabel("NDCG@10")
    axis.set_xscale("symlog", linthresh=1)
    axis.set_xticks(sorted(cold["history_size"].unique()))
    axis.get_xaxis().set_major_formatter(plt.ScalarFormatter())
    axis.legend(loc="upper left")
    axis.grid(axis="y", alpha=0.25, linewidth=1)
    _save(figure, out_dir / "fig4_cold_start.png")


def main() -> int:
    config = load_config()
    results_dir = Path(config["paths"]["results_dir"])
    out_dir = Path(config["paths"]["figures_dir"])
    out_dir.mkdir(parents=True, exist_ok=True)

    print("生成图表：")
    figure_config_comparison(pd.read_csv(results_dir / "evaluation.csv"), out_dir)
    figure_ndcg_vs_k(pd.read_csv(results_dir / "evaluation.csv"), out_dir)
    figure_mmr_tradeoff(
        pd.read_csv(results_dir / "lambda_sweep.csv"), out_dir,
        float(config["recommender"]["mmr_lambda"]),
    )
    figure_cold_start(pd.read_csv(results_dir / "cold_start.csv"), out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
