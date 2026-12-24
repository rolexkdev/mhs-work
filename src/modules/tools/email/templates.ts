export const EMAIL_IMAGE_FILES = {
  "header-corner": "/email/header-corner.png",
  "closing-ornament": "/email/closing-ornament.png",
  "footer-signature": "/email/footer-signature.jpg",
  "footer-signature-cot-co": "/email/footer-signature-cot-co.jpg",
  "footer-signature-plain": "/email/footer-signature-plain.jpg",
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
  html: string;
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

const FIXED_CLOSING = `<p style="margin:0 0 14px 0;">[Nội dung]</p>
<div style="margin:36px 0 0 0;font-family:'Times New Roman',Times,serif;font-size:16px;line-height:1.6;color:#37050E;">
Mọi thắc mắc và ý kiến đóng góp vui lòng liên hệ:<br>
<strong>BAN QUẢN LÝ VÀ PHÁT TRIỂN KCN MINH HƯNG - SIKICO</strong><br>
Hotline: <a href="tel:+84972702870" style="color:#004AAD;text-decoration:none;"><span style="color:#004AAD;">0972 702 870</span></a>&nbsp;&nbsp;|&nbsp;&nbsp;Email: <a href="mailto:banqlkcn@sikico.com" style="color:#004AAD;text-decoration:none;"><span style="color:#004AAD;">banqlkcn@sikico.com</span></a><br>
Cảm ơn Quý Công ty đã luôn tin tưởng và đồng hành cùng Minh Hưng – Sikico.<br>
Trân trọng.
</div>
</div>`;

const FOOTER_ALT =
  "CÔNG TY CỔ PHẦN CÔNG NGHIỆP MINH HƯNG – SIKICO. Địa chỉ: Lô HT1, Đường N6, Khu phố Đồng Tâm, Khu Công nghiệp Minh Hưng - Sikico, Phường Tân Khai, thành phố Đồng Nai";

export const EMAIL_TEMPLATES: Record<EmailTemplateId, EmailTemplate> = {
  "mau-1": {
    id: "mau-1",
    title: "Mẫu 1",
    html: `${HEADER_AND_SALUTATION}
<div style="padding:22px 48px 2px 48px;font-family:'Times New Roman',SimSun,serif;font-size:16px;line-height:1.6;color:#37050E;">
${FIXED_CLOSING}
<div style="line-height:0;"><img src="cid:footer-signature@sikico" width="900" height="225" alt="${FOOTER_ALT}" style="display:block;width:900px;height:225px;border:0;"></div>
</td></tr>
</table>`,
  },
  "mau-2": {
    id: "mau-2",
    title: "Mẫu 2",
    html: `${HEADER_AND_SALUTATION}
<div style="padding:22px 48px 2px 48px;font-family:'Times New Roman',SimSun,serif;font-size:16px;line-height:1.6;color:#37050E;">
${FIXED_CLOSING}
<div style="line-height:0;"><img src="cid:footer-signature-cot-co@sikico" width="900" height="300" alt="${FOOTER_ALT}" style="display:block;width:900px;height:300px;border:0;"></div>
</td></tr>
</table>`,
  },
  "mau-3": {
    id: "mau-3",
    title: "Mẫu 3",
    html: `${HEADER_AND_SALUTATION}
<div style="padding:22px 48px 18px 48px;font-family:'Times New Roman',SimSun,serif;font-size:16px;line-height:1.6;color:#37050E;">
${FIXED_CLOSING}
<div style="line-height:0;"><img src="cid:footer-signature-plain@sikico" width="900" height="50" alt="${FOOTER_ALT}" style="display:block;width:900px;height:50px;border:0;"></div>
</td></tr>
</table>`,
  },
};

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
