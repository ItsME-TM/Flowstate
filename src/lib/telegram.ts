import { supabase } from "@/lib/supabase";

export interface TelegramStatus {
  bot_username: string | null;
  linked: boolean;
  enabled: boolean;
  timezone: string | null;
  send_hour: number | null;
}

function client() {
  if (!supabase) throw new Error("Cloud sync isn't set up, so Telegram reminders aren't available.");
  return supabase;
}

export async function getTelegramStatus(): Promise<TelegramStatus> {
  const { data, error } = await client().rpc("telegram_my_status");
  if (error) throw error;
  return data as TelegramStatus;
}

/** One-time link that opens the bot; tapping Start there connects this account's chat. */
export async function createTelegramLink(): Promise<string> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { data, error } = await client().rpc("telegram_create_link_code", { p_timezone: timezone });
  if (error) throw error;
  const { code, bot_username } = data as { code: string; bot_username: string | null };
  if (!bot_username) throw new Error("The Telegram bot isn't set up yet. Try again in a minute.");
  return `https://t.me/${bot_username}?start=${code}`;
}

export async function updateTelegramSettings(updates: {
  sendHour?: number;
  timezone?: string;
  enabled?: boolean;
}) {
  const { error } = await client().rpc("telegram_update_my_settings", {
    p_send_hour: updates.sendHour ?? null,
    p_timezone: updates.timezone ?? null,
    p_enabled: updates.enabled ?? null,
  });
  if (error) throw error;
}

export async function unlinkTelegram() {
  const { error } = await client().rpc("telegram_unlink_me");
  if (error) throw error;
}

export async function sendTelegramTest() {
  const { error } = await client().rpc("telegram_send_my_test");
  if (error) throw error;
}

export interface UfcReminderStatus {
  /** Reminders for UFC events are on for this account. */
  on: boolean;
  /** This account has a Telegram chat linked and reminders enabled. */
  linked: boolean;
}

/** Fails when the UFC reminder setup isn't in the database yet; the switch then stays hidden. */
export async function getUfcReminders(): Promise<UfcReminderStatus> {
  const { data, error } = await client().rpc("ufc_my_reminders");
  if (error) throw error;
  return data as UfcReminderStatus;
}

export async function setUfcReminders(on: boolean) {
  const { error } = await client().rpc("ufc_set_my_reminders", { p_on: on });
  if (error) throw error;
}

export interface FreeGameAlertStatus {
  /** Telegram alerts for new free games are on for this account. */
  on: boolean;
  /** This account has a Telegram chat linked and reminders enabled. */
  linked: boolean;
  /** When the twice-daily check last saved the list (null before its first run). */
  lastCheck: string | null;
}

/** Fails when the free games setup isn't in the database yet; the switch then stays hidden. */
export async function getFreeGameAlerts(): Promise<FreeGameAlertStatus> {
  const { data, error } = await client().rpc("free_games_my_alerts");
  if (error) throw error;
  return data as FreeGameAlertStatus;
}

export async function setFreeGameAlerts(on: boolean) {
  const { error } = await client().rpc("free_games_set_my_alerts", { p_on: on });
  if (error) throw error;
}

export interface TechNewsDailyStatus {
  /** The morning top 3 is on for this account. */
  on: boolean;
  /** This account has a Telegram chat linked and reminders enabled. */
  linked: boolean;
}

/** Fails when the tech news setup isn't in the database yet; the switch then stays hidden. */
export async function getTechNewsDaily(): Promise<TechNewsDailyStatus> {
  const { data, error } = await client().rpc("tech_news_my_daily");
  if (error) throw error;
  return data as TechNewsDailyStatus;
}

export async function setTechNewsDaily(on: boolean) {
  const { error } = await client().rpc("tech_news_set_my_daily", { p_on: on });
  if (error) throw error;
}
