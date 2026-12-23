// Server-only helpers for the push routes (/api/push, /api/push/digest),
// which the database calls through pg_net with `x-push-secret`. Never import
// it from "use client" code: it handles the VAPID private key.
import { timingSafeEqual } from "node:crypto";
import webpush, { WebPushError } from "web-push";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export type PushConfig = { secret: string; publicKey: string; privateKey: string };

export type PushDevice = { id: string; endpoint: string; p256dh: string; auth: string };

export type PushPayload = { title: string; body: string; url: string; tag: string };

/** Push env variables, or null when push is not set up on this deployment. */
export function pushConfig(): PushConfig | null {
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  return secret && publicKey && privateKey ? { secret, publicKey, privateKey } : null;
}

/** Constant-time check of the `x-push-secret` header. */
export function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** True while an auth account is banned (a disabled account). */
export function isBanned(bannedUntil: string | null | undefined): boolean {
  return !!bannedUntil && Date.parse(bannedUntil) > Date.now();
}

/**
 * Sends one payload to every device and forgets the devices the push service
 * says are gone (404 / 410). Returns how many pushes were accepted.
 */
export async function sendToDevices(
  db: AdminClient,
  config: PushConfig,
  devices: PushDevice[],
  payload: PushPayload,
): Promise<{ sent: number; removed: number }> {
  const subject = process.env.VAPID_SUBJECT || "https://mhs-work.vercel.app";
  const body = JSON.stringify(payload);
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification(
          { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
          body,
          {
            TTL: 24 * 60 * 60,
            urgency: "high",
            vapidDetails: {
              subject,
              publicKey: config.publicKey,
              privateKey: config.privateKey,
            },
          },
        );
        sent++;
      } catch (e) {
        // 404 / 410: the device was unsubscribed or the app removed.
        if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) {
          gone.push(d.id);
        } else {
          console.error("web push", d.endpoint.slice(0, 60), e);
        }
      }
    }),
  );
  if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
  return { sent, removed: gone.length };
}
