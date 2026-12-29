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
      "Soạn thư hoặc thông báo dạng ảnh theo mẫu Minh Hưng – Sikico, có tiếng Anh và tiếng Trung, để dán vào Zimbra.",
    icon: Mail,
  },
];
