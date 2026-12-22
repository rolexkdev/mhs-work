// Sends one bell notification as a web push to every device of its
// recipient. Called only by the database (0037, pg_net) with the header
// `x-push-secret: PUSH_WEBHOOK_SECRET`. Body: { notification_id }.
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import webpush, { WebPushError } from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushText } from "@/modules/notifications/push-text";
import type { AppNotification } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!secret || !publicKey || !privateKey) {
    return NextResponse.json({ message: "Push is not configured" }, { status: 503 });
  }
  if (!sameSecret(req.headers.get("x-push-secret"), secret)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const { notification_id: id } = (await req.json().catch(() => ({}))) as {
    notification_id?: string;
  };
  if (!id) return NextResponse.json({ message: "Missing notification_id" }, { status: 400 });

  const db = createAdminClient();
  const { data: n, error } = await db
    .from("notifications")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ message: error.message }, { status: 500 });
  if (!n || n.read_at) return NextResponse.json({ sent: 0 });
  const notification = n as AppNotification;

  const [devicesRes, { data: actor }, { data: account }] = await Promise.all([
    db
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", notification.user_id),
    notification.actor_id
      ? db
          .from("profiles")
          .select("full_name, email")
          .eq("id", notification.actor_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db.auth.admin.getUserById(notification.user_id),
  ]);
  if (devicesRes.error) {
    return NextResponse.json({ message: devicesRes.error.message }, { status: 500 });
  }
  const devices = devicesRes.data;
  const bannedUntil = account?.user?.banned_until;
  if (!devices?.length || (bannedUntil && Date.parse(bannedUntil) > Date.now())) {
    return NextResponse.json({ sent: 0 });
  }

  const actorName = actor?.full_name?.trim() || actor?.email || "Ai đó";
  const payload = JSON.stringify({
    ...pushText(notification, actorName),
    url: notification.task_id ? `/tasks?task=${notification.task_id}` : "/",
    // Several pushes about one task replace each other on the device.
    tag: notification.task_id ?? notification.id,
  });

  const subject = process.env.VAPID_SUBJECT || "https://mhs-work.vercel.app";
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification(
          { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
          payload,
          {
            TTL: 24 * 60 * 60,
            urgency: "high",
            vapidDetails: { subject, publicKey, privateKey },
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

  return NextResponse.json({ sent, removed: gone.length });
}
