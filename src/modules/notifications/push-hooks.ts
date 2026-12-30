"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/errors";
import { logPushEvent, logPushState } from "@/modules/notifications/push-log";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/**
 * Set while pushes are turned on here, so a subscription dropped by the
 * browser or the push service can be told apart from one the user turned off.
 */
const WANTED_KEY = "push:wanted";
/** Coming back to the app checks the subscription at most this often. */
const RECHECK_MS = 60 * 60 * 1000;
/** Fired on window when pushes are turned on or off on this device. */
const CHANGED_EVENT = "push:changed";

function isWanted(): boolean {
  try {
    return localStorage.getItem(WANTED_KEY) === "1";
  } catch {
    return false;
  }
}

function setWanted(wanted: boolean) {
  try {
    if (wanted) localStorage.setItem(WANTED_KEY, "1");
    else localStorage.removeItem(WANTED_KEY);
  } catch {
    // Storage unavailable: pushes still work, only the auto-restore is lost.
  }
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export type PushState =
  /** Still checking, or this browser cannot receive pushes. */
  | "loading"
  | "unsupported"
  /** iPhone / iPad in Safari: pushes only work from the installed app. */
  | "needs-install"
  | "blocked"
  | "off"
  | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return (
    (await navigator.serviceWorker.getRegistration("/")) ??
    navigator.serviceWorker.register("/sw.js", { scope: "/" })
  );
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  const supabase = createClient();
  const { error } = await supabase.rpc("push_subscribe", {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth: json.keys?.auth ?? "",
    p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

async function subscribe(
  reg: ServiceWorkerRegistration,
): Promise<PushSubscription> {
  await navigator.serviceWorker.ready;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
  });
}

/** True only when the server surely has no row for this device and user. */
async function isMissingOnServer(sub: PushSubscription): Promise<boolean> {
  const { data, error } = await createClient()
    .from("push_subscriptions")
    .select("id")
    .eq("endpoint", sub.endpoint)
    .maybeSingle();
  return !error && !data;
}

async function doSync(): Promise<boolean> {
  if (Notification.permission !== "granted") return false;
  // Without a session RLS hides every row instead of failing, so a healthy
  // device would look deleted and be unsubscribed below.
  const { data: auth } = await createClient().auth.getSession();
  if (!auth.session) throw new Error("No session");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  let restored: "missing" | "gone" | null = null;
  if (isWanted()) {
    if (!sub) restored = "missing";
    // /api/push deletes devices the push service reports as gone (404 / 410);
    // their endpoint is dead, so saving it again would not help.
    if (sub && (await isMissingOnServer(sub))) {
      await sub.unsubscribe();
      sub = null;
      restored = "gone";
    }
    sub ??= await subscribe(reg);
  }
  if (!sub) return false;
  // Keeps the server copy current (keys rotate, account switched).
  await saveSubscription(sub);
  setWanted(true);
  if (restored) void logPushEvent("restored", { reason: restored });
  return true;
}

let syncing: Promise<boolean> | null = null;

/**
 * Saves this device's subscription again, and restores it when it was lost
 * without the user turning it off. Resolves to whether pushes are on.
 */
function syncSubscription(): Promise<boolean> {
  syncing ??= doSync().finally(() => {
    syncing = null;
  });
  return syncing;
}

/** Records what this device looks like, to find out why pushes stopped. */
async function reportState(error?: unknown): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    await logPushState({
      permission: Notification.permission,
      wanted: isWanted(),
      subscribed: !!sub,
      standalone: isStandalone(),
      ...(error ? { error: String(error).slice(0, 200) } : {}),
    });
  } catch {
    // Diagnostics only.
  }
}

/** Pushes were turned on here but no longer arrive. */
export type PushLoss =
  /** Can be turned on again with a tap. */
  | "off"
  /** Permission was denied: only the phone or browser settings can fix it. */
  | "blocked";

/**
 * Restores a lost subscription when the app is opened or comes back to the
 * front: an installed app can stay open for days. Returns what is wrong when
 * it cannot be restored without the user, else null.
 */
export function useKeepPushSubscribed(): PushLoss | null {
  const [loss, setLoss] = useState<PushLoss | null>(null);

  useEffect(() => {
    if (
      !VAPID_PUBLIC_KEY ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      return;
    }
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const permission = Notification.permission;
      if (permission !== "granted") {
        last = 0;
        setLoss(
          !isWanted() ? null : permission === "denied" ? "blocked" : "off",
        );
        void reportState();
        return;
      }
      if (Date.now() - last < RECHECK_MS) return;
      last = Date.now();
      try {
        await syncSubscription();
        setLoss(null);
        void reportState();
      } catch (e) {
        last = 0;
        void reportState(e);
        // Offline or a server error: the next check tries again. Only a
        // missing subscription means that pushes no longer arrive.
        const reg = await navigator.serviceWorker
          .getRegistration("/")
          .catch(() => undefined);
        const sub = await reg?.pushManager.getSubscription().catch(() => null);
        if (!sub && navigator.onLine && isWanted()) setLoss("off");
      }
    };
    const onVisible = () => void check();
    // Turned on again, turned off on purpose, or signing out.
    const onChanged = () => setLoss(null);
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CHANGED_EVENT, onChanged);
    };
  }, []);

  return loss;
}

/**
 * Forgets this device's push subscription, on the server and in the browser.
 * Called before signing out, so a shared computer stops getting the previous
 * user's pushes. Never throws.
 */
export async function unlinkThisDevice(
  reason: "off" | "sign_out",
): Promise<void> {
  setWanted(false);
  try {
    if (!("serviceWorker" in navigator)) return;
    // A running sync could save the device again after it is removed here.
    if (syncing) {
      await Promise.race([
        syncing.catch(() => false),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      setWanted(false);
    }
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await logPushEvent(reason);
    await createClient().rpc("push_unsubscribe", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch {
    // Signing out must go on.
  }
}

/** Turns pushes off on this device, asked for by the user. */
export async function turnOffPush(): Promise<void> {
  await unlinkThisDevice("off");
  toast.success("Đã tắt thông báo trên thiết bị này");
}

/**
 * Asks for permission and turns pushes on; call it from a tap. Resolves to the
 * new state, or null when it failed (the error is shown).
 */
export async function turnOnPush(): Promise<"on" | "off" | "blocked" | null> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return permission === "denied" ? "blocked" : "off";
    }
    const reg = await registration();
    const sub =
      (await reg.pushManager.getSubscription()) ?? (await subscribe(reg));
    await saveSubscription(sub);
    setWanted(true);
    void logPushEvent("on");
    toast.success("Đã bật thông báo trên thiết bị này");
    return "on";
  } catch (e) {
    toast.error(friendlyError(e));
    return null;
  }
}

/** Push notifications on this device: current state and turning them on. */
export function usePushNotifications() {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!VAPID_PUBLIC_KEY || !("serviceWorker" in navigator)) {
      setState(isIos() && !isStandalone() ? "needs-install" : "unsupported");
      return;
    }
    if (!("PushManager" in window) || !("Notification" in window)) {
      setState(isIos() && !isStandalone() ? "needs-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("blocked");
      return;
    }
    try {
      setState((await syncSubscription()) ? "on" : "off");
    } catch {
      setState("unsupported");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    setBusy(true);
    const next = await turnOnPush();
    if (next) setState(next);
    setBusy(false);
  }, []);

  return { state, busy, enable };
}
