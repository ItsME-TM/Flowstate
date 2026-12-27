"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CreditCard, Heart, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import {
  BANKS,
  CARD_GROUPS,
  LEVELS,
  NETWORKS,
  bankName,
  cardLabel,
  dealsForDay,
  lkToday,
  readCards,
  type CardDeal,
  type CardDealsResponse,
  type CardOffer,
  type CardType,
  type MyCard,
} from "@/lib/cardDeals";
import { dealIsOver, lastDateIn } from "@/lib/foodDeals";
import type { TrendItem } from "@/lib/trending";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { DetailSheet } from "./DetailSheet";
import { FeedRow, HIDDEN_KEY, SAVED_KEY, ago, readJson, writeJson } from "./FeedSection";

// Trending > My cards: the bank card offers that can be used today with the cards picked here.
// The picked cards stay on this device; the server only hears which bank's offers to read.

const CARDS_KEY = "flowstate_my_cards_v1";
const CACHE_KEY = "flowstate_card_deals_v1";
const STALE_MS = 3 * 3600_000;
const PAGE = 40;

type Cache = Record<string, (CardDealsResponse & { fetchedAt: number }) | undefined>;

function shortDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const either = (names: string[]) => names.join(", ").replace(/, ([^,]*)$/, " or $1");

/** What the deal needs when the card doesn't say it: "Visa only", "Infinite, Signature or World only". */
function needs(offer: CardOffer, card: MyCard): string | undefined {
  const parts = [
    offer.networks.length && !card.network ? either(offer.networks) : "",
    offer.levels.length && !card.level ? either(offer.levels) : "",
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")} only` : undefined;
}

function toItem({ offer, card, pct, bank }: CardDeal, today: string): TrendItem {
  const ends = offer.until ? (offer.until === today ? "Ends today" : `Until ${shortDay(offer.until)}`) : undefined;
  const url = `https://anybanq.lk${offer.path}`;
  const end = offer.until ? lastDateIn(offer.until) : null;
  return {
    id: `card-${bank}-${offer.id}`,
    section: "cards",
    title: offer.name,
    subtitle: `${bankName(bank)} ${card.type} card`,
    image: offer.logo,
    url,
    badge: pct ? `${/up to/i.test(offer.text) ? "Up to " : ""}${pct}%` : undefined,
    note: [ends, needs(offer, card), offer.text].filter(Boolean).join(" · "),
    hideAfter: end === null ? undefined : new Date(end).toISOString(),
    links: [{ label: "Offer details", url }],
  };
}

const chipClass = (on: boolean) =>
  cn(
    "flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-semibold transition-colors",
    on ? "bg-pink-500/15 border-pink-500/40 text-pink-200" : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
  );

export function CardsSection({ refreshTick, onLoadingChange }: { refreshTick: number; onLoadingChange: (loading: boolean) => void }) {
  const [ready, setReady] = useState(false);
  const [cards, setCards] = useState<MyCard[]>([]);
  const [editing, setEditing] = useState(false);
  const [cache, setCache] = useState<Cache>({});
  const [busy, setBusy] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [saved, setSaved] = useState<TrendItem[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [lastHidden, setLastHidden] = useState<TrendItem | null>(null);
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const [opened, setOpened] = useState<TrendItem | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const today = lkToday(now);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCards(readCards(readJson<unknown>(CARDS_KEY, [])));
      setCache(readJson<Cache>(CACHE_KEY, {}));
      setSaved(readJson<TrendItem[]>(SAVED_KEY, []));
      setHidden(readJson<string[]>(HIDDEN_KEY, []));
      setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // A new day brings other deals, also while the app stays open.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const load = useCallback(async (bank: string, force = false) => {
    setBusy((b) => [...b, bank]);
    setFailed((f) => f.filter((x) => x !== bank));
    try {
      const res = await fetch(`/api/trending/cards?bank=${bank}${force ? `&t=${Date.now()}` : ""}`);
      const data = (await res.json()) as CardDealsResponse;
      if (!res.ok || !Array.isArray(data.offers)) throw new Error("no offers");
      setCache((c) => ({ ...c, [bank]: { ...data, fetchedAt: Date.now() } }));
    } catch {
      setFailed((f) => [...f, bank]);
    } finally {
      setBusy((b) => {
        const at = b.indexOf(bank);
        return at < 0 ? b : [...b.slice(0, at), ...b.slice(at + 1)];
      });
    }
  }, []);

  const bankKey = [...new Set(cards.map((c) => c.bank))].sort().join(",");
  const banks = useMemo(() => (bankKey ? bankKey.split(",") : []), [bankKey]);

  // Only the picked banks are kept.
  useEffect(() => {
    if (!ready || Object.keys(cache).length === 0) return;
    writeJson(CACHE_KEY, Object.fromEntries(Object.entries(cache).filter(([bank]) => banks.includes(bank))));
  }, [ready, cache, banks]);

  const cacheRef = useRef(cache);
  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);
  useEffect(() => {
    if (!ready) return;
    const frame = window.requestAnimationFrame(() => {
      for (const bank of banks) {
        const entry = cacheRef.current[bank];
        if (!entry || Date.now() - entry.fetchedAt > STALE_MS) void load(bank);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, banks, load, today]);

  const handledTick = useRef(refreshTick);
  useEffect(() => {
    if (refreshTick === handledTick.current) return;
    handledTick.current = refreshTick;
    const frame = window.requestAnimationFrame(() => banks.forEach((bank) => void load(bank, true)));
    return () => window.cancelAnimationFrame(frame);
  }, [refreshTick, banks, load]);

  const loading = busy.length > 0;
  useEffect(() => onLoadingChange(loading), [loading, onLoadingChange]);

  useEffect(() => {
    if (!lastHidden) return;
    const timer = window.setTimeout(() => setLastHidden(null), 5000);
    return () => window.clearTimeout(timer);
  }, [lastHidden]);

  const deals = useMemo(() => {
    const byBank = Object.fromEntries(banks.map((bank) => [bank, cache[bank]?.offers]));
    const hiddenIds = new Set(hidden);
    return dealsForDay(byBank, cards, today)
      .map((deal) => ({ deal, item: toItem(deal, today) }))
      .filter(({ item }) => !hiddenIds.has(item.id));
  }, [banks, cache, cards, hidden, today]);

  const groups = CARD_GROUPS.filter((g) => deals.some(({ deal }) => deal.offer.categories.some((c) => g.categories.includes(c))));
  const group = CARD_GROUPS.find((g) => g.id === filter);
  const shown = group ? deals.filter(({ deal }) => deal.offer.categories.some((c) => group.categories.includes(c))) : deals;
  const savedDeals = saved.filter((s) => s.section === "cards" && !dealIsOver(s, now));
  const special = shown.filter(({ deal }) => deal.special);
  const running = shown.filter(({ deal }) => !deal.special);
  const savedIds = new Set(saved.map((s) => s.id));

  const saveCards = (next: MyCard[]) => {
    setCards(next);
    writeJson(CARDS_KEY, next);
    setFilter("all");
    setLimit(PAGE);
  };
  const toggleSave = (item: TrendItem) =>
    setSaved((current) => {
      const next = current.some((s) => s.id === item.id) ? current.filter((s) => s.id !== item.id) : [item, ...current].slice(0, 300);
      writeJson(SAVED_KEY, next);
      return next;
    });
  const setHiddenIds = (change: (ids: string[]) => string[]) =>
    setHidden((current) => {
      const next = change(current).slice(-800);
      writeJson(HIDDEN_KEY, next);
      return next;
    });

  const row = (item: TrendItem, canHide = true) => (
    <FeedRow
      key={item.id}
      item={item}
      saved={savedIds.has(item.id)}
      canHide={canHide}
      onSave={() => toggleSave(item)}
      onHide={() => {
        setHiddenIds((ids) => [...ids.filter((id) => id !== item.id), item.id]);
        setLastHidden(item);
      }}
      onOpen={() => setOpened(item)}
    />
  );

  if (!ready) return <Loading />;
  if (cards.length === 0 || editing) {
    // Stays open while cards are added, so someone with several can pick them all.
    const change = (next: MyCard[]) => {
      setEditing(true);
      saveCards(next);
    };
    return <CardPicker cards={cards} onChange={change} onDone={() => setEditing(false)} />;
  }

  const waiting = banks.some((bank) => !cache[bank] && !failed.includes(bank));
  const oldest = banks.map((b) => cache[b]?.updatedAt).filter(Boolean).sort()[0];

  return (
    <>
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="w-full flex items-center gap-3 p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800 text-left hover:border-neutral-700"
        >
          <CreditCard className="w-5 h-5 text-pink-300 flex-shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-xs font-bold">Your cards</span>
            <span className="block text-[11px] text-neutral-400 line-clamp-2">{cards.map(cardLabel).join(" · ")}</span>
          </span>
          <span className="flex items-center gap-1 text-[11px] font-semibold text-pink-200 flex-shrink-0">
            <Pencil className="w-3.5 h-3.5" /> Change
          </span>
        </button>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pb-0.5">
          {[{ id: "all", label: "All" }, ...groups, { id: "saved", label: "Saved" }].map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => {
                setFilter(id);
                setLimit(PAGE);
              }}
              className={chipClass(filter === id)}
            >
              {id === "saved" && <Heart className="w-3 h-3" />}
              {label}
            </button>
          ))}
        </div>

        {failed.length > 0 && (
          <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>Couldn&apos;t load the offers of {failed.map(bankName).join(", ")}.</span>
            <button
              type="button"
              onClick={() => failed.forEach((bank) => void load(bank, true))}
              className="px-2.5 py-1 rounded-full bg-red-500/20 font-semibold flex-shrink-0"
            >
              Try again
            </button>
          </div>
        )}

        {filter === "saved" ? (
          savedDeals.length ? (
            <ul className="space-y-2">{savedDeals.map((item) => row(item, false))}</ul>
          ) : (
            <Empty title="No saved card deals yet" text="Tap the heart to keep one here until it ends." />
          )
        ) : waiting && deals.length === 0 ? (
          <Loading />
        ) : shown.length === 0 ? (
          failed.length < banks.length && <Empty title="No deals for your cards today" text="Try another filter, or look again tomorrow." />
        ) : (
          <>
            {special.length > 0 && <Heading title="Just for today" count={special.length} />}
            <ul className="space-y-2">
              <AnimatePresence initial={false}>{special.slice(0, limit).map(({ item }) => row(item))}</AnimatePresence>
            </ul>
            {running.length > 0 && limit > special.length && (
              <>
                <Heading title={special.length ? "Also valid today" : "Valid today"} count={running.length} />
                <ul className="space-y-2">
                  <AnimatePresence initial={false}>{running.slice(0, limit - special.length).map(({ item }) => row(item))}</AnimatePresence>
                </ul>
              </>
            )}
            {shown.length > limit && (
              <button
                type="button"
                onClick={() => setLimit((l) => l + PAGE)}
                className="w-full py-2.5 rounded-2xl bg-neutral-900 border border-neutral-800 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Show more ({shown.length - limit} left)
              </button>
            )}
          </>
        )}

        {oldest && filter !== "saved" && (
          <p className="text-center text-[11px] text-neutral-600 pt-2">
            Updated {ago(oldest)} · from AnybanQ · check the terms before you pay
            <br />
            Instalment plans are left out. Press and hold a deal for its full details
          </p>
        )}
      </div>

      <AnimatePresence>
        {lastHidden && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-3 pl-4 pr-2 py-2 rounded-full bg-neutral-800 border border-neutral-700 shadow-xl text-xs"
          >
            <span className="truncate max-w-[12rem]">Hid {lastHidden.title}</span>
            <button
              type="button"
              onClick={() => {
                setHiddenIds((ids) => ids.filter((id) => id !== lastHidden.id));
                setLastHidden(null);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-neutral-700 font-semibold"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {opened && (
          <DetailSheet
            key={opened.id}
            item={opened}
            saved={savedIds.has(opened.id)}
            onSave={() => toggleSave(opened)}
            onClose={() => setOpened(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function Heading({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="pt-1 text-xs font-bold text-neutral-300">
      {title} <span className="font-semibold text-neutral-600">{count}</span>
    </h2>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
      <CreditCard className="w-10 h-10 mx-auto text-neutral-700" />
      <p className="text-sm font-bold mt-3">{title}</p>
      <p className="text-xs text-neutral-500 mt-1">{text}</p>
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-2" aria-label="Loading">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="relative h-[104px] rounded-2xl border border-neutral-800 fs-skeleton" style={{ opacity: 1 - i * 0.12 }} />
      ))}
    </div>
  );
}

/** Pick which cards you have: bank, credit or debit, and if you like the network and level. Never a card number. */
function CardPicker({ cards, onChange, onDone }: { cards: MyCard[]; onChange: (cards: MyCard[]) => void; onDone: () => void }) {
  const [bank, setBank] = useState("");
  const [type, setType] = useState<CardType>("credit");
  const [network, setNetwork] = useState("");
  const [level, setLevel] = useState("");
  // 16px text stops iPhones zooming in on the field.
  const field = "w-full h-11 px-3 rounded-xl bg-neutral-900 border border-neutral-800 text-base text-white";

  const add = () => {
    if (!bank) return;
    const card: MyCard = { bank, type, ...(network ? { network } : {}), ...(level ? { level } : {}) };
    if (!cards.some((c) => cardLabel(c) === cardLabel(card))) onChange([...cards, card]);
    setBank("");
    setNetwork("");
    setLevel("");
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold">Which cards do you have?</h2>
          <p className="text-xs text-neutral-400 mt-1">You&apos;ll see the deals they can use today. This stays on this device, and no card number is needed.</p>
        </div>
        {cards.length > 0 && (
          <button type="button" onClick={onDone} aria-label="Close" className="p-2 -mr-1 rounded-full text-neutral-400 hover:bg-neutral-800">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {cards.length > 0 && (
        <ul className="space-y-2">
          {cards.map((card, i) => (
            <li key={`${cardLabel(card)}-${i}`} className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800">
              <CreditCard className="w-5 h-5 text-pink-300 flex-shrink-0" />
              <span className="flex-1 min-w-0 text-sm font-semibold">{cardLabel(card)}</span>
              <button
                type="button"
                onClick={() => onChange(cards.filter((_, at) => at !== i))}
                aria-label={`Remove ${cardLabel(card)}`}
                className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-500 hover:text-white"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="p-4 rounded-2xl bg-neutral-900/40 border border-neutral-800 space-y-3">
        <label className="block text-xs font-semibold text-neutral-300">
          Bank
          <select value={bank} onChange={(e) => setBank(e.target.value)} className={cn(field, "mt-1")}>
            <option value="">Choose a bank</option>
            {BANKS.map((b) => (
              <option key={b.slug} value={b.slug}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="Kind of card" className="grid grid-cols-2 gap-2">
          {(["credit", "debit"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(t)}
              className={cn(
                "h-11 rounded-xl border text-sm font-semibold",
                type === t ? "bg-pink-500/15 border-pink-500/40 text-pink-200" : "bg-neutral-900 border-neutral-800 text-neutral-400"
              )}
            >
              {t === "credit" ? "Credit card" : "Debit card"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-semibold text-neutral-300">
            Network
            <select value={network} onChange={(e) => setNetwork(e.target.value)} className={cn(field, "mt-1")}>
              <option value="">Not sure</option>
              {NETWORKS.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-neutral-300">
            Level
            <select value={level} onChange={(e) => setLevel(e.target.value)} className={cn(field, "mt-1")}>
              <option value="">Not sure</option>
              {LEVELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          onClick={add}
          disabled={!bank}
          className="w-full h-11 rounded-xl bg-pink-500 text-white text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <Plus className="w-4 h-4" /> Add card
        </button>
      </div>

      {cards.length > 0 && (
        <button type="button" onClick={onDone} className="w-full h-11 rounded-xl bg-neutral-800 text-sm font-bold">
          Show today&apos;s deals
        </button>
      )}
    </div>
  );
}
