import { Mail, type LucideIcon } from "lucide-react";

export interface StaffTool {
  id: string;
  href: string;
  name: string;
  description: string;
  icon: LucideIcon;
}

export const STAFF_TOOLS: readonly StaffTool[] = [
  {
    id: "email-composer",
    href: "/tools/email",
    name: "Soạn email theo mẫu",
    description:
      "Định dạng nội dung tiếng Việt hoặc song ngữ theo mẫu Minh Hưng – Sikico để dán vào Zimbra.",
    icon: Mail,
  },
];
