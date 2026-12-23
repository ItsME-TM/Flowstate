export type GameStatus = "playing" | "finished";

/** "link" is a picture link the user pasted themselves. */
export type CoverSource = "steam" | "wikipedia" | "openlibrary" | "googlebooks" | "link";

/** One cover the app found online for a game or book name. */
export interface CoverOption {
  /** Image URLs to try in order: the best quality first, smaller fallbacks after it. */
  urls: string[];
  source: CoverSource;
  /** The name the source has for the game, shown when picking another cover. */
  label: string;
}

export interface GameEntry {
  id: string;
  title: string;
  status: GameStatus;
  platform?: string;
  /** yyyy-mm-dd */
  startedOn?: string;
  /** yyyy-mm-dd, set when the game is finished */
  finishedOn?: string;
  /** 1 to 5 stars */
  rating?: number;
  hours?: number;
  notes?: string;
  /** The cover in use (found automatically from the title). */
  cover?: CoverOption;
  /** The user chose to have no cover: don't look one up by itself. */
  noCover?: boolean;
  /** When the app last looked for a cover and found none (ISO time), so it doesn't ask again on every open. */
  coverCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}
