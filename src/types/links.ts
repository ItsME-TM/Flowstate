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
  /** Which version of the look-up found them; older Facebook and Instagram links are looked up again. */
  previewVersion?: number;
  /**
   * The address the site itself gives for opening this page in its app (al:ios:url /
   * al:android:url), e.g. fb://page/?id=…. Only used when it matches the app's own scheme.
   */
  iosAppUrl?: string;
  androidAppUrl?: string;
  createdAt: string;
  updatedAt: string;
}
