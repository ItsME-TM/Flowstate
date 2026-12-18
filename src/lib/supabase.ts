import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { readAuthLink, type AuthLink } from "@/lib/authLinks";

// Accept a few names so the value can be saved in Vercel whichever way works:
// - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (current Supabase name)
// - NEXT_PUBLIC_SUPABASE_PUBLISHABLE     (no "KEY" in the name: avoids Vercel's secret-name warning)
// - NEXT_PUBLIC_SUPABASE_ANON_KEY        (legacy name)
// Each must be referenced literally so Next.js can inline it at build time.
const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const rawKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Trim whitespace and stray quotes that sometimes get pasted along with the value. */
function clean(value?: string): string | undefined {
  const v = value?.trim().replace(/^["']+|["']+$/g, "").trim();
  return v ? v : undefined;
}

function isHttpUrl(value?: string): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

const url = clean(rawUrl);
const anonKey = clean(rawKey);

if (url && !isHttpUrl(url)) {
  // Never crash the build/app over a bad env value: fall back to local-only mode.
  console.warn(
    "[FlowState] NEXT_PUBLIC_SUPABASE_URL is not a valid URL (expected https://<project-ref>.supabase.co). Cloud sync is disabled."
  );
}

/**
 * What an email link (password reset, sign-up confirmation) brought the user here for. Read before
 * the client below starts, because supabase-js signs the link in and clears the address bar.
 */
export const initialAuthLink: AuthLink =
  typeof window === "undefined" ? { kind: "none" } : readAuthLink(window.location.href);

/** null when the env vars are missing or invalid: the app then runs in local-only mode. */
export const supabase: SupabaseClient | null =
  isHttpUrl(url) && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

export const isCloudConfigured = supabase !== null;

/** The project's address and public key, for server routes that check a caller's sign-in. */
export const supabaseUrl: string | null = isHttpUrl(url) ? url : null;
export const supabasePublicKey: string | null = anonKey ?? null;
