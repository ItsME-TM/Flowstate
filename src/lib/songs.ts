// Trending > Music: shared types, the artists each tab follows, and the rules that pick songs.
// Used by the server route (src/app/api/songs/route.ts) and the app (components/songs/MusicSection.tsx).
//
// Source: Apple's free iTunes lookup API and Apple Music's "most played" charts. Both need no key or
// account, cover Sri Lanka (Sinhala songs are on Apple Music) and give a 30-second preview, cover art
// and release date for every song.
//
// How a tab is filled:
// 1. The newest songs of the artists listed below (a few per artist), from the iTunes lookup API.
// 2. Plus the chart's songs that came out recently and fit the tab (the US chart for English, the
//    Sri Lankan chart for Sinhala). These are marked "Trending".
// Then: no rap, only songs out in the last few weeks, newest first, at most two per artist.
// The taste behind the English list: Closer, 2U, Take Me Home Country Roads and lofi hip hop, so
// melodic pop and dance-pop, country and acoustic, and lofi beats.

export type SongTab = "english" | "sinhala";

/** English songs are grouped so the tab can be filtered; Sinhala songs are all "sinhala". */
export type SongMood = "pop" | "country" | "lofi" | "sinhala";

export interface Song {
  /** Apple track id. */
  id: string;
  title: string;
  artist: string;
  /** Cover art, about 300x300. */
  artwork?: string;
  /** 30-second preview (Apple), playable in the app. */
  previewUrl?: string;
  /** The song on Apple Music. */
  appleUrl?: string;
  /** YYYY-MM-DD */
  releaseDate: string;
  genre?: string;
  mood: SongMood;
  /** On the storefront's most-played chart right now. */
  trending?: boolean;
  tab: SongTab;
}

export interface SongsResponse {
  tab: SongTab;
  songs: Song[];
  /** ISO time the list was put together. */
  updatedAt: string;
  /** How far back the list goes, in days. */
  windowDays: number;
}

interface Seed {
  id: number;
  name: string;
  mood: SongMood;
}

// Apple artist ids, checked against Apple's catalogue (US storefront for English, Sri Lanka for Sinhala).
// To follow another artist: find its id in the artist's Apple Music address (…/artist/name/ID).

const POP: Array<[number, string]> = [
  [580391756, "The Chainsmokers"],
  [324916925, "Halsey"],
  [5557599, "David Guetta"],
  [320569549, "Justin Bieber"],
  [183313439, "Ed Sheeran"],
  [982612996, "Lauv"],
  [890403665, "Shawn Mendes"],
  [336249253, "Charlie Puth"],
  [201955086, "Calvin Harris"],
  [635806094, "Kygo"],
  [1062085272, "Alan Walker"],
  [980795202, "Marshmello"],
  [1031397873, "Dua Lipa"],
  [471744, "Coldplay"],
  [260414340, "OneRepublic"],
  [1587414058, "Benson Boone"],
  [1462541757, "Teddy Swims"],
  [1213405916, "Lewis Capaldi"],
  [193502798, "James Arthur"],
  [632781795, "Alec Benjamin"],
  [1487253329, "Olivia Dean"],
  [1450554836, "Gracie Abrams"],
  [1572671688, "Alex Warren"],
  [1439925456, "JVKE"],
  [390647681, "Sabrina Carpenter"],
  [1711088815, "Myles Smith"],
];

const COUNTRY: Array<[number, string]> = [
  [328583953, "Noah Kahan"],
  [1436413980, "Zach Bryan"],
  [815635315, "Luke Combs"],
  [1752134, "Chris Stapleton"],
  [466044182, "Kacey Musgraves"],
  [690319057, "Dan + Shay"],
  [502541718, "Thomas Rhett"],
  [1240921740, "Jordan Davis"],
  [342260741, "Hozier"],
  [350720227, "The Lumineers"],
  [1552469569, "Megan Moroney"],
  [930928857, "Kane Brown"],
  [829142092, "Morgan Wallen"],
  [307699986, "Mumford & Sons"],
];

// Lofi beats. Apple files most lofi under Hip-Hop/Rap, so these artists skip the rap check
// (they make instrumental beats, not rap).
const LOFI: Array<[number, string]> = [
  [888670430, "Kupla"],
  [944975692, "Philanthrope"],
  [665952891, "Idealism"],
  [1128973584, "j'san"],
  [407591565, "Aso"],
  [1435791111, "Sleepy Fish"],
  [1372477758, "Ambulo"],
  [1440366597, "Purrple Cat"],
  [1476848938, "Mondo Loops"],
  [1161664647, "Nymano"],
  [1101112072, "tomppabeats"],
  [1179304576, "Jinsang"],
  [1235130375, "potsu"],
  [1486721582, "Kainbeats"],
  [1087013636, "Steezy Prime"],
  [1454088994, "Project AER"],
];

// Melodic Sinhala singers and bands (no rappers).
const SINHALA: Array<[number, string]> = [
  [1678755959, "Uvindu Ayshcharya"],
  [1554646944, "DILU Beats"],
  [6823703025, "Praveen Madhubhashana"],
  [1493054030, "Cozzy"],
  [1599136249, "Channuka"],
  [1649106640, "JANANA"],
  [1479710123, "Piyath Rajapakse"],
  [1595664910, "Mihiran"],
  [1292397222, "Supun Perera"],
  [1292395462, "Charitha Attalage"],
  [1400289489, "Dinesh Gamage"],
  [727077650, "Yasas Medagedara"],
  [418887751, "Shehan Galahitiyawa"],
  [1457534099, "Bhashi Devanga"],
  [6827432153, "Sereena Batagoda"],
  [1746391760, "Venuja Jayasinghe"],
  [1466988817, "Raveen Tharuka"],
  [1449254201, "Dhyan Hewage"],
  [1412366928, "SANUKA"],
  [543080481, "Kasun Kalhara"],
  [1448434740, "Wayo"],
  [1513638941, "NaadhaGama"],
  [834388008, "Ridma Weerawardena"],
  [1518931138, "Dinupa Kodagoda"],
  [1479437317, "Kanchana Anuradhi"],
  [1345307752, "Methun Sk"],
  [1474818888, "Miran Archana"],
  [1412367712, "La Signore"],
  [1056268046, "Pasan Liyanage"],
  [1511639867, "Yohani"],
  [261390211, "Chamara Weerasinghe"],
  [660029547, "Raini Charuka"],
  [1018266933, "Umaria Sinhawansa"],
  [131796331, "Bathiya & Santhush"],
  [1718675234, "Dimanka Wellalage"],
  [1379030578, "Chamath Sangeeth"],
  [817653509, "Lahiru Perera"],
  [1789663545, "Eshan Denipitiya"],
];

// Other Sinhala artists who show up on the Sri Lankan chart. Used only to tell Sinhala songs
// from the Tamil, Hindi and English songs on that chart.
const SINHALA_ALSO = [
  "thishan shanulka",
  "ranudi de zoysa",
  "nipuni sharada",
  "anu madhubhashinie",
  "amith guru",
  "jeewaka weerasinghe",
  "jo perera",
  "iman fernando",
  "chamma",
  "nisula",
  "gayashan weerawansha",
  "sanduni karunarathna",
  "gayan randy perera",
  "lahiru de costa",
  "weplus",
  "ramidu",
  "themiya thejan",
  "wings",
  "ranidu",
  "kshia",
  "dhanith sri",
  "infinity",
  "centigradz",
  "daddy",
  "romesh sugathapala",
  "dilki uresha",
  "kalpana kavindi",
  "hirushi jayasena",
  "sajitha anthony",
  "pasan liyanage",
  "shiraz",
  "bachi susan",
];

// Rappers whose songs Apple sometimes files as Pop. Their songs are left out of the Sinhala tab.
const SKIP_ARTISTS = ["ravi jay", "yuki navaratne", "lil rome praba", "shan putha", "smokio", "kds", "kaizer kaiz", "costa", "dope tapes", "dr.bsking", "sha-k", "mr.narly", "agbf bentley", "tikx kooda", "master d", "bigxthaplug", "snoop dogg", "rick ross", "dj khaled", "ludacris", "t-pain", "lil wayne", "pitbull"];

function toSeeds(list: Array<[number, string]>, mood: SongMood): Seed[] {
  return list.map(([id, name]) => ({ id, name, mood }));
}

export const ENGLISH_SEEDS: Seed[] = [...toSeeds(POP, "pop"), ...toSeeds(COUNTRY, "country"), ...toSeeds(LOFI, "lofi")];
export const SINHALA_SEEDS: Seed[] = toSeeds(SINHALA, "sinhala");

const LOFI_IDS = new Set(LOFI.map(([id]) => id));
const SINHALA_NAMES = new Set([...SINHALA.map(([, name]) => name.toLowerCase()), ...SINHALA_ALSO]);

/** Days a song counts as new. Lofi and Sinhala artists release less often, so they get longer. */
export const WINDOW_DAYS: Record<SongMood, number> = { pop: 60, country: 60, lofi: 90, sinhala: 120 };
/** Used when the normal window leaves too few songs. */
export const WIDE_WINDOW_DAYS = 240;
export const MAX_PER_ARTIST = 2;
export const MAX_SONGS = 80;

const RAP = /hip-?hop|rap|drill|trap|grime|reggaeton|urbano/i;
const VARIANT = /\b(sped[\s-]?up|slowed|reverb|instrumental|karaoke|8d audio|nightcore|a cappella|acapella)\b|[([]mixed[)\]]/i;
const COMPILATION = /\b(now that's what i call|greatest hits|best of|hits of|top hits|dj mix|continuous mix)/i;
const ENGLISH_CHART_GENRES: Record<string, SongMood> = {
  pop: "pop",
  dance: "pop",
  electronic: "pop",
  "singer/songwriter": "pop",
  alternative: "pop",
  "indie pop": "pop",
  "soft rock": "pop",
  "adult alternative": "pop",
  country: "country",
  "contemporary country": "country",
  folk: "country",
  americana: "country",
};

/** Names of everyone credited on a song ("A, B & C", "A (feat. B)"). */
export function creditedArtists(artist: string, title = ""): string[] {
  const feat = /\((?:feat\.?|ft\.?|with)\s+([^)]+)\)/i.exec(title)?.[1] ?? "";
  return `${artist}, ${feat}`
    .split(/,|&|\band\b|\bx\b|\bfeat\.?|\bft\.?/i)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isSinhalaArtist(artist: string, title = ""): boolean {
  const names = creditedArtists(artist, title);
  return names.some((n) => SINHALA_NAMES.has(n)) || /[඀-෿]/.test(`${artist} ${title}`);
}

function hasSkippedArtist(artist: string, title: string): boolean {
  return creditedArtists(artist, title).some((n) => SKIP_ARTISTS.includes(n));
}

// ---- Apple results -> songs ----

export interface AppleTrack {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  artistId?: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  isStreamable?: boolean;
  collectionArtistName?: string;
  collectionName?: string;
}

export interface AppleChartSong {
  id?: string;
  name?: string;
  artistName?: string;
  artworkUrl100?: string;
  url?: string;
  releaseDate?: string;
  genres?: Array<{ name?: string }>;
}

function bigArtwork(url?: string): string | undefined {
  return url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/i, "/300x300bb.jpg") : undefined;
}

function cleanAppleUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !/(^|\.)apple\.com$/.test(u.hostname)) return undefined;
    u.searchParams.delete("uo");
    return u.toString();
  } catch {
    return undefined;
  }
}

function day(iso?: string): string | null {
  if (!iso) return null;
  const d = /^(\d{4}-\d{2}-\d{2})/.exec(iso)?.[1];
  return d ?? null;
}

/** A song from the lookup API, or null when it doesn't belong on the tab. */
export function songFromTrack(track: AppleTrack, tab: SongTab, seedMood: Map<number, SongMood>): Song | null {
  if (track.wrapperType !== "track" || track.kind !== "song" || !track.trackId) return null;
  const title = track.trackName?.trim();
  const artist = track.artistName?.trim();
  const releaseDate = day(track.releaseDate);
  if (!title || !artist || !releaseDate) return null;
  const mood = (track.artistId && seedMood.get(track.artistId)) || (tab === "sinhala" ? "sinhala" : "pop");
  const isLofi = mood === "lofi" || (track.artistId !== undefined && LOFI_IDS.has(track.artistId));
  if (!isLofi && (RAP.test(track.primaryGenreName ?? "") || VARIANT.test(title))) return null;
  if (hasSkippedArtist(artist, title)) return null;
  // Compilations re-release old hits with a new date, so they aren't new songs.
  if (/various artists/i.test(track.collectionArtistName ?? "") || COMPILATION.test(track.collectionName ?? "")) return null;
  // A seed artist featured on someone else's song only counts when that song fits the tab.
  if (tab === "sinhala" && !isSinhalaArtist(artist, title)) return null;
  return {
    id: String(track.trackId),
    title,
    artist,
    artwork: bigArtwork(track.artworkUrl100),
    previewUrl: track.previewUrl?.startsWith("https://") ? track.previewUrl : undefined,
    appleUrl: cleanAppleUrl(track.trackViewUrl),
    releaseDate,
    genre: track.primaryGenreName,
    mood,
    tab,
  };
}

/** A song from the most-played chart, or null when it doesn't belong on the tab. */
export function songFromChart(item: AppleChartSong, tab: SongTab): Song | null {
  const title = item.name?.trim();
  const artist = item.artistName?.trim();
  const releaseDate = day(item.releaseDate);
  if (!item.id || !title || !artist || !releaseDate) return null;
  const genres = (item.genres ?? []).map((g) => (g.name ?? "").toLowerCase()).filter((g) => g && g !== "music");
  if (genres.some((g) => RAP.test(g)) || VARIANT.test(title) || hasSkippedArtist(artist, title)) return null;
  let mood: SongMood;
  if (tab === "sinhala") {
    if (!isSinhalaArtist(artist, title)) return null;
    mood = "sinhala";
  } else {
    if (isSinhalaArtist(artist, title)) return null;
    const known = genres.map((g) => ENGLISH_CHART_GENRES[g]).filter(Boolean) as SongMood[];
    // Only charts songs whose genres are all ones the taste covers (so no R&B, rock, latin, k-pop…).
    if (!known.length || known.length !== genres.length) return null;
    mood = known.includes("country") ? "country" : "pop";
  }
  return {
    id: item.id,
    title,
    artist,
    artwork: bigArtwork(item.artworkUrl100),
    appleUrl: cleanAppleUrl(item.url),
    releaseDate,
    genre: genres[0],
    mood,
    trending: true,
    tab,
  };
}

function normTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]\s*/g, " ")
    .replace(/\s+-\s+.*$/, "")
    .replace(/[^a-z0-9඀-෿]+/g, " ")
    .trim();
}

function mainArtist(artist: string): string {
  return artist.toLowerCase().split(/,|&|\bfeat/)[0].trim();
}

function daysAgo(releaseDate: string, now: Date): number {
  return (now.getTime() - new Date(`${releaseDate}T00:00:00Z`).getTime()) / 86_400_000;
}

/**
 * Merge, drop repeats (the same song on a single and an album, or a remix next to the original),
 * keep only new songs, newest first, at most MAX_PER_ARTIST per artist.
 */
export function pickSongs(candidates: Song[], now = new Date()): { songs: Song[]; windowDays: number } {
  const byKey = new Map<string, Song>();
  for (const song of candidates) {
    const age = daysAgo(song.releaseDate, now);
    if (age < -1) continue; // announced, not out yet
    const key = `${mainArtist(song.artist)}|${normTitle(song.title)}`;
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, song);
      continue;
    }
    // Keep the earliest release (the original), with the chart mark and a preview if either has them.
    const first = seen.releaseDate <= song.releaseDate ? seen : song;
    const other = first === seen ? song : seen;
    byKey.set(key, {
      ...first,
      previewUrl: first.previewUrl ?? other.previewUrl,
      trending: first.trending || other.trending,
      mood: first.mood === "pop" && other.mood !== "pop" ? other.mood : first.mood,
    });
  }

  const all = [...byKey.values()].sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  const fit = (wide: boolean) => {
    const perArtist = new Map<string, number>();
    const out: Song[] = [];
    for (const song of all) {
      const limit = wide ? WIDE_WINDOW_DAYS : WINDOW_DAYS[song.mood];
      if (daysAgo(song.releaseDate, now) > limit) continue;
      const a = mainArtist(song.artist);
      const n = perArtist.get(a) ?? 0;
      if (n >= MAX_PER_ARTIST) continue;
      perArtist.set(a, n + 1);
      out.push(song);
      if (out.length >= MAX_SONGS) break;
    }
    return out;
  };
  const normal = fit(false);
  if (normal.length >= 15) {
    return { songs: normal, windowDays: Math.max(...Object.values(WINDOW_DAYS)) };
  }
  return { songs: fit(true), windowDays: WIDE_WINDOW_DAYS };
}

// ---- Listening links ----

export function youtubeLink(song: Pick<Song, "title" | "artist">): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.artist} ${song.title}`)}`;
}

export function spotifyLink(song: Pick<Song, "title" | "artist">): string {
  return `https://open.spotify.com/search/${encodeURIComponent(`${song.artist} ${song.title}`)}`;
}
