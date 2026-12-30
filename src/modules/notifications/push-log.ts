import { createClient } from "@/lib/supabase/client";
import type { PushEventDetail, PushEventKind } from "@/types/database";

const DEVICE_KEY = "push:device";
const STATE_KEY = "push:last-state";

/** Random id of this browser; a new one means its storage was cleared. */
function deviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Adds a row to push_events (0042). Best effort: never throws. */
export async function logPushEvent(
  kind: PushEventKind,
  detail: PushEventDetail = {},
): Promise<boolean> {
  try {
    const { error } = await createClient()
      .from("push_events")
      .insert({
        kind,
        detail,
        device: deviceId(),
        user_agent: navigator.userAgent.slice(0, 300),
      });
    return !error;
  } catch {
    return false;
  }
}

/** Logs the state of this device when it changed since the last time. */
export async function logPushState(state: PushEventDetail): Promise<void> {
  const key = JSON.stringify(state);
  try {
    if (localStorage.getItem(STATE_KEY) === key) return;
  } catch {
    // Without storage every check would be logged.
    return;
  }
  if (!(await logPushEvent("state", state))) return;
  try {
    localStorage.setItem(STATE_KEY, key);
  } catch {
    // Logged again next time.
  }
}
