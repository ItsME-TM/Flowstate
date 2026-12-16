import { supabase } from "@/lib/supabase";
import type { GameEntry } from "@/types/games";

// Friends in the game tracker (see supabase/game_friends.sql). Everything goes through database
// functions, so an account only ever sees the emails and games of people it is friends with.

export interface GameFriend {
  user_id: string;
  email: string;
  status: "pending" | "accepted";
  /** true: they sent you the request; false: you sent it (or, once accepted, you asked first). */
  incoming: boolean;
  playing: number | null;
  finished: number | null;
  since: string;
}

export type SendResult =
  | "sent"
  | "accepted"
  | "already_sent"
  | "already_friends"
  | "not_found"
  | "self"
  | "too_many";

function client() {
  if (!supabase)
    throw new Error("Cloud sync isn't set up, so friends aren't available.");
  return supabase;
}

function friendlyError(
  error: { message?: string } | null,
  fallback: string,
): Error {
  const message = error?.message ?? "";
  if (/fetch|network|Failed to/i.test(message))
    return new Error("You're offline. Friends need a connection.");
  if (/game_friend|function .* does not exist|schema cache/i.test(message)) {
    return new Error("Friends aren't switched on in the database yet.");
  }
  return new Error(message || fallback);
}

export async function listGameFriends(): Promise<GameFriend[]> {
  const { data, error } = await client().rpc("game_friends_list");
  if (error) throw friendlyError(error, "Couldn't load your friends.");
  return (data ?? []) as GameFriend[];
}

export async function sendGameFriendRequest(
  email: string,
): Promise<SendResult> {
  const { data, error } = await client().rpc("game_friend_send", {
    p_email: email,
  });
  if (error) throw friendlyError(error, "Couldn't send the request.");
  return data as SendResult;
}

export async function respondToGameFriend(
  userId: string,
  accept: boolean,
): Promise<void> {
  const { error } = await client().rpc("game_friend_respond", {
    p_other: userId,
    p_accept: accept,
  });
  if (error) throw friendlyError(error, "Couldn't answer the request.");
}

export async function removeGameFriend(userId: string): Promise<void> {
  const { error } = await client().rpc("game_friend_remove", {
    p_other: userId,
  });
  if (error) throw friendlyError(error, "Couldn't remove them.");
}

/** A friend's games, read-only (their notes are left out). */
export async function getFriendLibrary(userId: string): Promise<GameEntry[]> {
  const { data, error } = await client().rpc("game_friend_library", {
    p_friend: userId,
  });
  if (error) throw friendlyError(error, "Couldn't load their games.");
  return (
    (data ?? []) as {
      id: string;
      data: Partial<GameEntry>;
      updated_at: string;
    }[]
  )
    .filter((row) => row.data && typeof row.data.title === "string")
    .map((row) => ({
      ...(row.data as GameEntry),
      id: row.id,
      status: row.data.status === "finished" ? "finished" : "playing",
      createdAt: row.data.createdAt ?? row.updated_at,
      updatedAt: row.data.updatedAt ?? row.updated_at,
    }));
}

export const SEND_MESSAGES: Record<SendResult, string> = {
  sent: "Request sent. They'll see it in their Friends list.",
  accepted: "They had already asked you, so you're now friends.",
  already_sent: "You've already sent them a request.",
  already_friends: "You're already friends.",
  not_found: "No one with the game tracker uses that email.",
  self: "That's your own email.",
  too_many: "You have 30 requests waiting. Cancel some before sending more.",
};

/** A short name for a friend: the part of their email before the @. */
export function friendName(email: string): string {
  return email.split("@")[0] || email;
}
