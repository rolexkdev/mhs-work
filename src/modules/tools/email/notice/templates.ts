export type NoticeId =
  | "cup-dien-theo-lich"
  | "cup-dien-dot-xuat"
  | "cup-nuoc"
  | "thu-moi-hop"
  | "bao-tri-sua-chua-thi-cong"
  | "dieu-chinh-phi"
  | "cung-cap-ho-so"
  | "nghi-tet-duong-lich";

export type NoticeTheme = "green" | "red";

export type NoticeTranslationCode = "en" | "zh";

/** Inline HTML with only <b> and <br>, in every language. */
export interface NoticeText {
  vi: string;
  en: string;
  zh: string;
}

/** A plain string is shared by all languages (dates, times, amounts), so it is entered once. */
export type NoticeCell = NoticeText | string;

export interface NoticeParagraph {
  type: "paragraph";
  text: NoticeText;
}

export interface NoticeTable {
  type: "table";
  /** "info": the first column holds the labels. "list": a heading row, then the rows. */
  kind: "info" | "list";
  head?: NoticeText[];
  rows: NoticeCell[][];
}

export type NoticeBlock = NoticeParagraph | NoticeTable;

export interface NoticeContent {
  title: NoticeText;
  reason: NoticeText;
  to: NoticeText;
  blocks: NoticeBlock[];
}

export interface NoticeTemplate {
  id: NoticeId;
  name: string;
  content: NoticeContent;
}

export type NoticeLanguagesId = "vi-en-zh" | "vi-en" | "vi-zh" | "vi";

export const NOTICE_LANGUAGES: readonly {
  id: NoticeLanguagesId;
  label: string;
  translations: readonly NoticeTranslationCode[];
}[] = [
  { id: "vi-en-zh", label: "Tiếng Việt - English - 中文", translations: ["en", "zh"] },
  { id: "vi-en", label: "Tiếng Việt - English", translations: ["en"] },
  { id: "vi-zh", label: "Tiếng Việt - 中文", translations: ["zh"] },
  { id: "vi", label: "Tiếng Việt", translations: [] },
];

export const NOTICE_THEMES: readonly { id: NoticeTheme; label: string }[] = [
  { id: "green", label: "Nền xanh lá" },
  { id: "red", label: "Nền đỏ tươi" },
];

// Non-breaking spaces keep the number, and the closing words below, on one line.
const HOTLINE = "<b>0972\u00a0702\u00a0870</b>";
const EMAIL = "<b>banqlkcn@sikico.com</b>";
const VI_COMPANY = "<b>Công ty Cổ phần Công nghiệp Minh Hưng – Sikico</b>";
const EN_COMPANY = "Minh Hung – Sikico Industrial Joint Stock Company";
const ZH_COMPANY = "明兴-Sikico工业股份公司";
const EN_PARK = "Minh Hung – Sikico Industrial Park";
const ZH_PARK = "明兴-Sikico工业园区";

const DATE = "<b>[dd/mm/yyyy]</b>";
const TIME_RANGE = "<b>[hh:mm] – [hh:mm]</b>";
const DATE_TIME = "<b>[hh:mm, dd/mm/yyyy]</b>";

function t(vi: string, en: string, zh: string): NoticeText {
  return { vi, en, zh };
}

function p(vi: string, en: string, zh: string): NoticeParagraph {
  return { type: "paragraph", text: t(vi, en, zh) };
}

function info(...rows: [NoticeText, NoticeCell][]): NoticeTable {
  return { type: "table", kind: "info", rows };
}

function list(head: NoticeText[], rows: NoticeCell[][]): NoticeTable {
  return { type: "table", kind: "list", head, rows };
}

const NOTICE = t("Thông báo", "Notice", "通知");
const TO_CUSTOMERS = t(
  "Kính gửi: Quý Khách hàng",
  "To: Our valued customers",
  "致：尊敬的客户",
);
const AREA = t("Khu vực", "Area", "区域");
const DAY = t("Ngày", "Date", "日期");
const TIME = t("Thời gian", "Time", "时间");
const REASON = t("Lý do", "Reason", "原因");
const ANY_AREA = t(
  "[Tên đường, lô hoặc toàn KCN]",
  "[Street, lot or entire park]",
  "[道路、地块或整个园区]",
);

export const NOTICE_TEMPLATES: readonly NoticeTemplate[] = [
  {
    id: "cup-dien-theo-lich",
    name: "Cúp điện theo lịch EVN",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: Tạm ngừng cung cấp điện theo lịch của EVN",
        "Re: Scheduled power outage by EVN",
        "关于：越南电力集团（EVN）计划停电",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin thông báo lịch tạm ngừng cung cấp điện của EVN tại KCN Minh Hưng – Sikico như sau:`,
          `${EN_COMPANY} would like to announce the EVN power outage schedule at ${EN_PARK}:`,
          `${ZH_COMPANY}谨通知EVN在${ZH_PARK}的停电安排如下：`,
        ),
        info(
          [DAY, DATE],
          [TIME, TIME_RANGE],
          [AREA, ANY_AREA],
          [
            REASON,
            t(
              "[Lý do theo thông báo của EVN]",
              "[Reason given by EVN]",
              "[EVN通知的原因]",
            ),
          ],
        ),
        p(
          "Quý Khách hàng vui lòng chủ động sắp xếp kế hoạch sản xuất, chuẩn bị nguồn điện dự phòng và tắt thiết bị trước giờ cúp điện.",
          "Please arrange your production plan, prepare backup power and switch off equipment before the outage.",
          "请贵公司提前安排生产计划，准备备用电源，并在停电前关闭设备。",
        ),
        p(
          `Thời gian có điện lại có thể thay đổi theo thực tế của ngành điện. Nếu cần hỗ trợ, vui lòng liên hệ hotline ${HOTLINE}.`,
          `The restoration time may change depending on EVN. For support, please call our hotline ${HOTLINE}.`,
          `恢复供电时间可能根据电力部门的实际情况调整。如需协助，请致电热线 ${HOTLINE}。`,
        ),
        p(
          "Rất mong Quý Khách hàng thông cảm và phối hợp. Trân trọng!",
          "Thank you for your understanding and cooperation. Best\u00a0regards,",
          "感谢贵公司的理解与配合。此致敬礼！",
        ),
      ],
    },
  },
  {
    id: "cup-dien-dot-xuat",
    name: "Cúp điện đột xuất",
    content: {
      title: t("Thông báo khẩn", "Urgent notice", "紧急通知"),
      reason: t(
        "V/v: Mất điện đột xuất",
        "Re: Unexpected power outage",
        "关于：突发停电",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin thông báo tình trạng mất điện đột xuất tại KCN Minh Hưng – Sikico như sau:`,
          `${EN_COMPANY} would like to inform you of an unexpected power outage at ${EN_PARK}:`,
          `${ZH_COMPANY}谨通知${ZH_PARK}突发停电的情况如下：`,
        ),
        info(
          [t("Mất điện từ", "Outage since", "停电开始时间"), DATE_TIME],
          [AREA, ANY_AREA],
          [
            t("Nguyên nhân", "Cause", "原因"),
            t(
              "[Đang xác minh / nguyên nhân cụ thể]",
              "[Under investigation / specific cause]",
              "[正在核实 / 具体原因]",
            ),
          ],
          [
            t("Dự kiến có điện", "Expected restoration", "预计恢复供电"),
            "<b>[hh:mm, dd/mm/yyyy / TBC]</b>",
          ],
        ),
        p(
          "Chúng tôi đang phối hợp với đơn vị điện lực để khắc phục trong thời gian sớm nhất và sẽ thông báo ngay khi có điện trở lại.",
          "We are working with the power company to restore power as soon as possible and will notify you once it is back.",
          "我们正与电力部门配合尽快抢修，恢复供电后将立即通知贵公司。",
        ),
        p(
          "Để bảo đảm an toàn, Quý Khách hàng vui lòng tắt máy móc, thiết bị đang vận hành trước khi có điện lại.",
          "For safety, please switch off all running machinery and equipment before power is restored.",
          "为确保安全，请贵公司在恢复供电前关闭正在运行的机器设备。",
        ),
        p(
          `Nếu cần hỗ trợ, vui lòng liên hệ hotline ${HOTLINE}. Rất mong Quý Khách hàng thông cảm. Trân trọng!`,
          `For support, please call our hotline ${HOTLINE}. Thank you for your understanding. Best\u00a0regards,`,
          `如需协助，请致电热线 ${HOTLINE}。感谢贵公司的理解。此致敬礼！`,
        ),
      ],
    },
  },
  {
    id: "cup-nuoc",
    name: "Gián đoạn cấp nước",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: Tạm gián đoạn cung cấp nước",
        "Re: Temporary water supply interruption",
        "关于：临时停水",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin thông báo việc tạm gián đoạn cung cấp nước tại KCN Minh Hưng – Sikico như sau:`,
          `${EN_COMPANY} would like to announce a temporary interruption of the water supply at ${EN_PARK}:`,
          `${ZH_COMPANY}谨通知${ZH_PARK}临时停水的安排如下：`,
        ),
        info(
          [DAY, DATE],
          [TIME, TIME_RANGE],
          [AREA, ANY_AREA],
          [
            REASON,
            t(
              "[Bảo trì đường ống / sự cố / lý do khác]",
              "[Pipe maintenance / incident / other reason]",
              "[管道维护 / 故障 / 其他原因]",
            ),
          ],
        ),
        p(
          "Quý Khách hàng vui lòng dự trữ nước và chủ động sắp xếp kế hoạch sản xuất, sinh hoạt trong thời gian trên.",
          "Please store enough water and plan your production and daily activities for this period.",
          "请贵公司提前储水，并合理安排停水期间的生产和生活。",
        ),
        p(
          "Khi có nước trở lại, nước có thể đục trong ít phút đầu. Vui lòng xả bỏ phần nước này trước khi sử dụng.",
          "When the supply resumes, the water may be cloudy for the first few minutes. Please let it run clear before use.",
          "恢复供水后，最初几分钟水质可能浑浊，请先放掉这部分水再使用。",
        ),
        p(
          `Nếu cần hỗ trợ, vui lòng liên hệ hotline ${HOTLINE}. Rất mong Quý Khách hàng thông cảm. Trân trọng!`,
          `For support, please call our hotline ${HOTLINE}. Thank you for your understanding. Best\u00a0regards,`,
          `如需协助，请致电热线 ${HOTLINE}。感谢贵公司的理解。此致敬礼！`,
        ),
      ],
    },
  },
  {
    id: "thu-moi-hop",
    name: "Thư mời họp",
    content: {
      title: t("Thư mời họp", "Meeting invitation", "会议邀请函"),
      reason: t(
        "V/v: [Chủ đề cuộc họp]",
        "Re: [Meeting topic]",
        "关于：[会议主题]",
      ),
      to: t(
        "Kính gửi: [Quý Công ty / Ông (Bà) …]",
        "To: [Company / Mr. (Ms.) …]",
        "致：[贵公司 / 先生（女士）…]",
      ),
      blocks: [
        p(
          `${VI_COMPANY} trân trọng kính mời Quý Khách hàng tham dự cuộc họp với thông tin như sau:`,
          `${EN_COMPANY} cordially invites you to a meeting with the following details:`,
          `${ZH_COMPANY}诚邀贵公司参加会议，具体信息如下：`,
        ),
        info(
          [
            t("Nội dung", "Agenda", "内容"),
            t(
              "[Nội dung chính của cuộc họp]",
              "[Main topics of the meeting]",
              "[会议主要内容]",
            ),
          ],
          [TIME, DATE_TIME],
          [
            t("Địa điểm", "Venue", "地点"),
            t(
              "[Phòng họp, địa chỉ hoặc liên kết họp trực tuyến]",
              "[Meeting room, address or online link]",
              "[会议室、地址或线上会议链接]",
            ),
          ],
          [
            t("Thành phần", "Attendees", "参会人员"),
            t(
              "[Đại diện được mời]",
              "[Invited representatives]",
              "[受邀代表]",
            ),
          ],
          [
            t("Chủ trì", "Chaired by", "主持人"),
            t("[Họ tên, chức vụ]", "[Name, position]", "[姓名、职务]"),
          ],
          [t("Hạn xác nhận", "Confirm by", "确认截止时间"), DATE_TIME],
        ),
        p(
          `Quý Khách hàng vui lòng xác nhận tham dự đúng hạn qua hotline ${HOTLINE} hoặc email ${EMAIL}.`,
          `Please confirm your attendance by the deadline via our hotline ${HOTLINE} or email ${EMAIL}.`,
          `请在截止时间前通过热线 ${HOTLINE} 或邮箱 ${EMAIL} 确认参会。`,
        ),
        p(
          "Rất mong Quý Khách hàng sắp xếp thời gian tham dự để cuộc họp đạt kết quả tốt. Trân trọng kính mời!",
          "We look forward to your participation. Best\u00a0regards,",
          "期待贵公司的参与。此致敬礼！",
        ),
      ],
    },
  },
  {
    id: "bao-tri-sua-chua-thi-cong",
    name: "Bảo trì, sửa chữa, thi công",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: [Bảo trì / Sửa chữa / Thi công] [tên hạng mục]",
        "Re: [Maintenance / Repair / Construction] of [work item]",
        "关于：[项目名称][维护 / 维修 / 施工]",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin thông báo kế hoạch [bảo trì / sửa chữa / thi công] tại KCN Minh Hưng – Sikico như sau:`,
          `${EN_COMPANY} would like to announce the [maintenance / repair / construction] plan at ${EN_PARK}:`,
          `${ZH_COMPANY}谨通知${ZH_PARK}的[维护 / 维修 / 施工]计划如下：`,
        ),
        info(
          [
            t("Hạng mục", "Work item", "项目"),
            t("[Tên hạng mục]", "[Work item]", "[项目名称]"),
          ],
          [TIME, "<b>[hh:mm, dd/mm/yyyy] – [hh:mm, dd/mm/yyyy]</b>"],
          [AREA, t("[Tên đường, lô]", "[Street, lot]", "[道路、地块]")],
          [
            t("Ảnh hưởng", "Impact", "影响"),
            t(
              "[Giao thông / điện / nước / không ảnh hưởng]",
              "[Traffic / power / water / none]",
              "[交通 / 供电 / 供水 / 无影响]",
            ),
          ],
          [
            t("Đơn vị thực hiện", "Contractor", "施工单位"),
            t("[Tên đơn vị]", "[Contractor name]", "[单位名称]"),
          ],
        ),
        p(
          "Trong thời gian trên, Quý Khách hàng vui lòng chú ý biển báo, tuân thủ hướng dẫn tại hiện trường và nhắc nhở nhân viên, tài xế khi đi qua khu vực này.",
          "During this time, please watch for signs, follow on-site instructions and remind your staff and drivers when passing through the area.",
          "在此期间，请留意警示标志，遵守现场指引，并提醒贵公司员工和司机经过该区域时注意安全。",
        ),
        p(
          `Nếu cần hỗ trợ, vui lòng liên hệ hotline ${HOTLINE}. Rất mong Quý Khách hàng thông cảm và phối hợp. Trân trọng!`,
          `For support, please call our hotline ${HOTLINE}. Thank you for your understanding and cooperation. Best\u00a0regards,`,
          `如需协助，请致电热线 ${HOTLINE}。感谢贵公司的理解与配合。此致敬礼！`,
        ),
      ],
    },
  },
  {
    id: "dieu-chinh-phi",
    name: "Điều chỉnh phí dịch vụ KCN",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: Điều chỉnh phí dịch vụ KCN",
        "Re: Adjustment of industrial park service fees",
        "关于：调整工业园区服务费",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin thông báo điều chỉnh phí dịch vụ như sau:`,
          `${EN_COMPANY} would like to announce the following adjustment of service fees:`,
          `${ZH_COMPANY}谨通知服务费调整如下：`,
        ),
        info(
          [t("Áp dụng từ", "Effective from", "生效日期"), DATE],
          [
            t("Căn cứ", "Basis", "依据"),
            t(
              "[Hợp đồng / quyết định số …]",
              "[Contract / decision no. …]",
              "[合同 / 第 … 号决定]",
            ),
          ],
          [
            REASON,
            t("[Nêu ngắn gọn lý do]", "[Short reason]", "[简要说明原因]"),
          ],
        ),
        list(
          [
            t("Loại phí", "Fee", "费用项目"),
            t("Mức hiện tại", "Current", "现行标准"),
            t("Mức mới", "New", "新标准"),
          ],
          [
            [
              t(
                "Phí quản lý, hạ tầng [đơn vị tính]",
                "Management and infrastructure [unit]",
                "管理及基础设施费 [单位]",
              ),
              "[…]",
              "<b>[…]</b>",
            ],
            [
              t(
                "Phí cấp nước [đơn vị tính]",
                "Water supply [unit]",
                "供水费 [单位]",
              ),
              "[…]",
              "<b>[…]</b>",
            ],
            [
              t(
                "Phí xử lý nước thải [đơn vị tính]",
                "Wastewater treatment [unit]",
                "污水处理费 [单位]",
              ),
              "[…]",
              "<b>[…]</b>",
            ],
          ],
        ),
        p(
          "Các mức phí trên [đã / chưa] bao gồm thuế GTGT.",
          "The fees above [include / exclude] VAT.",
          "以上费用[已含 / 未含]增值税。",
        ),
        p(
          `Nếu cần trao đổi thêm, Quý Khách hàng vui lòng liên hệ hotline ${HOTLINE} hoặc email ${EMAIL}. Rất mong Quý Khách hàng tiếp tục hợp tác. Trân trọng!`,
          `For further discussion, please contact our hotline ${HOTLINE} or email ${EMAIL}. We look forward to our continued cooperation. Best\u00a0regards,`,
          `如需进一步沟通，请联系热线 ${HOTLINE} 或邮箱 ${EMAIL}。期待继续与贵公司合作。此致敬礼！`,
        ),
      ],
    },
  },
  {
    id: "cung-cap-ho-so",
    name: "Yêu cầu cung cấp hồ sơ",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: Cung cấp hồ sơ [tên nội dung]",
        "Re: Submission of documents for [subject]",
        "关于：提供[事项名称]相关资料",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `Để phục vụ [mục đích / yêu cầu của cơ quan …], ${VI_COMPANY} đề nghị Quý Khách hàng cung cấp các hồ sơ sau:`,
          `For [purpose / request of authority …], ${EN_COMPANY} kindly asks you to provide the following documents:`,
          `为[目的 / … 机关的要求]，${ZH_COMPANY}请贵公司提供以下资料：`,
        ),
        list(
          [
            t("Hồ sơ", "Document", "资料"),
            t("Hình thức", "Format", "形式"),
          ],
          [1, 2, 3].map((n) => [
            t(`${n}. [Tên hồ sơ]`, "[Document name]", "[资料名称]"),
            t("[Bản sao / bản scan]", "[Copy / scan]", "[复印件 / 扫描件]"),
          ]),
        ),
        info(
          [t("Hạn cung cấp", "Deadline", "截止时间"), DATE_TIME],
          [
            t("Nơi nhận", "Submit to", "提交方式"),
            t(
              `Email ${EMAIL} hoặc nộp trực tiếp tại [phòng / địa chỉ]`,
              `Email ${EMAIL} or in person at [office / address]`,
              `邮箱 ${EMAIL} 或直接提交至[部门 / 地址]`,
            ),
          ],
        ),
        p(
          `Nếu cần hướng dẫn, vui lòng liên hệ hotline ${HOTLINE}. Rất mong Quý Khách hàng phối hợp cung cấp đúng hạn. Trân trọng!`,
          `For guidance, please call our hotline ${HOTLINE}. Thank you for submitting the documents on time. Best\u00a0regards,`,
          `如需指导，请致电热线 ${HOTLINE}。感谢贵公司配合按时提供。此致敬礼！`,
        ),
      ],
    },
  },
  {
    id: "nghi-tet-duong-lich",
    name: "Lịch nghỉ Tết Dương lịch",
    content: {
      title: NOTICE,
      reason: t(
        "V/v: Lịch nghỉ Tết Dương lịch năm 2027",
        "Re: 2027 New Year holiday schedule",
        "关于：2027年元旦放假安排",
      ),
      to: TO_CUSTOMERS,
      blocks: [
        p(
          `${VI_COMPANY} xin chân thành cảm ơn Quý Khách hàng đã luôn tin tưởng và đồng hành trong suốt thời gian qua.`,
          `${EN_COMPANY} sincerely thanks you for your continued trust and support.`,
          `${ZH_COMPANY}衷心感谢贵公司一直以来的信任与支持。`,
        ),
        p(
          "Chúng tôi trân trọng thông báo lịch nghỉ Tết Dương lịch năm 2027 như sau:",
          "Our 2027 New Year holiday schedule is as follows:",
          "2027年元旦放假安排如下：",
        ),
        list(
          [
            t("Thời gian nghỉ", "Holiday", "放假时间"),
            t("Làm việc trở lại", "Back to work", "恢复上班"),
          ],
          [["<b>01/01/2027</b>", "<b>04/01/2027</b>"]],
        ),
        p(
          `Trong thời gian nghỉ, nếu cần hỗ trợ, Quý Khách hàng vui lòng liên hệ hotline ${HOTLINE}.`,
          `If you need support during the holiday, please call our hotline ${HOTLINE}.`,
          `放假期间如需协助，请致电热线 ${HOTLINE}。`,
        ),
        p(
          "Kính chúc Quý Khách hàng năm mới an khang, thịnh vượng. Trân trọng!",
          "We wish you a happy and prosperous New Year. Best\u00a0regards,",
          "恭祝贵公司新年安康、兴旺发达。此致敬礼！",
        ),
      ],
    },
  },
];

export function getNoticeTemplate(id: NoticeId): NoticeTemplate {
  return NOTICE_TEMPLATES.find((tpl) => tpl.id === id) ?? NOTICE_TEMPLATES[0];
}

export function getNoticeTranslations(
  id: NoticeLanguagesId,
): readonly NoticeTranslationCode[] {
  return (NOTICE_LANGUAGES.find((l) => l.id === id) ?? NOTICE_LANGUAGES[0])
    .translations;
}
