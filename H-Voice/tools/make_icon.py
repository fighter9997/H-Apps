"""Draws the H! Voice icon (same colours as H! Plainsy): a white microphone
with sound waves on the H! indigo-to-violet gradient.
Run: python3 tools/make_icon.py app/src-tauri/icons/source.png
then: npx tauri icon app/src-tauri/icons/source.png"""
import sys
from PIL import Image, ImageDraw, ImageFilter

S = 1024
SS = 4  # supersample for smooth edges
W = S * SS


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def main(out):
    top, bottom = (0x5B, 0x67, 0xE8), (0x7B, 0x4F, 0xE0)
    bg = Image.new("RGB", (W, W))
    px = bg.load()
    for y in range(W):
        for x in range(0, W):
            t = (x * 0.35 + y * 0.65) / W
            px[x, y] = lerp(top, bottom, t)
    # rounded square with a margin, like other desktop app icons
    mask = Image.new("L", (W, W), 0)
    m = int(W * 0.06)
    ImageDraw.Draw(mask).rounded_rectangle([m, m, W - m, W - m], radius=int(W * 0.2), fill=255)

    fg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(fg)
    white = (255, 255, 255, 255)
    cx = W // 2
    # microphone head
    mw, mh = int(W * 0.17), int(W * 0.34)
    mt = int(W * 0.22)
    d.rounded_rectangle([cx - mw // 2, mt, cx + mw // 2, mt + mh], radius=mw // 2, fill=white)
    # holder arc
    lw = int(W * 0.035)
    aw = int(W * 0.29)
    d.arc([cx - aw // 2, mt + int(mh * 0.35), cx + aw // 2, mt + mh + int(W * 0.09)], 0, 180, fill=white, width=lw)
    # stem and base
    stem_top = mt + mh + int(W * 0.09)
    d.rectangle([cx - lw // 2, stem_top - lw, cx + lw // 2, stem_top + int(W * 0.08)], fill=white)
    bw = int(W * 0.2)
    d.rounded_rectangle([cx - bw // 2, stem_top + int(W * 0.08), cx + bw // 2, stem_top + int(W * 0.08) + lw], radius=lw // 2, fill=white)
    # sound waves on both sides
    for i, r in enumerate((0.25, 0.33)):
        rr = int(W * r)
        cy = mt + mh // 2
        alpha = 230 - i * 70
        d.arc([cx - rr, cy - rr, cx + rr, cy + rr], -38, 38, fill=(255, 255, 255, alpha), width=int(lw * 0.85))
        d.arc([cx - rr, cy - rr, cx + rr, cy + rr], 142, 218, fill=(255, 255, 255, alpha), width=int(lw * 0.85))

    shadow = fg.split()[3].filter(ImageFilter.GaussianBlur(W * 0.012))
    base = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    base.paste(bg, (0, 0), mask)
    sh = Image.new("RGBA", (W, W), (40, 20, 90, 0))
    sh.putalpha(shadow.point(lambda v: int(v * 0.45)))
    base = Image.alpha_composite(base, sh)
    base = Image.alpha_composite(base, fg)
    base = base.resize((S, S), Image.LANCZOS)
    base.save(out)


if __name__ == "__main__":
    main(sys.argv[1])
