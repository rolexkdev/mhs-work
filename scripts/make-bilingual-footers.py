"""Draw the bilingual signature strips -> public/email/footer-signature*-{en,zh}.jpg.

Companion of make_footer.py in the archived template folder, which draws the Vietnamese ones.
Run with: uv run --no-project --with pillow python scripts/make-bilingual-footers.py "D:/Company/Templates email"
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ARCHIVE = Path(sys.argv[1])
ASSETS = ARCHIVE / "assets"
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "email"
FONTS = Path(r"C:\Windows\Fonts")
SCALE = 2  # drawn at twice the displayed size so the text stays sharp
WIDTH, LINE = 900, 17  # displayed pixels
EXTRA = 2 * LINE  # room for the two translated lines
BLACK, BLUE = "black", "#004AAD"


def font(name: str, size: int = 12) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size * SCALE)


REGULAR, BOLD, TITLE = font("times.ttf"), font("timesbd.ttf"), font("timesbd.ttf", 13)
ZH_REGULAR, ZH_BOLD, ZH_TITLE = font("simsun.ttc"), font("msyhbd.ttc"), font("msyhbd.ttc", 13)

VIETNAMESE = [
    [("CÔNG TY CỔ PHẦN CÔNG NGHIỆP MINH HƯNG – SIKICO", TITLE)],
    [
        ("Địa chỉ: ", BOLD),
        (
            "Lô HT1, Đường N6, Khu phố Đồng Tâm, Khu Công nghiệp Minh Hưng - Sikico, "
            "Phường Tân Khai, thành phố Đồng Nai",
            REGULAR,
        ),
    ],
]
TRANSLATIONS = {
    "en": [
        [("MINH HUNG – SIKICO INDUSTRIAL JOINT STOCK COMPANY", TITLE)],
        [
            ("Address: ", BOLD),
            (
                "Lot HT1, N6 Street, Dong Tam Quarter, Minh Hung - Sikico Industrial Park, "
                "Tan Khai Ward, Dong Nai City",
                REGULAR,
            ),
        ],
    ],
    "zh": [
        [("明兴", ZH_TITLE), ("-Sikico", TITLE), ("工业股份公司", ZH_TITLE)],
        [
            ("地址：", ZH_BOLD),
            ("同奈市新开坊同心街区明兴", ZH_REGULAR), ("-Sikico", REGULAR), ("工业园区", ZH_REGULAR),
            ("N6", REGULAR),
            ("路", ZH_REGULAR),
            ("HT1", REGULAR),
            ("地块", ZH_REGULAR),
        ],
    ],
}


def park_background() -> Image.Image:
    """The park photo already fades to white at the top, so the extra room is added above it."""
    photo = Image.open(ASSETS / "footer-photo-bg.jpg").convert("RGB")
    photo = photo.resize((WIDTH * SCALE, 225 * SCALE), Image.LANCZOS)
    im = Image.new("RGB", (WIDTH * SCALE, (225 + EXTRA) * SCALE), "white")
    im.paste(photo, (0, EXTRA * SCALE))
    return im


def flags_background() -> Image.Image:
    """Same crop as the Vietnamese strip, with more sky above the flags for the extra lines."""
    size = (WIDTH * SCALE, (300 + EXTRA) * SCALE)
    photo = Image.open(ARCHIVE / "9_cot_co.jpg").convert("RGB")
    photo = photo.crop((280, 361 - EXTRA * 2, 2080, 961)).resize(size, Image.LANCZOS)
    solid, clear = (46 + EXTRA) * SCALE, (66 + EXTRA) * SCALE
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    for y in range(clear):
        fade = 1 if y <= solid else (clear - y) / (clear - solid)
        draw.line([(0, y), (size[0], y)], fill=round(205 * fade))
    soft = photo.filter(ImageFilter.GaussianBlur(3 * SCALE))
    photo = Image.composite(soft, photo, mask)
    return Image.composite(Image.new("RGB", size, "white"), photo, mask)


def plain_background() -> Image.Image:
    return Image.new("RGB", (WIDTH * SCALE, (50 + EXTRA) * SCALE), "white")


def bake(im: Image.Image, output: str, translation: list, top: int) -> None:
    draw = ImageDraw.Draw(im)
    rows = [(parts, BLACK) for parts in VIETNAMESE] + [(parts, BLUE) for parts in translation]
    for row, (parts, color) in enumerate(rows):
        width = sum(draw.textlength(text, font=f) for text, f in parts)
        assert width <= 640 * SCALE, f"line {row} of {output} runs into the drawings"
        x = WIDTH / 2 * SCALE - width / 2
        # One shared baseline per line: Latin and Chinese fonts center their glyphs differently.
        ascent, descent = REGULAR.getmetrics()
        y = (top + LINE * row + LINE / 2) * SCALE + (ascent - descent) / 2
        for text, f in parts:
            draw.text((x, y), text, font=f, fill=color, anchor="ls")
            x += draw.textlength(text, font=f)

    art_y = round((top + LINE * len(rows) / 2 - 15) * SCALE)
    for name, left in (("sig-art-maroon-flipped.png", 8), ("sig-art-maroon.png", 772)):
        art = Image.open(ASSETS / name).convert("RGBA").resize((120 * SCALE, 29 * SCALE), Image.LANCZOS)
        im.paste(art, (left * SCALE, art_y), art)
    im.save(OUTPUT / output, quality=82, optimize=True)
    print(output, im.width // SCALE, im.height // SCALE)


for code, lines in TRANSLATIONS.items():
    bake(park_background(), f"footer-signature-{code}.jpg", lines, top=16)
    bake(flags_background(), f"footer-signature-cot-co-{code}.jpg", lines, top=16)
    bake(plain_background(), f"footer-signature-plain-{code}.jpg", lines, top=8)
