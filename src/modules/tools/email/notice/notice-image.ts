import { fetchDataUri } from "../images";
import {
  fitLines,
  NOTICE_CSS,
  NOTICE_WIDTH,
  noticeCardHtml,
  type NoticeCardOptions,
} from "./notice-html";

const SCALE = 2; // drawn at twice the displayed size so the text stays sharp
const QUALITY = 0.9;

export const NOTICE_HEADER_URL = "/email/notice/header.jpg";
export const NOTICE_LOGO_URL = "/email/notice/logo.png";

const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC,U+2122";
const VIETNAMESE =
  "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB";

const FONTS = [
  { family: "Notice Sans", weight: "400", file: "sans-400-latin", range: LATIN },
  { family: "Notice Sans", weight: "400", file: "sans-400-vietnamese", range: VIETNAMESE },
  { family: "Notice Sans", weight: "600", file: "sans-600-latin", range: LATIN },
  { family: "Notice Sans", weight: "600", file: "sans-600-vietnamese", range: VIETNAMESE },
  { family: "Notice Serif", weight: "700", file: "serif-700-latin", range: LATIN },
  { family: "Notice Serif", weight: "700", file: "serif-700-vietnamese", range: VIETNAMESE },
] as const;

export interface NoticeAssets {
  header: string;
  logo: string;
  /** @font-face rules with embedded fonts: an SVG image cannot use the page's fonts. */
  fontCss: string;
}

async function loadAssets(): Promise<NoticeAssets> {
  const [header, logo, ...fonts] = await Promise.all([
    fetchDataUri(NOTICE_HEADER_URL),
    fetchDataUri(NOTICE_LOGO_URL),
    ...FONTS.map((font) => fetchDataUri(`/email/notice/${font.file}.woff2`)),
  ]);
  // Fonts declared inside a shadow DOM are ignored, so the page has to know them.
  const faces = await Promise.all(
    FONTS.map((font, i) =>
      new FontFace(font.family, `url(${fonts[i]})`, {
        weight: font.weight,
        unicodeRange: font.range,
      }).load(),
    ),
  );
  faces.forEach((face) => document.fonts.add(face));
  return {
    header,
    logo,
    fontCss: FONTS.map(
      (font, i) =>
        `@font-face{font-family:"${font.family}";font-weight:${font.weight};src:url(${fonts[i]}) format("woff2");unicode-range:${font.range}}`,
    ).join("\n"),
  };
}

let cachedPromise: Promise<NoticeAssets> | null = null;

/** Loads the photo, logo and fonts once; a failed load clears the cache so a retry fetches them again. */
export function loadNoticeAssets(): Promise<NoticeAssets> {
  cachedPromise ??= loadAssets().catch((err) => {
    cachedPromise = null;
    throw err;
  });
  return cachedPromise;
}

export interface NoticeImage {
  uri: string;
  height: number;
  kb: number;
}

export async function renderNoticeImage(
  options: Omit<NoticeCardOptions, "header" | "logo" | "editable">,
  assets: NoticeAssets,
): Promise<NoticeImage> {
  // Laid out off screen first: the image needs its height, and short lines may have to wrap.
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;";
  host.setAttribute("aria-hidden", "true");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${NOTICE_CSS}</style>${noticeCardHtml({ ...options, header: assets.header, logo: assets.logo, editable: false })}`;
  document.body.append(host);

  let height: number;
  let markup: string;
  try {
    const card = shadow.querySelector<HTMLElement>(".card")!;
    fitLines(card);
    height = Math.ceil(card.getBoundingClientRect().height);
    markup = new XMLSerializer().serializeToString(card);
  } finally {
    host.remove();
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${NOTICE_WIDTH * SCALE}" height="${height * SCALE}" viewBox="0 0 ${NOTICE_WIDTH} ${height}"><foreignObject width="${NOTICE_WIDTH}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${assets.fontCss}${NOTICE_CSS}</style>${markup}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();

  const canvas = document.createElement("canvas");
  canvas.width = NOTICE_WIDTH * SCALE;
  canvas.height = height * SCALE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.drawImage(img, 0, 0);
  // Fonts and pictures inside the SVG may finish decoding after the first draw.
  await new Promise((resolve) => setTimeout(resolve, 150));
  context.drawImage(img, 0, 0);

  const uri = canvas.toDataURL("image/jpeg", QUALITY);
  return { uri, height, kb: Math.round(((uri.length - 23) * 3) / 4 / 1024) };
}
