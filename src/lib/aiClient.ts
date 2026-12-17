import { supabase } from "@/lib/supabase";

// Calls /api/ai with the signed-in account's token. The route only answers signed-in accounts that
// have the Tasks app, so the OpenRouter key can't be used by strangers.
// Returns null when there is no session (signed out, local-only mode) or the call fails,
// and the caller then uses its own on-device fallback.
export async function callAi<T>(body: Record<string, unknown>): Promise<T | null> {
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
    if (!res.ok) return null;
    const json = await res.json();
    return json?.success ? (json.data as T) : null;
  } catch (e) {
    console.info("AI helper unavailable, using the on-device fallback:", e);
    return null;
  }
}
