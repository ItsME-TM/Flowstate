import { NextResponse } from "next/server";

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
    const { action, text, title, notes } = body;

    // Allow user to configure custom model via env var, default to fast & cheap text model
    const model = process.env.OPENROUTER_MODEL || "google/gemini-2.0-flash-001";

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
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.3,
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
