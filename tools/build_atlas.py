"""Builds the two atlases the point engine reads (js/engine.js).

assets/frames.webp  colour, 3 x 3 tiles of 768 x 432
assets/depth.webp   R = nearness (1 is closest to camera), G = point size mask

Tile order is SLOT in js/engine.js. Usage:
  python tools/build_atlas.py <folder with 0.png to 8.png> <depth-anything-v2-small.onnx>
Needs pillow, numpy and onnxruntime. Tile 5 (end card) and 8 (wordmark) are flat.
Model: Depth Anything V2 Small (Apache 2.0), onnx-community/depth-anything-v2-small.
"""
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

W, H = 768, 432
FLAT = {5, 8}
src, model = Path(sys.argv[1]), sys.argv[2]
out = Path(__file__).resolve().parent.parent / "assets"
net = ort.InferenceSession(model)


def nearness(img):
    x = np.asarray(img.resize((924, 518), Image.LANCZOS), np.float32) / 255
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    d = net.run(None, {net.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0].squeeze()
    lo, hi = np.percentile(d, [0.5, 99.5])
    d = (np.clip((d - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)
    # The median filter hardens object edges, so fewer points hang between near and far.
    return Image.fromarray(d).resize((W, H), Image.LANCZOS).filter(ImageFilter.MedianFilter(5))


colour, depth = Image.new("RGB", (W * 3, H * 3)), Image.new("RGB", (W * 3, H * 3))
for i in range(9):
    raw = Image.open(src / f"{i}.png")
    img = raw.convert("RGB").resize((W, H), Image.LANCZOS)
    near = Image.new("L", (W, H), 128) if i in FLAT else nearness(img)
    mask = raw.getchannel("A").resize((W, H)) if raw.mode == "RGBA" else Image.new("L", (W, H), 255)
    at = (i % 3 * W, i // 3 * H)
    colour.paste(img, at)
    depth.paste(Image.merge("RGB", (near, mask, Image.new("L", (W, H)))), at)
colour.save(out / "frames.webp", quality=88, method=6)
depth.save(out / "depth.webp", quality=90, method=6)
