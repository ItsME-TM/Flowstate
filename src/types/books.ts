import type { CoverOption } from "./games";

export type BookStatus = "reading" | "finished";

export const BOOK_FORMATS = ["Paperback", "Hardcover", "Ebook", "Audiobook"] as const;

export interface BookEntry {
  id: string;
  title: string;
  author?: string;
  status: BookStatus;
  /** Paperback, Ebook, Audiobook, or anything the user types. */
  format?: string;
  /** yyyy-mm-dd */
  startedOn?: string;
  /** yyyy-mm-dd, set when the book is finished */
  finishedOn?: string;
  /** 1 to 5 stars */
  rating?: number;
  /** Number of pages in the book. */
  pages?: number;
  notes?: string;
  /** The cover in use (found automatically from the title and author). */
  cover?: CoverOption;
  /** The user chose to have no cover: don't look one up by itself. */
  noCover?: boolean;
  /** When the app last looked for a cover and found none (ISO time), so it doesn't ask again on every open. */
  coverCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}
