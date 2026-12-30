"""Draw the signature strips -> public/email/footer-signature*.jpg.

Draws the park strip in every language and the bilingual flag and plain strips. The Vietnamese
flag and plain strips come from make_footer.py in the archived template folder.
Run with: uv run --no-project --with pillow python scripts/make-bilingual-footers.py "D:/Company/Templates email"
Add "park" at the end to draw only the park strips and the header photo of the image notices.
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ARCHIVE = Path(sys.argv[1])
PARK_ONLY = sys.argv[2:] == ["park"]
ASSETS = ARCHIVE / "assets"
PARK_PHOTO = ARCHIVE / "Minh Hung–Sikico Industrial Park Entrance.png"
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


def fade_top(photo: Image.Image, solid: int, clear: int) -> Image.Image:
    """Lighten the photo behind the text down to `solid`, then clear it by `clear` (displayed pixels)."""
    solid, clear = solid * SCALE, clear * SCALE
    mask = Image.new("L", photo.size, 0)
    draw = ImageDraw.Draw(mask)
    for y in range(clear):
        fade = 1 if y <= solid else (clear - y) / (clear - solid)
        draw.line([(0, y), (photo.width, y)], fill=round(205 * fade))
    soft = photo.filter(ImageFilter.GaussianBlur(3 * SCALE))
    photo = Image.composite(soft, photo, mask)
    return Image.composite(Image.new("RGB", photo.size, "white"), photo, mask)


def park_background(extra: int) -> Image.Image:
    """Crop the entrance photo to the sign, with `extra` displayed pixels more sky for the translation."""
    # Sign, palms and clock span x 450..1300, y 470..685; the power poles end at x 242.
    left, right, bottom = 246, 1530, 697
    height = 225 + extra
    top = bottom - (right - left) * height / WIDTH
    photo = Image.open(PARK_PHOTO).convert("RGB")
    photo = photo.resize((WIDTH * SCALE, height * SCALE), Image.LANCZOS, box=(left, top, right, bottom))
    return fade_top(photo, 46 + extra, 66 + extra)


def notice_header() -> None:
    """Crop the entrance photo for the 900x340 header of the image notices."""
    # The clock ends just above the round icon; the lamp posts on both sides stay out.
    photo = Image.open(PARK_PHOTO).convert("RGB")
    photo = photo.resize((WIDTH * SCALE, 340 * SCALE), Image.LANCZOS, box=(318, 373, 1443, 798))
    photo.save(OUTPUT / "notice" / "header.jpg", quality=85, optimize=True)


def flags_background() -> Image.Image:
    """Same crop as the Vietnamese strip, with more sky above the flags for the extra lines."""
    size = (WIDTH * SCALE, (300 + EXTRA) * SCALE)
    photo = Image.open(ARCHIVE / "9_cot_co.jpg").convert("RGB")
    photo = photo.crop((280, 361 - EXTRA * 2, 2080, 961)).resize(size, Image.LANCZOS)
    return fade_top(photo, 46 + EXTRA, 66 + EXTRA)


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


notice_header()
bake(park_background(0), "footer-signature.jpg", [], top=16)
for code, lines in TRANSLATIONS.items():
    bake(park_background(EXTRA), f"footer-signature-{code}.jpg", lines, top=16)
    if PARK_ONLY:
        continue
    bake(flags_background(), f"footer-signature-cot-co-{code}.jpg", lines, top=16)
    bake(plain_background(), f"footer-signature-plain-{code}.jpg", lines, top=8)
