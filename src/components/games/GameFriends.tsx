"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  Clock,
  Gamepad2,
  Loader2,
  RefreshCw,
  Star,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { GameEntry, GameStatus } from "@/types/games";
import { useAuth } from "@/context/AuthContext";
import { Portal } from "@/components/Portal";
import { CoverImage } from "@/components/shared/CoverImage";
import { gameCoverStore } from "@/lib/coverCache";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import {
  SEND_MESSAGES,
  friendName,
  getFriendLibrary,
  listGameFriends,
  removeGameFriend,
  respondToGameFriend,
  sendGameFriendRequest,
  type GameFriend,
} from "@/lib/gameFriends";

function formatDay(day?: string): string {
  if (!day) return "";
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

function Avatar({ email, size = "md" }: { email: string; size?: "md" | "lg" }) {
  return (
    <div
      className={cn(
        "rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-600 flex items-center justify-center font-extrabold text-white flex-shrink-0 uppercase",
        size === "lg" ? "w-12 h-12 text-lg" : "w-9 h-9 text-sm",
      )}
    >
      {friendName(email).slice(0, 1)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header button: opens Friends, with a dot for requests waiting on you
// ---------------------------------------------------------------------------

export function FriendsButton({
  onClick,
  refreshKey,
}: {
  onClick: () => void;
  refreshKey: number;
}) {
  const { user, cloudConfigured } = useAuth();
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    if (!user || !cloudConfigured) return;
    let cancelled = false;
    listGameFriends()
      .then((list) => {
        if (!cancelled)
          setWaiting(
            list.filter((f) => f.status === "pending" && f.incoming).length,
          );
      })
      .catch(() => {
        /* offline or not set up yet: no badge */
      });
    return () => {
      cancelled = true;
    };
  }, [user, cloudConfigured, refreshKey]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex items-center gap-1.5 px-3 py-2 rounded-full bg-neutral-900 border border-neutral-800 hover:border-violet-500/60 text-xs font-bold"
      aria-label={
        waiting
          ? `Friends, ${waiting} request${waiting > 1 ? "s" : ""} waiting`
          : "Friends"
      }
    >
      <Users className="w-4 h-4" />
      <span className="hidden sm:inline">Friends</span>
      {waiting > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-fuchsia-500 text-[10px] font-extrabold flex items-center justify-center">
          {waiting}
        </span>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Friends screen: add by email, requests, friends list, and a friend's library
// ---------------------------------------------------------------------------

export function FriendsScreen({ onClose }: { onClose: () => void }) {
  const { user, cloudConfigured } = useAuth();
  const [friends, setFriends] = useState<GameFriend[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; good: boolean } | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openFriend, setOpenFriend] = useState<GameFriend | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFriends(await listGameFriends());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Load once when the screen opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user && cloudConfigured) void load();
  }, [user, cloudConfigured, load]);

  const incoming = friends.filter((f) => f.status === "pending" && f.incoming);
  const outgoing = friends.filter((f) => f.status === "pending" && !f.incoming);
  const accepted = friends.filter((f) => f.status === "accepted");

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!value || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const result = await sendGameFriendRequest(value);
      const good = result === "sent" || result === "accepted";
      setNotice({ text: SEND_MESSAGES[result], good });
      if (good) setEmail("");
      await load();
    } catch (err) {
      setNotice({ text: errorText(err), good: false });
    } finally {
      setSending(false);
    }
  };

  const act = async (friend: GameFriend, action: () => Promise<void>) => {
    setBusyId(friend.user_id);
    setNotice(null);
    try {
      await action();
      await load();
    } catch (err) {
      setNotice({ text: errorText(err), good: false });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 24 }}
        transition={{ duration: 0.25, ease: IOS_EASE }}
        className="fixed inset-0 z-40 flex flex-col bg-neutral-950 text-white"
      >
        <header className="flex-shrink-0 flex items-center gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
          <button
            type="button"
            onClick={onClose}
            className="p-2 -ml-2 rounded-full text-neutral-300 hover:text-white hover:bg-neutral-900"
            aria-label="Back to your games"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight">
              Friends
            </h1>
            <p className="text-[10px] lg:text-xs text-neutral-400">
              See what your friends are playing and have finished
            </p>
          </div>
          {user && cloudConfigured && (
            <button
              type="button"
              onClick={() => void load()}
              className="p-2 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-900"
              aria-label="Refresh"
            >
              <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
            </button>
          )}
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
          <div className="max-w-2xl mx-auto w-full px-4 lg:px-8 pt-4 pb-24 space-y-5">
            {!cloudConfigured || !user ? (
              <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
                <Users className="w-10 h-10 mx-auto text-neutral-700" />
                <p className="text-sm font-bold mt-3">Sign in to add friends</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Friends see each other&apos;s games through your account, so
                  this needs you signed in.
                </p>
              </div>
            ) : (
              <>
                {/* Add by email */}
                <form
                  onSubmit={send}
                  className="p-4 rounded-2xl bg-neutral-900/70 border border-neutral-800 space-y-2"
                >
                  <label
                    htmlFor="friend-email"
                    className="text-[11px] font-semibold text-neutral-400"
                  >
                    Add a friend by their Flow State email
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="friend-email"
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      autoCapitalize="none"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="friend@example.com"
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
                    />
                    <button
                      type="submit"
                      disabled={!email.trim() || sending}
                      className="flex items-center gap-1.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-bold"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserPlus className="w-4 h-4" />
                      )}
                      Send
                    </button>
                  </div>
                  {notice && (
                    <p
                      className={cn(
                        "text-xs",
                        notice.good ? "text-emerald-400" : "text-amber-300",
                      )}
                    >
                      {notice.text}
                    </p>
                  )}
                </form>

                {error && (
                  <div className="p-4 rounded-2xl border border-red-900/60 bg-red-950/30 text-xs text-red-300 flex items-center justify-between gap-3">
                    <span>{error}</span>
                    <button
                      type="button"
                      onClick={() => void load()}
                      className="font-bold underline"
                    >
                      Try again
                    </button>
                  </div>
                )}

                {incoming.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs font-bold text-neutral-400">
                      Requests for you
                    </h2>
                    {incoming.map((f) => (
                      <div
                        key={f.user_id}
                        className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-900 border border-fuchsia-500/30"
                      >
                        <Avatar email={f.email} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold truncate">
                            {friendName(f.email)}
                          </p>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {f.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === f.user_id}
                          onClick={() =>
                            act(f, () => respondToGameFriend(f.user_id, true))
                          }
                          className="flex items-center gap-1 px-3 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyId === f.user_id}
                          onClick={() =>
                            act(f, () => respondToGameFriend(f.user_id, false))
                          }
                          className="p-2 rounded-full bg-neutral-800 text-neutral-400 hover:text-white disabled:opacity-40"
                          aria-label={`Decline ${f.email}`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </section>
                )}

                <section className="space-y-2">
                  <h2 className="text-xs font-bold text-neutral-400">
                    Your friends{accepted.length ? ` (${accepted.length})` : ""}
                  </h2>
                  {loading && friends.length === 0 ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="w-5 h-5 animate-spin text-neutral-500" />
                    </div>
                  ) : accepted.length === 0 ? (
                    <p className="text-xs text-neutral-500 px-1">
                      No friends yet. Send a request with their email, and once
                      they accept you can open their library.
                    </p>
                  ) : (
                    accepted.map((f) => (
                      <button
                        key={f.user_id}
                        type="button"
                        onClick={() => setOpenFriend(f)}
                        className="w-full flex items-center gap-3 p-3 rounded-2xl bg-neutral-900 border border-neutral-800 hover:border-violet-500/50 text-left"
                      >
                        <Avatar email={f.email} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold truncate">
                            {friendName(f.email)}
                          </p>
                          <p className="text-[11px] text-neutral-400">
                            {f.playing ?? 0} playing · {f.finished ?? 0}{" "}
                            finished
                          </p>
                        </div>
                        <Gamepad2 className="w-4 h-4 text-neutral-600" />
                      </button>
                    ))
                  )}
                </section>

                {outgoing.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs font-bold text-neutral-400">
                      Waiting for them to accept
                    </h2>
                    {outgoing.map((f) => (
                      <div
                        key={f.user_id}
                        className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-900/60 border border-neutral-800"
                      >
                        <Avatar email={f.email} />
                        <p className="min-w-0 flex-1 text-xs text-neutral-300 truncate">
                          {f.email}
                        </p>
                        <button
                          type="button"
                          disabled={busyId === f.user_id}
                          onClick={() =>
                            act(f, () => removeGameFriend(f.user_id))
                          }
                          className="px-3 py-1.5 rounded-full bg-neutral-800 text-[11px] font-bold text-neutral-300 hover:text-white disabled:opacity-40"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        </main>

        <AnimatePresence>
          {openFriend && (
            <FriendLibrary
              key={openFriend.user_id}
              friend={openFriend}
              onClose={() => setOpenFriend(null)}
              onRemoved={() => {
                setOpenFriend(null);
                void load();
              }}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </Portal>
  );
}

// ---------------------------------------------------------------------------
// One friend's library, read-only
// ---------------------------------------------------------------------------

function FriendGameCard({ game }: { game: GameEntry }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: IOS_EASE }}
      className="rounded-2xl overflow-hidden border border-neutral-800 bg-neutral-900"
    >
      <div className="relative aspect-[2/3] w-full">
        <CoverImage
          store={gameCoverStore}
          key={game.cover?.urls.join("|") ?? "none"}
          title={game.title}
          urls={game.cover?.urls}
          className="absolute inset-0 w-full h-full"
        />
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-2.5">
          <p className="text-[13px] font-bold text-white leading-tight line-clamp-2">
            {game.title}
          </p>
          <div className="flex items-center gap-1.5 mt-1 text-[10px] text-neutral-300">
            {game.platform && <span className="truncate">{game.platform}</span>}
            {game.status === "finished" && game.rating ? (
              <span className="flex items-center gap-0.5 text-amber-300 font-bold">
                <Star className="w-2.5 h-2.5 fill-current" />
                {game.rating}
              </span>
            ) : null}
            {game.hours ? (
              <span className="font-mono">{game.hours}h</span>
            ) : null}
          </div>
        </div>
        {game.status === "finished" && (
          <div className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/90 text-[10px] font-bold text-white">
            <Trophy className="w-2.5 h-2.5" />
            {game.finishedOn ? formatDay(game.finishedOn) : "Done"}
          </div>
        )}
        {game.status === "playing" && game.startedOn && (
          <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-black/70 text-[10px] font-bold text-white">
            Since {formatDay(game.startedOn)}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function FriendLibrary({
  friend,
  onClose,
  onRemoved,
}: {
  friend: GameFriend;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [games, setGames] = useState<GameEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GameStatus>("playing");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setGames(await getFriendLibrary(friend.user_id));
    } catch (e) {
      setError(errorText(e));
    }
  }, [friend.user_id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const playing = useMemo(
    () =>
      (games ?? [])
        .filter((g) => g.status === "playing")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [games],
  );
  const finished = useMemo(
    () =>
      (games ?? [])
        .filter((g) => g.status === "finished")
        .sort(
          (a, b) =>
            (b.finishedOn ?? "").localeCompare(a.finishedOn ?? "") ||
            b.updatedAt.localeCompare(a.updatedAt),
        ),
    [games],
  );
  const totalHours = Math.round(
    (games ?? []).reduce((sum, g) => sum + (g.hours ?? 0), 0),
  );
  const list = tab === "playing" ? playing : finished;

  const remove = async () => {
    setRemoving(true);
    try {
      await removeGameFriend(friend.user_id);
      onRemoved();
    } catch (e) {
      setError(errorText(e));
      setRemoving(false);
    }
  };

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 24 }}
        transition={{ duration: 0.25, ease: IOS_EASE }}
        className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white"
      >
        <header className="flex-shrink-0 flex items-center gap-3 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
          <button
            type="button"
            onClick={onClose}
            className="p-2 -ml-2 rounded-full text-neutral-300 hover:text-white hover:bg-neutral-900"
            aria-label="Back to friends"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <Avatar email={friend.email} />
          <div className="min-w-0 flex-1">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">
              {friendName(friend.email)}
            </h1>
            <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
              {friend.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className="p-2 rounded-full text-neutral-500 hover:text-red-400 hover:bg-neutral-900"
            aria-label={`Remove ${friendName(friend.email)} as a friend`}
          >
            <UserMinus className="w-4 h-4" />
          </button>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
          <div className="max-w-5xl mx-auto w-full px-4 lg:px-8 pt-4 pb-24 space-y-4">
            {confirmRemove && (
              <div className="p-4 rounded-2xl border border-red-900/60 bg-red-950/30 space-y-3">
                <p className="text-xs text-red-200">
                  Remove {friendName(friend.email)} as a friend? You&apos;ll
                  stop seeing each other&apos;s games.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={remove}
                    disabled={removing}
                    className="px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-500 disabled:opacity-40 text-xs font-bold"
                  >
                    {removing ? "Removing…" : "Remove"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="px-3 py-1.5 rounded-full bg-neutral-800 text-xs font-bold"
                  >
                    Keep
                  </button>
                </div>
              </div>
            )}

            {error ? (
              <div className="p-4 rounded-2xl border border-red-900/60 bg-red-950/30 text-xs text-red-300 flex items-center justify-between gap-3">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="font-bold underline"
                >
                  Try again
                </button>
              </div>
            ) : games === null ? (
              <div className="flex justify-center py-14">
                <Loader2 className="w-6 h-6 animate-spin text-neutral-500" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      label: "Playing now",
                      value: playing.length,
                      icon: Gamepad2,
                      color: "text-violet-300",
                    },
                    {
                      label: "Finished",
                      value: finished.length,
                      icon: Trophy,
                      color: "text-emerald-300",
                    },
                    {
                      label: "Hours logged",
                      value: totalHours,
                      icon: Clock,
                      color: "text-amber-300",
                    },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800"
                    >
                      <s.icon className={cn("w-4 h-4", s.color)} />
                      <p className="text-lg font-extrabold mt-1 font-mono">
                        {s.value}
                      </p>
                      <p className="text-[10px] text-neutral-400 leading-tight">
                        {s.label}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-900 border border-neutral-800 sm:w-72">
                  {(["playing", "finished"] as const).map((t) => (
                    <motion.button
                      key={t}
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      transition={SPRING_BOUNCE}
                      onClick={() => setTab(t)}
                      className={cn(
                        "py-2 rounded-lg text-xs font-bold transition-colors",
                        tab === t
                          ? "bg-neutral-700 text-white"
                          : "text-neutral-400 hover:text-white",
                      )}
                    >
                      {t === "playing"
                        ? `Playing (${playing.length})`
                        : `Finished (${finished.length})`}
                    </motion.button>
                  ))}
                </div>

                {list.length === 0 ? (
                  <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
                    <Gamepad2 className="w-10 h-10 mx-auto text-neutral-700" />
                    <p className="text-sm font-bold mt-3">
                      {tab === "playing"
                        ? "Not playing anything right now"
                        : "No finished games yet"}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {list.map((game) => (
                      <FriendGameCard key={game.id} game={game} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </motion.div>
    </Portal>
  );
}
