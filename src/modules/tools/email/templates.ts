export const EMAIL_IMAGE_FILES = {
  "header-corner": "/email/header-corner.png",
  "closing-ornament": "/email/closing-ornament.png",
  "footer-signature": "/email/footer-signature.jpg",
  "footer-signature-cot-co": "/email/footer-signature-cot-co.jpg",
  "footer-signature-plain": "/email/footer-signature-plain.jpg",
  // Bilingual strips, drawn by scripts/make-bilingual-footers.py.
  "footer-signature-en": "/email/footer-signature-en.jpg",
  "footer-signature-cot-co-en": "/email/footer-signature-cot-co-en.jpg",
  "footer-signature-plain-en": "/email/footer-signature-plain-en.jpg",
  "footer-signature-zh": "/email/footer-signature-zh.jpg",
  "footer-signature-cot-co-zh": "/email/footer-signature-cot-co-zh.jpg",
  "footer-signature-plain-zh": "/email/footer-signature-plain-zh.jpg",
} as const;

export type EmailImageId = keyof typeof EMAIL_IMAGE_FILES;

export const EMAIL_STYLES = {
  primary: "font-size:16px;line-height:1.6;color:#37050E;",
  translation: "font-size:16px;line-height:1.6;color:#004AAD;",
} as const;

export type EmailParagraphKind = keyof typeof EMAIL_STYLES;

export type EmailLanguageCode = "vi" | "en" | "zh";

export interface EmailLanguage {
  name: string;
  lang: string;
  font: string;
  style?: string;
}

export const EMAIL_LANGUAGES: Record<EmailLanguageCode, EmailLanguage> = {
  vi: {
    name: "Tiếng Việt",
    lang: "vi",
    font: "'Times New Roman',Times,serif",
  },
  en: {
    name: "English",
    lang: "en",
    font: "'Times New Roman',Times,serif",
  },
  zh: {
    name: "中文",
    lang: "zh-CN",
    font: "'Times New Roman',SimSun,serif",
  },
};

export interface EmailLanguagePair {
  id: EmailLanguagePairId;
  label: string;
  languages: readonly [EmailLanguageCode] | readonly [EmailLanguageCode, EmailLanguageCode];
}

export type EmailLanguagePairId = "vi" | "vi-en" | "vi-zh";

export const EMAIL_LANGUAGE_PAIRS: readonly EmailLanguagePair[] = [
  {
    id: "vi",
    label: EMAIL_LANGUAGES.vi.name,
    languages: ["vi"],
  },
  {
    id: "vi-en",
    label: `${EMAIL_LANGUAGES.vi.name} - ${EMAIL_LANGUAGES.en.name}`,
    languages: ["vi", "en"],
  },
  {
    id: "vi-zh",
    label: `${EMAIL_LANGUAGES.vi.name} - ${EMAIL_LANGUAGES.zh.name}`,
    languages: ["vi", "zh"],
  },
];

export type EmailTemplateId = "mau-1" | "mau-2" | "mau-3";

export interface EmailTemplate {
  id: EmailTemplateId;
  title: string;
  footer: "footer-signature" | "footer-signature-cot-co" | "footer-signature-plain";
  footerHeight: number;
  contentPadding: string;
}

// Tuned for Zimbra webmail: single-cell 900px table frame, inline styles, and baked footer images.
const HEADER_AND_SALUTATION = `<table width="900" cellpadding="0" cellspacing="0" border="0" align="center" style="width:900px;max-width:900px;border-collapse:collapse;border:1px solid #E5D3A8;background-color:#FFFFFF;">
<tr><td width="900" valign="top" style="width:900px;padding:0;border:none;">
<div style="overflow:hidden;min-height:53px;">
<img src="cid:header-corner@sikico" width="240" height="53" alt="Minh Hưng Sikico" align="left" style="float:left;width:240px;height:53px;border:0;">
<h1 style="font-family:'Times New Roman',Times,serif;font-size:26px;line-height:1.25;color:#37050E;text-align:center;margin:0;padding:18px 240px 0 0;">[TIÊU ĐỀ]</h1>
</div>
<div style="padding:0 48px;text-align:center;">
<p style="font-family:'Times New Roman',Times,serif;line-height:1.5;color:#37050E;font-weight:bold;font-size:17px;font-style:italic;margin:0 0 12px 0;">V/v: [Lý do / trích yếu]</p>
<p style="margin:0 0 12px 0;text-align:center;line-height:0;"><img src="cid:closing-ornament@sikico" width="200" height="28" alt="" style="display:inline-block;width:200px;height:28px;border:0;"></p>
<p style="font-family:'Times New Roman',Times,serif;line-height:1.5;color:#37050E;font-weight:bold;font-size:18px;margin:0;">Kính gửi: [Người nhận]</p>
</div>`;

const HOTLINE_LINK = `<a href="tel:+84972702870" style="color:#004AAD;text-decoration:none;"><span style="color:#004AAD;">0972 702 870</span></a>`;
const EMAIL_LINK = `<a href="mailto:banqlkcn@sikico.com" style="color:#004AAD;text-decoration:none;"><span style="color:#004AAD;">banqlkcn@sikico.com</span></a>`;

type TranslationCode = Exclude<EmailLanguageCode, "vi">;

// The <font> tag keeps the translation blue where webmail strips style attributes.
function translated(code: TranslationCode, text: string): string {
  const { font, lang } = EMAIL_LANGUAGES[code];
  return `<font face="${font.replace(/['"]/g, "")}" color="#004AAD"><span lang="${lang}" style="font-family:${font};color:#004AAD;">${text}</span></font>`;
}

const CLOSING_LINES: Record<EmailLanguageCode, readonly string[]> = {
  vi: [
    "Mọi thắc mắc và ý kiến đóng góp vui lòng liên hệ:",
    "<strong>BAN QUẢN LÝ VÀ PHÁT TRIỂN KCN MINH HƯNG - SIKICO</strong>",
    `Hotline: ${HOTLINE_LINK}&nbsp;&nbsp;|&nbsp;&nbsp;Email: ${EMAIL_LINK}`,
    "Cảm ơn Quý Công ty đã luôn tin tưởng và đồng hành cùng Minh Hưng – Sikico.",
    "Trân trọng.",
  ],
  en: [
    "Mọi thắc mắc và ý kiến đóng góp vui lòng liên hệ:",
    translated("en", "For any questions and opinions, please contact:"),
    `- Hotline: ${HOTLINE_LINK}`,
    `- Email: ${EMAIL_LINK}`,
    "Cảm ơn Quý Công ty đã luôn tin tưởng và đồng hành cùng Minh Hưng – Sikico.",
    translated("en", "Thank you for always trusting and accompanying Minh Hung – Sikico."),
    "Trân trọng.",
    translated("en", "Best regards"),
  ],
  zh: [
    "Mọi thắc mắc và ý kiến đóng góp vui lòng liên hệ:",
    translated("zh", "任何问题及建议请联系工业区管理部门："),
    `- Hotline / ${translated("zh", "热线")}: ${HOTLINE_LINK}`,
    `- Email / ${translated("zh", "邮件")}: ${EMAIL_LINK}`,
    "Cảm ơn Quý Công ty đã luôn tin tưởng và đồng hành cùng Minh Hưng – Sikico.",
    translated("zh", "非常感谢贵公司对明兴-Sikico一直以来的信任及陪伴！"),
    "Trân trọng.",
    translated("zh", "此致。"),
  ],
};

const FOOTER_ALT_VI =
  "CÔNG TY CỔ PHẦN CÔNG NGHIỆP MINH HƯNG – SIKICO. Địa chỉ: Lô HT1, Đường N6, Khu phố Đồng Tâm, Khu Công nghiệp Minh Hưng - Sikico, Phường Tân Khai, thành phố Đồng Nai";

const FOOTER_ALTS: Record<EmailLanguageCode, string> = {
  vi: FOOTER_ALT_VI,
  en: `${FOOTER_ALT_VI}. MINH HUNG – SIKICO INDUSTRIAL JOINT STOCK COMPANY. Address: Lot HT1, N6 Street, Dong Tam Quarter, Minh Hung - Sikico Industrial Park, Tan Khai Ward, Dong Nai City`,
  zh: `${FOOTER_ALT_VI}. 明兴-Sikico工业股份公司。地址：同奈市新开坊同心街区明兴-Sikico工业园区N6路HT1地块`,
};

// The two translated lines make the bilingual strips taller.
const BILINGUAL_FOOTER_EXTRA = 34;

export const EMAIL_TEMPLATES: Record<EmailTemplateId, EmailTemplate> = {
  "mau-1": {
    id: "mau-1",
    title: "Mẫu 1",
    footer: "footer-signature",
    footerHeight: 225,
    contentPadding: "22px 48px 2px 48px",
  },
  "mau-2": {
    id: "mau-2",
    title: "Mẫu 2",
    footer: "footer-signature-cot-co",
    footerHeight: 300,
    contentPadding: "22px 48px 2px 48px",
  },
  "mau-3": {
    id: "mau-3",
    title: "Mẫu 3",
    footer: "footer-signature-plain",
    footerHeight: 50,
    contentPadding: "22px 48px 18px 48px",
  },
};

// The fixed closing and the signature strip, in the language or languages of the email.
export function closingHtml(pairId: EmailLanguagePairId): string {
  const code = getLanguagePair(pairId).languages[1] ?? "vi";
  return `<div style="margin:36px 0 0 0;font-family:'Times New Roman',Times,serif;font-size:16px;line-height:1.6;color:#37050E;">
${CLOSING_LINES[code].join("<br>\n")}
</div>`;
}

export function footerHtml(
  templateId: EmailTemplateId,
  pairId: EmailLanguagePairId,
): string {
  const { footer, footerHeight } = EMAIL_TEMPLATES[templateId];
  const code = getLanguagePair(pairId).languages[1] ?? "vi";
  const image: EmailImageId = code === "vi" ? footer : `${footer}-${code}`;
  const height = footerHeight + (code === "vi" ? 0 : BILINGUAL_FOOTER_EXTRA);
  return `<div style="line-height:0;"><img src="cid:${image}@sikico" width="900" height="${height}" alt="${FOOTER_ALTS[code]}" style="display:block;width:900px;height:${height}px;border:0;"></div>`;
}

export function templateHtml(
  templateId: EmailTemplateId,
  pairId: EmailLanguagePairId,
): string {
  return `${HEADER_AND_SALUTATION}
<div style="padding:${EMAIL_TEMPLATES[templateId].contentPadding};font-family:'Times New Roman',SimSun,serif;font-size:16px;line-height:1.6;color:#37050E;">
<p style="margin:0 0 14px 0;">[Nội dung]</p>
${closingHtml(pairId)}
</div>
${footerHtml(templateId, pairId)}
</td></tr>
</table>`;
}

export const EMAIL_TEMPLATE_LIST: readonly EmailTemplate[] = [
  EMAIL_TEMPLATES["mau-1"],
  EMAIL_TEMPLATES["mau-2"],
  EMAIL_TEMPLATES["mau-3"],
];

export function isEmailTemplateId(value: unknown): value is EmailTemplateId {
  return value === "mau-1" || value === "mau-2" || value === "mau-3";
}

export function isEmailLanguagePairId(value: unknown): value is EmailLanguagePairId {
  return value === "vi" || value === "vi-en" || value === "vi-zh";
}

export function getLanguagePair(pairId: EmailLanguagePairId): EmailLanguagePair {
  return (
    EMAIL_LANGUAGE_PAIRS.find((p) => p.id === pairId) ?? EMAIL_LANGUAGE_PAIRS[0]
  );
}
