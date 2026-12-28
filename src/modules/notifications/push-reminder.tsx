"use client";

import { useState } from "react";
import { BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  turnOnPush,
  useKeepPushSubscribed,
} from "@/modules/notifications/push-hooks";

const SNOOZE_KEY = "push:reminder-snoozed-until";
const SNOOZE_MS = 24 * 60 * 60 * 1000;

function isSnoozed(): boolean {
  try {
    return Date.now() < Number(localStorage.getItem(SNOOZE_KEY) ?? 0);
  } catch {
    return false;
  }
}

/**
 * Keeps pushes subscribed, and shows a banner at the top of the page when they
 * were on for this device but stopped and only the user can bring them back.
 */
export function PushReminder() {
  const loss = useKeepPushSubscribed();
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);

  // `loss` is null on the server and on the first render.
  if (!loss || hidden || isSnoozed()) return null;

  function snooze() {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
    } catch {
      // Storage unavailable: hidden until the page is loaded again.
    }
    setHidden(true);
  }

  async function turnOn() {
    setBusy(true);
    await turnOnPush();
    setBusy(false);
  }

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300"
    >
      <BellOff className="h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1 basis-48">
        {loss === "blocked"
          ? "Thiết bị này đang chặn thông báo. Mở cài đặt thông báo của ứng dụng hoặc trình duyệt để cho phép lại."
          : "Thông báo trên thiết bị này đã bị ngắt."}
      </p>
      <div className="ml-auto flex gap-2">
        <Button variant="ghost" size="sm" onClick={snooze}>
          Để sau
        </Button>
        {loss === "off" && (
          <Button size="sm" disabled={busy} onClick={() => void turnOn()}>
            Bật lại
          </Button>
        )}
      </div>
    </div>
  );
}
