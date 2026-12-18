import type { LinkKind, LinkPlatform } from "@/lib/links";

/** A saved link in the Links app (synced to public.links as `data`). */
export interface LinkEntry {
  id: string;
  /** Full https address. */
  url: string;
  /** Name shown on the card (found from the page, or typed). */
  title: string;
  platform: LinkPlatform;
  kind: LinkKind;
  /** Picture from the page (og:image), when one was found. */
  image?: string;
  /** Free text, e.g. "Sunday workout playlist". */
  note?: string;
  /** Pinned to the Favourites row at the top. */
  favorite?: boolean;
  /** How often it was opened from Flow State, and when last (ISO time). */
  openCount?: number;
  lastOpenedAt?: string;
  /** When the app last looked up its title and picture (ISO time). */
  previewCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}
