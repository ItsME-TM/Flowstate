import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabasePublicKey, supabaseUrl } from "@/lib/supabase";
import { aiDailyLimit, aiLimitMessage, readAiTakeCall } from "@/lib/aiLimit";

// Only signed-in accounts that have the Tasks app may use this route, so the OpenRouter key
// can't be spent by anyone who finds the address. The browser sends its Supabase access token
// (src/lib/aiClient.ts); Supabase checks it and the database says whether the account has Tasks.
// Each account also has a daily limit (AI_DAILY_LIMIT, 30 by default; none for the admin), counted
// in the database (public.ai_take_call in supabase/account_and_ai_limit.sql).
// Long inputs are cut, and the answer is capped, so one call can't cost much.
const MAX_TEXT = 6000;
const MAX_TITLE = 300;
const MAX_NOTES = 2000;
const MAX_OUTPUT_TOKENS = 800;
// Tried in order when the chosen model is down or retired; the last always points at the newest Flash.
const BACKUP_MODELS = ["google/gemini-3.5-flash-lite", "~google/gemini-flash-latest"];

type CallerClient = SupabaseClient;

/** The caller's own Supabase client when they may use the AI helper, else null. */
async function aiCaller(req: Request): Promise<CallerClient | null> {
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token || !supabaseUrl || !supabasePublicKey) return null;
  const client = createClient(supabaseUrl, supabasePublicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: userData, error: userError } = await client.auth.getUser(token);
  if (userError || !userData.user) return null;
  const { data: hasTasks, error: accessError } = await client.rpc("has_app", { p_app: "tasks" });
  return !accessError && hasTasks === true ? client : null;
}

function clip(value: unknown, max: number): string | undefined {
  return typeof value === "string" ? value.slice(0, max) : undefined;
}

interface OpenRouterResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

export async function POST(req: Request) {
  try {
    const caller = await aiCaller(req);
    if (!caller) {
      return NextResponse.json(
        { success: false, fallback: true, error: "Sign in to use the AI helper" },
        { status: 401 }
      );
    }

    const apiKey = process.env.OPENROUTER_API_KEY;

    // If no API key is configured, tell client to fall back to local heuristics
    if (!apiKey) {
      return NextResponse.json({
        success: false,
        fallback: true,
        message: "OPENROUTER_API_KEY not configured. Using client-side local parser.",
      });
    }

    const body = await req.json();
    const action = body?.action;
    const text = clip(body?.text, MAX_TEXT);
    const title = clip(body?.title, MAX_TITLE);
    const notes = clip(body?.notes, MAX_NOTES);

    // Allow user to configure custom model via env var, default to fast & cheap text model
    const model = process.env.OPENROUTER_MODEL || BACKUP_MODELS[0];

    let systemPrompt = "";
    let userPrompt = "";

    if (action === "ramble") {
      if (!text || typeof text !== "string") {
        return NextResponse.json(
          { success: false, error: "Text is required for ramble extraction" },
          { status: 400 }
        );
      }

      systemPrompt = `You are FlowState AI, an elite productivity assistant. You parse raw, conversational voice brain-dumps and extract clear, atomic, actionable tasks.
Always respond with valid, raw JSON matching this schema:
{
  "tasks": [
    {
      "title": "Action-oriented task title (e.g. 'Draft Q3 financial report')",
      "durationMinutes": 30, // estimated minutes (integer 5-180)
      "dueDateOffsetDays": 0, // 0 for today, 1 for tomorrow, 7 for next week, etc.
      "priority": 2 // 1 = Critical/Urgent, 2 = High/Important, 3 = Normal, 4 = Low
    }
  ]
}
Do NOT wrap your output in markdown code blocks or add conversational prose. Return only raw JSON.`;

      userPrompt = `Brain dump:\n"${text}"`;
    } else if (action === "breakdown") {
      if (!title || typeof title !== "string") {
        return NextResponse.json(
          { success: false, error: "Title is required for task breakdown" },
          { status: 400 }
        );
      }

      systemPrompt = `You are FlowState AI, an elite productivity coach. Break down the user's high-level goal into 3 to 5 concrete, actionable, atomic subtasks.
Always respond with valid, raw JSON matching this schema:
{
  "subtasks": [
    "Actionable step 1 starting with strong verb",
    "Actionable step 2...",
    "Actionable step 3..."
  ]
}
Keep each subtask concise, highly specific, and manageable in 15-45 minutes. Do NOT wrap output in markdown code blocks or add conversational prose. Return only raw JSON.`;

      userPrompt = `Goal: "${title}"${notes ? `\nContext/Notes: "${notes}"` : ""}`;
    } else {
      return NextResponse.json(
        { success: false, error: "Invalid action. Supported actions: 'ramble', 'breakdown'" },
        { status: 400 }
      );
    }

    // Count this call against the account's daily limit before spending anything.
    const limit = aiDailyLimit(process.env.AI_DAILY_LIMIT);
    const { data: takeData, error: takeError } = await caller.rpc("ai_take_call", { p_daily_limit: limit });
    const take = readAiTakeCall(takeData, takeError);
    if (take.kind === "limited") {
      return NextResponse.json(
        { success: false, fallback: true, limited: true, error: aiLimitMessage(take.limit) },
        { status: 429 }
      );
    }
    if (take.kind === "unavailable") {
      console.warn("AI limit check failed:", takeError?.code, takeError?.message);
      return NextResponse.json(
        { success: false, fallback: true, error: "Couldn't check today's AI limit" },
        { status: 503 }
      );
    }
    if (take.kind === "not_set_up") {
      console.warn("AI daily limit is off: run supabase/account_and_ai_limit.sql to switch it on.");
    }

    // Call OpenRouter API
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
        "X-Title": "FlowState",
      },
      body: JSON.stringify({
        model,
        models: [...new Set([model, ...BACKUP_MODELS])],
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: MAX_OUTPUT_TOKENS,
        response_format: { type: "json_object" },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn("OpenRouter API error:", response.status, errText);
      return NextResponse.json({
        success: false,
        fallback: true,
        error: `OpenRouter returned status ${response.status}`,
      });
    }

    const data: OpenRouterResponse = await response.json();
    const rawContent = data.choices?.[0]?.message?.content?.trim() || "";

    // Clean any markdown backticks if model wrapped JSON
    const cleaned = rawContent
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    try {
      const parsedJson = JSON.parse(cleaned);
      return NextResponse.json({
        success: true,
        model,
        data: parsedJson,
      });
    } catch {
      console.warn("Failed to parse JSON from OpenRouter output:", rawContent);
      return NextResponse.json({
        success: false,
        fallback: true,
        error: "Invalid JSON response from model",
      });
    }
  } catch (error: unknown) {
    console.error("OpenRouter route exception:", error);
    return NextResponse.json({
      success: false,
      fallback: true,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
}
