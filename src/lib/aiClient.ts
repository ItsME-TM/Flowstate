import { supabase } from "@/lib/supabase";

// Calls /api/ai with the signed-in account's token. The route only answers signed-in accounts that
// have the Tasks app, so the OpenRouter key can't be used by strangers.
// Returns null when there is no session (signed out, local-only mode) or the call fails,
// and the caller then uses its own on-device fallback. When today's AI calls are used up
// (the daily limit in src/lib/aiLimit.ts), onLimit gets the message to show.
export async function callAi<T>(
  body: Record<string, unknown>,
  options: { onLimit?: (message: string) => void } = {}
): Promise<T | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;

    const res = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const limited = (await res.json().catch(() => null)) as { limited?: boolean; error?: string } | null;
      if (limited?.limited && typeof limited.error === "string") options.onLimit?.(limited.error);
      return null;
    }
    if (!res.ok) return null;
    const json = await res.json();
    return json?.success ? (json.data as T) : null;
  } catch (e) {
    console.info("AI helper unavailable, using the on-device fallback:", e);
    return null;
  }
}
