import type { BookEntry } from "@/types/books";
import { createRowSync } from "@/lib/rowSync";

// Cloud sync for the book collection: one row per book in public.books (see supabase/schema.sql).

export const booksRowSync = createRowSync<BookEntry>("books");
