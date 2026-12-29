import { escapeHtml } from "../email-format";
import { NOTICE_ICONS } from "./icons";
import type {
  NoticeCell,
  NoticeContent,
  NoticeId,
  NoticeTable,
  NoticeText,
  NoticeTheme,
  NoticeTranslationCode,
} from "./templates";

export const NOTICE_WIDTH = 900;

export interface NoticeCardOptions {
  id: NoticeId;
  content: NoticeContent;
  theme: NoticeTheme;
  translations: readonly NoticeTranslationCode[];
  header: string;
  logo: string;
  /** Editable cards mark every text with its path; the exported card leaves out emptied paragraphs. */
  editable: boolean;
}

const LANGUAGE_NAMES = { vi: "tiếng Việt", en: "tiếng Anh", zh: "tiếng Trung" } as const;
const LANG_ATTRIBUTES = { vi: "vi", en: "en", zh: "zh-CN" } as const;

const PHONE = /(^|[^\d])(0\d{3}) (\d{3}) (\d{3})(?!\d)/g;

// Text copied from a PDF can carry invisible characters that XML forbids, which would break the image.
const HIDDEN = /(?!\s)[\p{Cc}\p{Cs}\ufffe\uffff]/gu;

function tidyText(text: string): string {
  // Browsers type non-breaking spaces: keep only those that hold a phone number or the closing together.
  return text
    .replace(HIDDEN, "")
    .replace(/[\u00a0\s]+/g, " ")
    .replace(PHONE, "$1$2\u00a0$3\u00a0$4")
    .replace(/\bBest regards\b/g, "Best\u00a0regards");
}

const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "TITLE", "IFRAME", "OBJECT", "SVG"]);

/** Rebuilds edited or stored text from plain text, <b> and <br>; everything else is dropped. */
export function cleanInlineHtml(root: Node): string {
  let html = "";
  const walk = (node: Node, bold: boolean) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = escapeHtml(tidyText(child.nodeValue ?? ""));
        if (text) html += bold ? `<b>${text}</b>` : text;
        continue;
      }
      if (!(child instanceof Element)) continue;
      const tag = child.tagName.toUpperCase();
      if (SKIPPED_TAGS.has(tag)) continue;
      if (tag === "BR") {
        html += "<br>";
        continue;
      }
      // Pressing Enter in some browsers starts a new block.
      if ((tag === "DIV" || tag === "P") && html) html += "<br>";
      walk(child, bold || tag === "B" || tag === "STRONG");
    }
  };
  walk(root, false);
  return html
    .replace(/<\/b><b>/g, "")
    .replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, "");
}

export function parseInlineHtml(raw: string): string {
  return cleanInlineHtml(new DOMParser().parseFromString(raw, "text/html").body);
}

export function inlineText(html: string): string {
  return new DOMParser()
    .parseFromString(html.replace(/<br>/g, " "), "text/html")
    .body.textContent!.replace(/\s+/g, " ")
    .trim();
}

function pick(text: NoticeText, translations: readonly NoticeTranslationCode[]): string[] {
  return [text.vi, ...translations.map((code) => text[code])];
}

/** The text a reader sees, in the chosen languages. */
function visibleTexts(
  content: NoticeContent,
  translations: readonly NoticeTranslationCode[],
): string[] {
  const cell = (value: NoticeCell) =>
    typeof value === "string" ? [value] : pick(value, translations);
  return [
    ...[content.title, content.reason, content.to].flatMap((text) => pick(text, translations)),
    ...content.blocks.flatMap((block) =>
      block.type === "paragraph"
        ? pick(block.text, translations)
        : [...(block.head ?? []), ...block.rows.flat()].flatMap(cell),
    ),
  ];
}

export function countBlanks(
  content: NoticeContent,
  translations: readonly NoticeTranslationCode[],
): number {
  return visibleTexts(content, translations).reduce(
    (total, html) => total + (inlineText(html).match(/\[[^\]]*\]/g)?.length ?? 0),
    0,
  );
}

export function noticeCardHtml(options: NoticeCardOptions): string {
  const { id, content, theme, translations, header, logo, editable } = options;

  const leaf = (
    path: string,
    code: keyof typeof LANGUAGE_NAMES | "shared",
    html: string,
    label: string,
  ) => {
    const lang = code === "shared" ? "" : ` lang="${LANG_ATTRIBUTES[code]}"`;
    const name = code === "shared" ? label : `${label}, ${LANGUAGE_NAMES[code]}`;
    const edit = editable
      ? ` contenteditable="true" spellcheck="false" role="textbox" aria-multiline="true" aria-label="${escapeHtml(name)}" data-path="${path}"`
      : "";
    // Keeps the hyphenated Chinese company name on one line.
    const shown = !editable && code === "zh" ? html.replaceAll("-Sikico", "-\u2060Sikico") : html;
    return `<span class="leaf ${code}"${lang}${edit}>${shown}</span>`;
  };

  /** "columns": English and Chinese side by side; "line": on one line; "stack": one below the other. */
  const text = (
    path: string,
    value: NoticeText,
    label: string,
    layout: "columns" | "line" | "stack",
  ) => {
    const shown = translations.filter((code) => editable || value[code]);
    if (!shown.length) return leaf(`${path}.vi`, "vi", value.vi, label);
    const parts = shown.map((code) => leaf(`${path}.${code}`, code, value[code], label));
    const single = shown.length === 1 ? " single" : "";
    const separator = layout === "line" ? '<span class="dot">·</span>' : "";
    return `${leaf(`${path}.vi`, "vi", value.vi, label)}<span class="tr ${layout}${single}">${parts.join(separator)}</span>`;
  };

  const table = (block: NoticeTable, path: string) => {
    const isInfo = block.kind === "info";
    // Tables with only shared values (dates) are centered; the others start with a text column.
    const plain = !isInfo && block.rows.every((row) => row.every((c) => typeof c === "string"));
    const columns = block.head?.length ?? 2;
    const first = isInfo ? 25 : plain ? 100 / columns : columns > 2 ? 46 : 58;
    const head = block.head
      ? `<tr>${block.head
          .map((h, i) => `<th>${text(`${path}.head.${i}`, h, "Tiêu đề cột", "line")}</th>`)
          .join("")}</tr>`
      : "";
    const rows = block.rows
      .map((row, r) => {
        const cells = row.map((value, c) => {
          const at = `${path}.rows.${r}.${c}`;
          const isLabel = isInfo && c === 0;
          const html =
            typeof value === "string"
              ? leaf(at, "shared", value, "Ô dùng chung cho các ngôn ngữ")
              : text(
                  at,
                  value,
                  isLabel ? "Tên dòng" : "Ô nội dung",
                  isLabel ? "line" : isInfo ? "columns" : "stack",
                );
          return isLabel ? `<th>${html}</th>` : `<td>${html}</td>`;
        });
        return `<tr>${cells.join("")}</tr>`;
      })
      .join("");
    return `<table class="${block.kind}${plain ? " plain" : ""}" style="--first:${first}%">${head}${rows}</table>`;
  };

  const body = content.blocks
    .map((block, i) => {
      if (block.type === "table") return table(block, `blocks.${i}`);
      if (!editable && !pick(block.text, translations).some(Boolean)) return "";
      return `<div class="p">${text(`blocks.${i}.text`, block.text, "Đoạn văn", "columns")}</div>`;
    })
    .join("");

  const icon = `<svg viewBox="0 0 64 64">${NOTICE_ICONS[id]}</svg>`;
  return `<div class="card" data-theme="${theme}" data-icon="${id}">
<svg class="mark" viewBox="0 0 64 64">${NOTICE_ICONS[id]}</svg>
${headerSvg(header)}
<img class="logo" src="${logo}" alt="">
<div class="badge"><div>${icon}</div></div>
<div class="body">
<div class="title">${text("title", content.title, "Tiêu đề", "line")}</div>
<div class="reason">${text("reason", content.reason, "V/v", "line")}</div>
<div class="rule"></div>
<div class="to">${text("to", content.to, "Kính gửi", "line")}</div>
<div class="text">${body}</div>
</div>
${FOOTER_SVG}
${footerHtml(translations)}
</div>`;
}

function footerHtml(translations: readonly NoticeTranslationCode[]): string {
  const parts = translations.map(
    (code) => `<span class="${code}" lang="${LANG_ATTRIBUTES[code]}">${FOOTER_TRANSLATIONS[code]}</span>`,
  );
  const translated = parts.length
    ? `<div class="tr columns${parts.length === 1 ? " single" : ""}">${parts.join("")}</div>`
    : "";
  return `<div class="foot"><div class="name">CÔNG TY CỔ PHẦN CÔNG NGHIỆP MINH HƯNG – SIKICO</div>Lô HT1, Đường N6, Khu phố Đồng Tâm, KCN Minh Hưng – Sikico,<br>Phường Tân Khai, thành phố Đồng Nai${translated}</div>`;
}

const FOOTER_TRANSLATIONS: Record<NoticeTranslationCode, string> = {
  en: "<b>MINH HUNG – SIKICO INDUSTRIAL JOINT STOCK COMPANY</b><br>Lot HT1, N6 Street, Dong Tam Quarter, Minh Hung - Sikico Industrial Park, Tan Khai Ward, Dong Nai City",
  zh: "<b>明兴-Sikico工业股份公司</b><br>同奈市新开坊同心街区<br>明兴-Sikico工业园区N6路HT1地块",
};

/** Puts the translations of a short line below each other when they do not fit side by side. */
export function fitLines(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(".tr.line").forEach((line) => {
    line.classList.remove("wrapped");
    const [first, second] = line.querySelectorAll<HTMLElement>(".leaf");
    if (!first || !second) return;
    if (second.getBoundingClientRect().top >= first.getBoundingClientRect().bottom - 2) {
      line.classList.add("wrapped");
    }
  });
}

// The curves were drawn 700 wide; the logo panel keeps its shape, the rest is stretched to the card.
const STRETCH = `scale(${NOTICE_WIDTH / 700} 1)`;

function headerSvg(photo: string): string {
  return `<svg class="top" width="900" height="350" viewBox="0 0 900 350">
<defs>
<clipPath id="wave"><path transform="${STRETCH}" d="M0 0H700V262C590 338 470 336 345 300C220 264 110 254 0 306Z"/></clipPath>
<linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#a8742c"/><stop offset=".3" stop-color="#ffdf9f"/><stop offset=".58" stop-color="#b27b30"/><stop offset=".85" stop-color="#ffe3aa"/><stop offset="1" stop-color="#b98540"/></linearGradient>
<linearGradient id="shade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:var(--bg4)" stop-opacity=".22"/><stop offset=".35" style="stop-color:var(--bg4)" stop-opacity="0"/><stop offset=".68" style="stop-color:var(--shade)" stop-opacity=".06"/><stop offset="1" style="stop-color:var(--shade)" stop-opacity=".8"/></linearGradient>
<linearGradient id="panel" x1="0" x2="1"><stop offset="0" style="stop-color:var(--panel1)"/><stop offset="1" style="stop-color:var(--panel2)"/></linearGradient>
</defs>
<g clip-path="url(#wave)"><image href="${photo}" width="900" height="340" preserveAspectRatio="xMidYMid slice"/><rect width="900" height="350" fill="url(#shade)"/></g>
<g transform="${STRETCH}">
<path d="M0 306C110 254 220 264 345 300C470 336 590 338 700 262V274C592 347 468 344 342 306C220 270 112 261 0 311Z" fill="url(#gold)"/>
<path d="M0 326C130 268 240 286 360 318C480 348 600 340 700 288" fill="none" stroke="#f7cf8b" stroke-opacity=".38" stroke-width="1.2"/>
<path d="M0 292C120 246 230 252 350 288C470 322 590 322 700 246" fill="none" stroke="#ffe3aa" stroke-opacity=".6" stroke-width="1"/>
</g>
<path d="M326 0C294 10 280 46 256 72C228 105 154 97 94 105C54 110 24 117 0 128" fill="none" stroke="#ffe3aa" stroke-opacity=".6" stroke-width="1"/>
<path d="M0 0H312C282 8 270 40 247 66C220 98 152 90 92 98C52 103 22 110 0 120Z" fill="url(#gold)"/>
<path d="M0 0H300C272 6 262 34 240 60C214 92 150 84 90 92C50 97 20 104 0 112Z" fill="url(#panel)"/>
</svg>`;
}

const FOOTER_SVG = `<svg class="bottom" width="900" height="150" viewBox="0 0 900 150"><g transform="${STRETCH}">
<path d="M0 112C140 74 250 146 400 126C530 108 610 62 700 78V150H0Z" style="fill:var(--wave)" fill-opacity=".45"/>
<path d="M0 124C140 88 250 156 400 136C530 118 610 76 700 92V101C612 86 532 128 402 144C250 163 140 98 0 132Z" fill="url(#gold)"/>
<path d="M0 106C140 66 250 138 400 118C530 100 610 50 700 64" fill="none" stroke="#f7cf8b" stroke-opacity=".35" stroke-width="1.2"/>
</g></svg>`;

// Used inside an SVG when the image is made, so it must not contain "<" or "&".
export const NOTICE_CSS = `
.card,.card *{box-sizing:border-box}
.card{--bg1:#117a42;--bg2:#0b5f32;--bg3:#074424;--bg4:#042f18;--shade:#0b5f32;--wave:#02200f;--cell:rgba(1,32,15,.38);--head-text:#06361c;--panel1:#0f7440;--panel2:#043019;--badge:#0a5a30;--tr:#c6e6cc}
.card[data-theme="red"]{--bg1:#ad151b;--bg2:#981117;--bg3:#6f0b11;--bg4:#47060b;--shade:#981117;--wave:#2c0306;--cell:rgba(48,3,7,.36);--head-text:#4d070c;--panel1:#b8161d;--panel2:#5c080d;--badge:#7d0d13;--tr:#ffd2bd}
.card{position:relative;width:${NOTICE_WIDTH}px;min-height:960px;display:flex;flex-direction:column;overflow:hidden;color:#fff3de;font:400 20px/1.5 "Notice Sans",sans-serif;text-align:left;background:linear-gradient(180deg,var(--bg1) 0%,var(--bg2) 38%,var(--bg3) 74%,var(--bg4) 100%)}
.card svg{display:block;position:absolute;left:0}
.card .top{top:0}
.card .bottom{bottom:0}
.card .mark{left:auto;right:-50px;top:560px;width:430px;height:430px;opacity:.2;color:#e3b04a;--badge:var(--bg2)}
.card .badge{position:absolute;left:404px;top:258px;width:92px;height:92px;padding:4px;border-radius:50%;background:linear-gradient(135deg,#ffe3aa,#b27b30 45%,#ffdf9f 70%,#a8742c);box-shadow:0 5px 14px rgba(0,0,0,.35)}
.card .badge div{display:flex;align-items:center;justify-content:center;width:100%;height:100%;border-radius:50%;color:#ffdf9f;background:var(--badge)}
.card .badge svg{position:static;width:54px;height:54px}
.card[data-icon="dieu-chinh-phi"] .mark{opacity:.165}
.card[data-icon="cup-dien-dot-xuat"] .badge{--badge:#c5161d}
.card .logo{position:absolute;left:24px;top:15px;width:180px}
.card .body{position:relative;flex:1;padding:362px 64px 28px}
.card .leaf{display:block}
.card b{font-weight:600;color:#ffd894}
.card .zh{font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif}
.card .tr{margin-top:5px;color:var(--tr);font-weight:400;font-size:16.5px;line-height:1.5}
.card .tr.columns{display:grid;grid-template-columns:1fr 1fr;column-gap:32px}
.card .tr.columns.single{grid-template-columns:1fr}
.card .tr.line,.card .tr.stack{display:block;margin-top:2px}
.card .tr.line .leaf{display:inline-block}
.card .tr.line .dot{margin:0 10px;opacity:.6}
.card .tr.line.wrapped .leaf{display:block}
.card .tr.line.wrapped .dot{display:none}
.card .title{text-align:center;font:700 50px/1.2 "Notice Serif",serif;letter-spacing:.04em;color:#f7cf8b}
.card .title .vi{text-transform:uppercase}
.card .title .tr{margin-top:2px;font-weight:700;font-size:25px;line-height:1.3;letter-spacing:.06em;color:inherit}
.card .title .en{text-transform:uppercase}
.card .title .zh{font-size:23px;letter-spacing:.12em}
.card .reason{margin-top:10px;text-align:center;font-weight:600;font-size:22px;line-height:1.45}
.card .rule{width:120px;height:2px;margin:14px auto 12px;background:linear-gradient(90deg,rgba(247,207,139,0),#f7cf8b,rgba(247,207,139,0))}
.card .to{margin-bottom:18px;text-align:center;font-weight:600;font-size:22px;line-height:1.4;color:#f7cf8b}
.card .reason .tr,.card .to .tr{font-size:17px;line-height:1.5}
.card .p{margin:0 0 18px}
.card table{width:100%;margin:4px 0 22px;border-collapse:collapse;table-layout:fixed}
.card th,.card td{border:1px solid #b98540;padding:11px 14px;vertical-align:middle}
.card th{font-weight:600;font-size:18px;line-height:1.4;color:var(--head-text);background:#edc27c}
.card th .tr{margin-top:0;color:var(--head-text);font-size:15px}
.card td{background:var(--cell);line-height:1.5;text-align:center}
.card th:first-child,.card td:first-child{width:var(--first)}
.card table.info th,.card table.info td{text-align:left}
.card table.list th{text-align:center}
.card table.list td:first-child{text-align:left}
.card table.plain td:first-child{text-align:center}
.card .foot{position:relative;padding:0 64px 78px;font-size:17px;line-height:1.55}
.card .foot .name{font-weight:600;font-size:18px;color:#f7cf8b}
.card .foot .tr{margin-top:10px;font-size:14.5px}
.card .foot .tr.columns{grid-template-columns:1.35fr 1fr;column-gap:24px}
.card .foot .tr.columns.single{grid-template-columns:1fr}
`;

const CONTACT_LINE = `Hotline: <a href="tel:+84972702870" style="color:#004AAD;">0972 702 870</a>&nbsp;&nbsp;|&nbsp;&nbsp;Email: <a href="mailto:banqlkcn@sikico.com" style="color:#004AAD;">banqlkcn@sikico.com</a>`;

/** The email itself: the notice as an image, then the subject and contacts as selectable text. */
export function noticeLetterHtml(
  image: { uri: string; height: number },
  content: NoticeContent,
  translations: readonly NoticeTranslationCode[],
): string {
  const alt = [content.title, content.reason]
    .flatMap((text) => pick(text, translations))
    .map(inlineText)
    .filter(Boolean)
    .join(". ");
  const translated = translations
    .map((code) => ({ code, text: inlineText(content.reason[code]) }))
    .filter(({ text }) => text)
    .map(
      ({ code, text }) =>
        `<br><font color="#004AAD"><span lang="${LANG_ATTRIBUTES[code]}" style="color:#004AAD;">${escapeHtml(text)}</span></font>`,
    )
    .join("");
  return `<table width="900" cellpadding="0" cellspacing="0" border="0" align="center" style="width:900px;border-collapse:collapse;"><tr><td style="padding:0;line-height:0;"><img src="${image.uri}" width="900" height="${image.height}" alt="${escapeHtml(alt)}" style="display:block;width:900px;height:${image.height}px;border:0;"></td></tr><tr><td align="center" style="padding:14px 0 0 0;text-align:center;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#37050E;"><strong>${escapeHtml(inlineText(content.reason.vi))}</strong>${translated}<br>${CONTACT_LINE}</td></tr></table>`;
}

export function noticePlainText(
  content: NoticeContent,
  translations: readonly NoticeTranslationCode[],
): string {
  return [content.title, content.reason]
    .flatMap((text) => pick(text, translations))
    .map(inlineText)
    .filter(Boolean)
    .join("\n");
}
