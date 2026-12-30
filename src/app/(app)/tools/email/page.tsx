import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EmailWorkspace } from "@/modules/tools/email/email-workspace";

export default async function EmailComposerPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;

  if (!userId) redirect("/login");

  return <EmailWorkspace userId={userId} />;
}
