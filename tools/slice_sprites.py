#!/usr/bin/env python3
"""
Taskbar RPG — AI Sprite Sheet Slicer & PixiJS v8 Texture Atlas Exporter

Automatically removes background (via `rembg` or optional chroma key),
slices an AI-generated sprite sheet into uniform pixel-art frames (NEAREST),
bottom-centers sprites so feet align cleanly on the Windows Taskbar, and exports
both `.png` and PixiJS-compatible `.json` Texture Atlas files.

Examples:
  # Slice a 4x3 AI Hero sheet (32x32 output) with AI background removal:
  python tools/slice_sprites.py input_hero.png --name hero --cols 4 --rows 3 \
      --animations idle,run,attack --cell-size 32 --out-dir assets/sprites

  # Slice a 4x3 Monster sheet without rembg (already transparent PNG):
  python tools/slice_sprites.py input_monsters.png --name monsters --cols 4 --rows 3 \
      --animations slime,goblin,skeleton --cell-size 32 --no-rembg --out-dir assets/sprites
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from PIL import Image


def remove_background_rembg(image: Image.Image) -> Image.Image:
    """Remove background using rembg while keeping RGBA output."""
    try:
        from rembg import remove  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "Thư viện `rembg` chưa được cài đặt. Cài bằng: pip install -r tools/requirements.txt "
            "(hoặc dùng cờ --no-rembg nếu ảnh đã có nền trong suốt)."
        ) from exc

    buf = io.BytesIO()
    image.convert("RGBA").save(buf, format="PNG")
    output_bytes = remove(buf.getvalue())
    return Image.open(io.BytesIO(output_bytes)).convert("RGBA")


def remove_solid_bg_color(
    image: Image.Image, hex_color: str, tolerance: int = 24
) -> Image.Image:
    """Fallback solid-background color keying for flat AI sheets."""
    rgba = image.convert("RGBA")
    hex_clean = hex_color.lstrip("#")
    tr = int(hex_clean[0:2], 16)
    tg = int(hex_clean[2:4], 16)
    tb = int(hex_clean[4:6], 16)

    pixels = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = pixels[x, y]
            if (
                abs(r - tr) <= tolerance
                and abs(g - tg) <= tolerance
                and abs(b - tb) <= tolerance
            ):
                pixels[x, y] = (0, 0, 0, 0)
    return rgba


def normalize_frame(
    crop: Image.Image,
    cell_size: int,
    alpha_threshold: int = 16,
    bottom_align: bool = True,
    padding: int = 2,
) -> Optional[Image.Image]:
    """
    Trim transparent borders, scale with NEAREST (preserving sharp pixel art),
    and place centered (bottom-aligned by default) inside a `cell_size x cell_size` cell.
    """
    rgba = crop.convert("RGBA")
    # Clean faint alpha noise left over by AI background removal
    alpha = rgba.getchannel("A").point(lambda a: 255 if a >= alpha_threshold else 0)
    rgba.putalpha(alpha)

    bbox = rgba.getbbox()
    if bbox is None:
        return None

    trimmed = rgba.crop(bbox)
    tw, th = trimmed.size
    max_dim = max(1, cell_size - padding * 2)

    scale = min(max_dim / tw, max_dim / th)
    new_w = max(1, int(round(tw * scale)))
    new_h = max(1, int(round(th * scale)))
    resized = trimmed.resize((new_w, new_h), Image.Resampling.NEAREST)

    cell = Image.new("RGBA", (cell_size, cell_size), (0, 0, 0, 0))
    offset_x = (cell_size - new_w) // 2
    if bottom_align:
        offset_y = cell_size - new_h - padding
    else:
        offset_y = (cell_size - new_h) // 2

    cell.paste(resized, (offset_x, max(0, offset_y)), resized)
    return cell


def slice_and_pack(
    input_path: Path,
    name: str,
    cols: int,
    rows: int,
    cell_size: int,
    out_dir: Path,
    animations: List[str],
    use_rembg: bool,
    bg_color: Optional[str],
    bg_tolerance: int,
    skip_empty: bool,
    center_vertical: bool,
) -> Tuple[Path, Path]:
    img = Image.open(input_path).convert("RGBA")

    if use_rembg:
        print(f"[rembg] Removing background from {input_path.name}...")
        img = remove_background_rembg(img)
    elif bg_color:
        print(f"[chroma] Keying background color {bg_color} (tolerance={bg_tolerance})...")
        img = remove_solid_bg_color(img, bg_color, bg_tolerance)

    src_w, src_h = img.size
    tile_w = src_w / cols
    tile_h = src_h / rows

    packed_frames: List[Tuple[str, Image.Image]] = []
    anim_map: Dict[str, List[str]] = {}

    for r in range(rows):
        row_label = animations[r] if r < len(animations) else f"row{r}"
        row_frame_names: List[str] = []

        for c in range(cols):
            left = int(round(c * tile_w))
            top = int(round(r * tile_h))
            right = int(round((c + 1) * tile_w))
            bottom = int(round((r + 1) * tile_h))
            crop = img.crop((left, top, right, bottom))

            normalized = normalize_frame(
                crop,
                cell_size=cell_size,
                bottom_align=not center_vertical,
            )
            if normalized is None:
                if skip_empty:
                    continue
                normalized = Image.new("RGBA", (cell_size, cell_size), (0, 0, 0, 0))

            frame_name = f"{name}_{row_label}_{c}" if animations else f"{name}_{r}_{c}"
            packed_frames.append((frame_name, normalized))
            row_frame_names.append(frame_name)

        if animations and row_frame_names:
            anim_map[row_label] = row_frame_names

    if not packed_frames:
        raise RuntimeError("Không tìm thấy frame hợp lệ nào sau khi cắt ảnh.")

    out_cols = min(cols, len(packed_frames))
    out_rows = (len(packed_frames) + out_cols - 1) // out_cols
    sheet_w = out_cols * cell_size
    sheet_h = out_rows * cell_size
    sheet = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))

    frames_json: Dict[str, dict] = {}
    for idx, (frame_name, frame_img) in enumerate(packed_frames):
        col = idx % out_cols
        row = idx // out_cols
        x = col * cell_size
        y = row * cell_size
        sheet.paste(frame_img, (x, y))
        frames_json[frame_name] = {
            "frame": {"x": x, "y": y, "w": cell_size, "h": cell_size},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": cell_size, "h": cell_size},
            "sourceSize": {"w": cell_size, "h": cell_size},
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    png_out = out_dir / f"{name}.png"
    json_out = out_dir / f"{name}.json"

    sheet.save(png_out, "PNG")

    atlas_payload = {
        "frames": frames_json,
        "animations": anim_map,
        "meta": {
            "app": "TaskbarRPG slice_sprites.py",
            "version": "1.0",
            "image": png_out.name,
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "1",
        },
    }
    json_out.write_text(json.dumps(atlas_payload, indent=2), encoding="utf-8")
    return png_out, json_out


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Remove background, slice AI sprite sheets, and export PixiJS v8 Texture Atlases."
    )
    parser.add_argument("input", type=Path, help="Path to source AI sprite sheet image")
    parser.add_argument("--name", required=True, help="Output atlas base name (e.g. hero, monsters, items)")
    parser.add_argument("--cols", type=int, default=4, help="Number of columns in the sprite grid (default: 4)")
    parser.add_argument("--rows", type=int, default=3, help="Number of rows in the sprite grid (default: 3)")
    parser.add_argument(
        "--cell-size",
        type=int,
        default=32,
        choices=[16, 24, 32, 48, 64],
        help="Target square pixel-art frame size (default: 32)",
    )
    parser.add_argument(
        "--animations",
        type=str,
        default="",
        help="Comma-separated row animation names (e.g. idle,run,attack or slime,goblin,skeleton)",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("assets/sprites"),
        help="Output directory for .png and .json atlas (default: assets/sprites)",
    )
    parser.add_argument(
        "--no-rembg",
        action="store_true",
        help="Skip rembg AI background removal (use when image already has transparency)",
    )
    parser.add_argument(
        "--bg-color",
        type=str,
        default=None,
        help="Optional hex color to key out when --no-rembg is set (e.g. #ff00ff or #ffffff)",
    )
    parser.add_argument(
        "--bg-tolerance",
        type=int,
        default=24,
        help="Color key tolerance 0-255 when using --bg-color (default: 24)",
    )
    parser.add_argument(
        "--skip-empty",
        action="store_true",
        help="Skip completely empty cells instead of writing blank frames",
    )
    parser.add_argument(
        "--center-vertical",
        action="store_true",
        help="Center vertically instead of bottom-aligning feet (recommended for item icons)",
    )
    return parser


def main() -> int:
    parser = build_arg_parser()
    args = parser.parse_args()

    if not args.input.exists():
        print(f"Error: Input file not found: {args.input}", file=sys.stderr)
        return 1

    anims = [a.strip() for a in args.animations.split(",") if a.strip()]

    try:
        png_out, json_out = slice_and_pack(
            input_path=args.input,
            name=args.name,
            cols=args.cols,
            rows=args.rows,
            cell_size=args.cell_size,
            out_dir=args.out_dir,
            animations=anims,
            use_rembg=not args.no_rembg,
            bg_color=args.bg_color,
            bg_tolerance=args.bg_tolerance,
            skip_empty=args.skip_empty,
            center_vertical=args.center_vertical,
        )
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    print(f"Exported PixiJS Texture Atlas:\n  PNG : {png_out}\n  JSON: {json_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
