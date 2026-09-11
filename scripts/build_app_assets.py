# scripts/build_app_assets.py
"""把 Gemini 生成的图标原图裁切成 Expo 需要的三份资产。

Gemini 输出的标记通常不居中、留白比例也不固定，这类几何调整用像素运算处理
比反复重试生成更可靠。本脚本按非背景像素的包围盒裁出标记，再按目标占比
居中贴到画布上。

产出：
- `icon.png`                  1024x1024，暖白底，标记占 62%
- `adaptive-icon.png`         1024x1024，透明底，标记占 66%（Android 安全区）
- `splash-icon.png`           1024x1024，暖白底，标记占 40%

用法::

    python scripts/build_app_assets.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT_ROOT = Path(__file__).resolve().parent.parent
IMAGES_DIR = PROJECT_ROOT / "movie-rec-app" / "assets" / "images"
APP_ASSETS_DIR = PROJECT_ROOT / "movie-rec-app" / "assets"

SOURCE_NAME = "icon_source.png"
CANVAS = 1024
GROUND = (250, 247, 242)
MARK_THRESHOLD = 120     # 通道差之和；低于此值视为纸纹或底色


def ink_mask(image: Image.Image) -> np.ndarray:
    """墨色像素的布尔掩膜。

    源图带纸纹，纹理与底色的通道差只有个位数，而墨绿与琥珀远高于此，
    因此用一个较高的阈值把纹理留在背景里。
    """
    pixels = np.asarray(image.convert("RGB")).astype(int)
    distance = np.abs(pixels - np.array(GROUND)).sum(axis=2)
    return distance > MARK_THRESHOLD


def mark_bounding_box(mask: np.ndarray) -> tuple[int, int, int, int]:
    """返回墨色像素的包围盒。"""
    rows, columns = np.nonzero(mask)
    if rows.size == 0:
        raise ValueError("未找到墨色像素，检查源图或阈值")
    return int(columns.min()), int(rows.min()), int(columns.max()) + 1, int(rows.max()) + 1


def compose(
    source: Image.Image,
    mask: np.ndarray,
    box: tuple[int, int, int, int],
    scale: float,
    transparent: bool,
) -> Image.Image:
    """把标记按 `scale` 占比居中合成到方形画布上。

    只搬运墨色像素：掩膜作为 alpha 通道，纸纹留在原图里不带过去，
    避免在纯色画布上出现一块纹理补丁。
    """
    rgba = source.convert("RGBA")
    alpha = Image.fromarray((mask * 255).astype("uint8"), mode="L")
    rgba.putalpha(alpha)

    mark = rgba.crop(box)
    ratio = (CANVAS * scale) / max(mark.size)
    mark = mark.resize(
        (max(1, round(mark.width * ratio)), max(1, round(mark.height * ratio))),
        Image.LANCZOS,
    )

    ground = (0, 0, 0, 0) if transparent else (*GROUND, 255)
    canvas = Image.new("RGBA", (CANVAS, CANVAS), ground)
    canvas.paste(mark, ((CANVAS - mark.width) // 2, (CANVAS - mark.height) // 2), mark)
    return canvas


def main() -> int:
    source_path = IMAGES_DIR / SOURCE_NAME
    if not source_path.exists():
        print(f"缺少源图 {source_path}")
        return 1

    source = Image.open(source_path)
    mask = ink_mask(source)
    box = mark_bounding_box(mask)
    print(f"标记包围盒 {box}，源图 {source.size}，墨色像素 {int(mask.sum())}")

    outputs = (
        ("icon.png", 0.62, False),
        ("adaptive-icon.png", 0.66, True),
        ("splash-icon.png", 0.40, False),
    )
    for name, scale, transparent in outputs:
        composed = compose(source, mask, box, scale, transparent)
        path = APP_ASSETS_DIR / name
        composed.save(path)
        print(f"  {name}  {composed.size}  透明底={transparent}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
