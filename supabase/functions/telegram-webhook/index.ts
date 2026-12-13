// Telegram bot webhook: Telegram POSTs every message / button tap here the moment it happens.
// All the bot logic lives in the database (public.telegram_webhook in supabase/telegram_reminders.sql),
// which also checks the secret Telegram sends in X-Telegram-Bot-Api-Secret-Token.
// Deployed with verify_jwt = false (Telegram sends no Supabase JWT). Switch the bot to it with:
//   select public.telegram_use_webhook('https://<project-ref>.supabase.co/functions/v1/telegram-webhook');
import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("ok");

  const secret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const { error } = await supabase.rpc("telegram_webhook", { p_secret: secret, p_update: update });
  if (error) {
    if (error.code === "42501") return new Response("forbidden", { status: 403 });
    // Anything else: log it, but answer 200 so Telegram doesn't keep retrying the same update.
    console.error("telegram_webhook failed:", error.message);
  }
  return new Response("ok");
});
