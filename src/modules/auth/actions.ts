"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** The page to open after signing in; only paths inside this app. */
function safeNext(next: string): string {
  if (!next.startsWith("/")) return "/";
  try {
    const url = new URL(next, "http://app.invalid");
    const path = url.pathname + url.search;
    return url.origin === "http://app.invalid" && !path.startsWith("//")
      ? path
      : "/";
  } catch {
    return "/";
  }
}

export async function signIn(_prev: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: error.message };
  }

  // Activity log for the admin accounts page (0021). Best effort: a missing
  // table or a failed insert must never block signing in.
  try {
    await supabase.from("user_activity").insert({ kind: "login" });
  } catch {
    // ignore
  }

  redirect(safeNext(String(formData.get("next") ?? "")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
