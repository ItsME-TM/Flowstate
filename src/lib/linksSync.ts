import type { LinkEntry } from "@/types/links";
import { createRowSync } from "@/lib/rowSync";

// Cloud sync for saved links: one row per link in public.links (see supabase/links.sql).

export const linksRowSync = createRowSync<LinkEntry>("links");
