// The AI helper's daily limit (see supabase/account_and_ai_limit.sql). /api/ai asks the database
// to count each call with public.ai_take_call(limit) before it calls OpenRouter, so one account
// can't run up the OpenRouter bill. The admin has no limit.

export const DEFAULT_AI_DAILY_LIMIT = 30;

/** Calls a day per account: AI_DAILY_LIMIT when it is a whole number from 0 to 1000, else 30. */
export function aiDailyLimit(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return DEFAULT_AI_DAILY_LIMIT;
  const n = Number(value);
  return n <= 1000 ? n : DEFAULT_AI_DAILY_LIMIT;
}

export type AiLimitResult =
  | { kind: "allowed" }
  // The database file hasn't been run yet: the helper works as before, without a limit.
  | { kind: "not_set_up" }
  | { kind: "limited"; limit: number }
  // The count couldn't be checked: the app uses its on-device helper this time.
  | { kind: "unavailable" };

interface RpcError {
  code?: string;
  message?: string;
}

/** Reads the answer of public.ai_take_call. */
export function readAiTakeCall(data: unknown, error: RpcError | null): AiLimitResult {
  if (error) {
    // PostgREST can't find the function (PGRST202), or Postgres doesn't have it (42883).
    if (error.code === "PGRST202" || error.code === "42883") return { kind: "not_set_up" };
    return { kind: "unavailable" };
  }
  if (!data || typeof data !== "object") return { kind: "unavailable" };
  const answer = data as { allowed?: unknown; limit?: unknown };
  if (answer.allowed === true) return { kind: "allowed" };
  if (answer.allowed === false) {
    const limit = typeof answer.limit === "number" ? answer.limit : DEFAULT_AI_DAILY_LIMIT;
    return { kind: "limited", limit };
  }
  return { kind: "unavailable" };
}

/** What the person sees when today's AI calls are used up. */
export function aiLimitMessage(limit: number): string {
  if (limit <= 0) return "The AI helper is switched off for your account, so Flow State used its simpler on-device helper.";
  return `You've used today's ${limit} AI helps, so Flow State used its simpler on-device helper. More tomorrow.`;
}
