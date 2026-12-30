"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmailComposer } from "./email-composer";
import { NoticeComposer } from "./notice/notice-composer";

export function EmailWorkspace({ userId }: { userId: string }) {
  const [tab, setTab] = useState("letter");
  // The notice loads its photo and fonts on first use, then stays mounted so nothing typed is lost.
  const [noticeOpened, setNoticeOpened] = useState(false);

  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <Link
          href="/tools"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Công cụ
        </Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
          Soạn email theo mẫu
        </h1>
        <p className="text-sm text-muted-foreground">
          Điền thông tin và nội dung, sao chép cả thư theo mẫu Minh Hưng –
          Sikico rồi dán vào Zimbra.
        </p>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value);
          if (value === "notice") setNoticeOpened(true);
        }}
      >
        <TabsList>
          <TabsTrigger value="letter">Thư theo mẫu</TabsTrigger>
          <TabsTrigger value="notice">Thông báo dạng ảnh</TabsTrigger>
        </TabsList>
        <TabsContent value="letter" forceMount className="data-[state=inactive]:hidden">
          <EmailComposer userId={userId} />
        </TabsContent>
        <TabsContent value="notice" forceMount className="data-[state=inactive]:hidden">
          {noticeOpened && <NoticeComposer userId={userId} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}
