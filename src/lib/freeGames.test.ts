import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanGiveawayTitle,
  mergeFreeGames,
  offerKey,
  offersToSave,
  parseEpic,
  parseGamerPower,
  storeFromPlatforms,
  titleSlug,
} from "./freeGames.ts";

const NOW = new Date("2026-12-23T09:00:00.000Z");

function epicElement(title: string, slug: string, opts: { live?: [string, string]; next?: [string, string]; price?: number }) {
  return {
    title,
    productSlug: null,
    catalogNs: { mappings: [{ pageSlug: slug, pageType: "productHome" }] },
    keyImages: [{ type: "OfferImageWide", url: `https://cdn1.epicgames.com/${slug}.jpg` }],
    price: { totalPrice: { discountPrice: opts.price ?? 0, originalPrice: 1999, fmtPrice: { originalPrice: "$19.99" } } },
    promotions: {
      promotionalOffers: opts.live
        ? [{ promotionalOffers: [{ startDate: opts.live[0], endDate: opts.live[1], discountSetting: { discountType: "PERCENTAGE", discountPercentage: 0 } }] }]
        : [],
      upcomingPromotionalOffers: opts.next
        ? [{ promotionalOffers: [{ startDate: opts.next[0], endDate: opts.next[1], discountSetting: { discountType: "PERCENTAGE", discountPercentage: 0 } }] }]
        : [],
    },
  };
}

const epicFeed = {
  data: {
    Catalog: {
      searchStore: {
        elements: [
          epicElement("Hades", "hades", { live: ["2026-12-18T16:00:00.000Z", "2026-12-25T16:00:00.000Z"] }),
          epicElement("Celeste", "celeste", { next: ["2026-12-25T16:00:00.000Z", "2027-01-01T16:00:00.000Z"] }),
          // On sale but not free: left out.
          epicElement("Paid Game", "paid-game", { live: ["2026-12-18T16:00:00.000Z", "2026-12-25T16:00:00.000Z"], price: 999 }),
          // Mystery games have no real page yet.
          epicElement("Mystery Game 3", "mystery-3", { next: ["2026-12-25T16:00:00.000Z", "2026-12-26T16:00:00.000Z"] }),
          // No promotion at all.
          { title: "Always Free", catalogNs: { mappings: [{ pageSlug: "always-free", pageType: "productHome" }] }, promotions: null },
        ],
      },
    },
  },
};

const gamerPowerFeed = [
  {
    id: 1,
    title: "Hades (Epic Games) Giveaway",
    worth: "$24.99",
    image: "https://www.gamerpower.com/offers/1b/hades.jpg",
    open_giveaway_url: "https://www.gamerpower.com/open/hades",
    published_date: "2026-12-18 16:05:00",
    end_date: "2026-12-25 23:59:00",
    type: "Game",
    platforms: "PC, Epic Games Store",
    status: "Active",
  },
  {
    id: 2,
    title: "Free Stardew Valley (Steam)",
    worth: "$14.99",
    image: "https://www.gamerpower.com/offers/1b/stardew.jpg",
    open_giveaway_url: "https://www.gamerpower.com/open/stardew",
    published_date: "2026-12-22 10:00:00",
    end_date: "N/A",
    type: "Game",
    platforms: "PC, Steam",
    status: "Active",
  },
  {
    id: 3,
    title: "Shadow Tactics (GOG) Giveaway",
    worth: "N/A",
    open_giveaway_url: "https://www.gamerpower.com/open/shadow",
    published_date: "2026-12-21 12:00:00",
    end_date: "2026-12-24 12:00:00",
    type: "Game",
    platforms: "PC, GOG",
    status: "Active",
  },
  // DLC, console-only, ended and non-https entries are left out.
  { id: 4, title: "Skin Pack (Steam)", type: "DLC", platforms: "PC, Steam", status: "Active", open_giveaway_url: "https://x.example/a" },
  { id: 5, title: "Console Game (PS5)", type: "Game", platforms: "Playstation 5", status: "Active", open_giveaway_url: "https://x.example/b" },
  { id: 6, title: "Old Game (Steam)", type: "Game", platforms: "PC, Steam", status: "Active", end_date: "2026-12-20 00:00:00", open_giveaway_url: "https://x.example/c" },
  { id: 7, title: "Bad Link (Steam)", type: "Game", platforms: "PC, Steam", status: "Active", open_giveaway_url: "javascript:alert(1)" },
];

test("titleSlug and offerKey give the same key for the same game and free period", () => {
  assert.equal(titleSlug("Tom Clancy's Rainbow Six® Siege"), "tom-clancy-s-rainbow-six-siege");
  assert.equal(titleSlug("Pokémon & Friends"), "pokemon-and-friends");
  assert.equal(offerKey("epic", "Hades", "2026-12-18T16:00:00.000Z"), "epic:hades:2026-12-18");
  assert.equal(offerKey("steam", "Hades"), "steam:hades:open");
  // A later giveaway of the same game is a new key, so it alerts again.
  assert.notEqual(offerKey("epic", "Hades", "2026-12-18T16:00:00Z"), offerKey("epic", "Hades", "2027-03-05T16:00:00Z"));
});

test("parseEpic keeps free-now and next games and leaves out paid, mystery and unpromoted ones", () => {
  const games = parseEpic(epicFeed, NOW);
  assert.deepEqual(
    games.map((g) => [g.title, !!g.upcoming]),
    [
      ["Hades", false],
      ["Celeste", true],
    ]
  );
  const hades = games[0];
  assert.equal(hades.url, "https://store.epicgames.com/en-US/p/hades");
  assert.equal(hades.endsAt, "2026-12-25T16:00:00.000Z");
  assert.equal(hades.worth, "$19.99");
  assert.equal(hades.image, "https://cdn1.epicgames.com/hades.jpg");
  assert.equal(hades.key, "epic:hades:2026-12-18");
  assert.deepEqual(parseEpic(null), []);
  assert.deepEqual(parseEpic({ data: {} }), []);
});

test("parseEpic treats an offer that has ended as not free", () => {
  const later = new Date("2026-12-26T00:00:00.000Z");
  assert.deepEqual(
    parseEpic(epicFeed, later).map((g) => [g.title, !!g.upcoming]),
    [["Celeste", true]]
  );
});

test("storeFromPlatforms and cleanGiveawayTitle read GamerPower's wording", () => {
  assert.equal(storeFromPlatforms("PC, Steam"), "steam");
  assert.equal(storeFromPlatforms("PC, Epic Games Store"), "epic");
  assert.equal(storeFromPlatforms("PC, GOG"), "gog");
  assert.equal(storeFromPlatforms("PC, Ubisoft"), "ubisoft");
  assert.equal(storeFromPlatforms("PC, Itch.io"), "itch");
  assert.equal(storeFromPlatforms("PC, DRM-Free"), "other");
  assert.equal(storeFromPlatforms("Playstation 5, Xbox Series X|S"), null);
  assert.equal(cleanGiveawayTitle("Hades (Epic Games) Giveaway"), "Hades");
  assert.equal(cleanGiveawayTitle("Free Stardew Valley (Steam)"), "Stardew Valley");
  assert.equal(cleanGiveawayTitle("Shadow Tactics (GOG) Giveaway"), "Shadow Tactics");
  assert.equal(cleanGiveawayTitle("Will Glow the Wisp (itchio)"), "Will Glow the Wisp");
  assert.equal(cleanGiveawayTitle("Last Room (IndieGala)"), "Last Room");
  // Other platforms stay in the name, so you can see where to claim it.
  assert.equal(cleanGiveawayTitle("GigaBash (Stove)"), "GigaBash (Stove)");
  assert.equal(storeFromPlatforms("PC, DRM-Free", "Last Room (IndieGala)"), "indiegala");
});

test("parseGamerPower keeps active PC games with a safe link", () => {
  const games = parseGamerPower(gamerPowerFeed, NOW);
  assert.deepEqual(
    games.map((g) => `${g.store}:${g.title}`),
    ["epic:Hades", "steam:Stardew Valley", "gog:Shadow Tactics"]
  );
  const stardew = games[1];
  assert.equal(stardew.endsAt, undefined);
  assert.equal(stardew.startsAt, "2026-12-22T10:00:00.000Z");
  assert.equal(stardew.key, "steam:stardew-valley:2026-12-22");
  assert.equal(games[2].worth, undefined);
  // No giveaways: GamerPower answers with an object, not a list.
  assert.deepEqual(parseGamerPower({ status: 0, status_message: "No active giveaways" }), []);
});

test("mergeFreeGames lists each game once, Epic's own feed first, ending soonest at the top", () => {
  const merged = mergeFreeGames(parseEpic(epicFeed, NOW), parseGamerPower(gamerPowerFeed, NOW));
  assert.deepEqual(
    merged.map((g) => `${g.store}:${g.title}:${g.source}${g.upcoming ? ":next" : ""}`),
    ["gog:Shadow Tactics:gamerpower", "epic:Hades:epic", "steam:Stardew Valley:gamerpower", "epic:Celeste:epic:next"]
  );
});

test("mergeFreeGames leaves out a GamerPower Epic game that Epic says isn't free yet", () => {
  const gp = parseGamerPower(
    [{ title: "Celeste (Epic Games)", type: "Game", platforms: "PC, Epic Games Store", status: "Active", open_giveaway_url: "https://www.gamerpower.com/open/celeste" }],
    NOW
  );
  const merged = mergeFreeGames(parseEpic(epicFeed, NOW), gp);
  assert.equal(merged.filter((g) => g.title === "Celeste").length, 1);
  assert.equal(merged.find((g) => g.title === "Celeste")?.upcoming, true);
});

test("offersToSave keeps free-now games only, with the fields the database takes", () => {
  const merged = mergeFreeGames(parseEpic(epicFeed, NOW), parseGamerPower(gamerPowerFeed, NOW));
  const saved = offersToSave(merged);
  assert.equal(saved.length, 3);
  assert.ok(saved.every((o) => !("upcoming" in o) && !("source" in o)));
});
