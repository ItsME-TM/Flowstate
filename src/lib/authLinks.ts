// Small helpers for the sign-in screens. No imports, so they can be tested on their own
// (src/lib/authLinks.test.ts, run with `node --experimental-strip-types --test src/lib`).

/** The shortest password Flow State accepts for a new account or a new password. */
export const MIN_PASSWORD_LENGTH = 8;

export type AuthLink =
  | { kind: "none" }
  /** A "reset your password" email link: show the set-a-new-password screen. */
  | { kind: "recovery" }
  /** An email link that Supabase refused (expired, already used, or wrong). */
  | { kind: "error"; code: string; message: string };

function linkParams(href: string): URLSearchParams {
  const params = new URLSearchParams();
  try {
    const url = new URL(href);
    // Implicit flow puts everything after "#"; PKCE flow and some errors use "?".
    url.searchParams.forEach((value, key) => params.set(key, value));
    new URLSearchParams(url.hash.replace(/^#/, "")).forEach((value, key) => params.set(key, value));
  } catch {
    /* not a URL: nothing to read */
  }
  return params;
}

/**
 * What an email link brought the user here for. Read once, as the page loads, before supabase-js
 * clears the address bar.
 */
export function readAuthLink(href: string): AuthLink {
  const params = linkParams(href);
  const code = params.get("error_code") || params.get("error");
  if (code) {
    return { kind: "error", code, message: linkErrorMessage(code, params.get("type")) };
  }
  if (params.get("type") === "recovery") return { kind: "recovery" };
  return { kind: "none" };
}

function linkErrorMessage(code: string, type: string | null): string {
  const what = type === "recovery" ? "reset link" : "email link";
  if (code === "otp_expired" || code === "access_denied") {
    return `That ${what} has expired or was already used. Ask for a new one below.`;
  }
  return `That ${what} didn't work. Ask for a new one below.`;
}

/** True when the address still carries an email link's details (so it can be cleaned up). */
export function hasAuthLinkDetails(href: string): boolean {
  const params = linkParams(href);
  return ["access_token", "refresh_token", "type", "error", "error_code", "error_description"].some((key) =>
    params.has(key)
  );
}

/** The address without the email link's details, for history.replaceState. */
export function stripAuthLinkDetails(href: string): string {
  try {
    const url = new URL(href);
    for (const key of ["error", "error_code", "error_description", "type", "code"]) url.searchParams.delete(key);
    url.hash = "";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

/** Checks a new password and its repeat. Returns what to fix, or null when it's fine. */
export function checkNewPassword(password: string, repeat: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.trim().length === 0) return "A password can't be only spaces.";
  if (password !== repeat) return "The two passwords don't match.";
  return null;
}

/** Turns Supabase Auth's messages into plain words for the sign-in screens. */
export function friendlyAuthError(message: string, code?: string): string {
  const lower = `${code ?? ""} ${message}`.toLowerCase();
  if (lower.includes("invalid login credentials") || lower.includes("invalid_credentials")) {
    return "Wrong email or password.";
  }
  if (lower.includes("email not confirmed") || lower.includes("email_not_confirmed")) {
    return "Confirm your email first (check your inbox, and spam), then sign in.";
  }
  if (lower.includes("already registered") || lower.includes("user_already_exists")) {
    return "That email already has an account. Sign in instead.";
  }
  if (lower.includes("email_address_not_authorized") || lower.includes("not authorized")) {
    return "Flow State can't send email to that address yet. Ask the admin to finish the email setup.";
  }
  if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit")) {
    return "Too many emails were sent just now. Try again in an hour.";
  }
  const wait = /after (\d+) seconds?/.exec(lower);
  if (wait || lower.includes("over_request_rate_limit")) {
    return wait ? `Please wait ${wait[1]} seconds, then try again.` : "Too many tries. Wait a minute, then try again.";
  }
  if (lower.includes("same_password") || lower.includes("different from the old")) {
    return "That's your current password. Pick a new one.";
  }
  if (lower.includes("weak_password") || lower.includes("password should")) {
    return `That password is too easy to guess. Use at least ${MIN_PASSWORD_LENGTH} characters, mixing letters and numbers.`;
  }
  if (lower.includes("reauthentication")) {
    return "For safety, sign out and sign back in, then change your password.";
  }
  if (lower.includes("session_not_found") || lower.includes("auth session missing")) {
    return "This reset link has run out. Ask for a new one from the sign-in screen.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "Can't reach the server. Check your connection, or continue offline.";
  }
  if (lower.includes("invalid email") || lower.includes("email_address_invalid")) {
    return "That email address doesn't look right.";
  }
  return message;
}
