"use client";

import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";
import {
  BUNDLED_EXERCISES,
  FighterExercise,
  mergeExerciseCatalogs,
  normalizeExerciseList,
} from "@/lib/fighterExercises";

/**
 * The exercise library lives in the Supabase `exercises` table, so new moves can be added without
 * shipping a new app version. The last downloaded list is cached on the device; the bundled copy
 * covers the very first launch and offline use. Bundled exercises the table doesn't have yet are
 * kept, so a new app version can ship new exercises before the table is updated.
 */

const CACHE_KEY = "flowstate_exercise_catalog_v1";
const COLUMNS = "id,name,style,focus,level,anim_key,met,muscles,spoken,cues,common_mistake,sort_order";

let catalog: FighterExercise[] = BUNDLED_EXERCISES;
let cacheRead = false;
let fetchStarted = false;
const listeners = new Set<() => void>();

function publish(next: FighterExercise[]) {
  if (next.length === 0) return;
  catalog = next;
  listeners.forEach((listener) => listener());
}

function readCacheOnce() {
  if (cacheRead || typeof window === "undefined") return;
  cacheRead = true;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const cached = normalizeExerciseList(JSON.parse(raw));
    if (cached.length > 0) catalog = mergeExerciseCatalogs(BUNDLED_EXERCISES, cached);
  } catch {
    /* corrupt cache: keep the bundled list */
  }
}

async function refreshFromDatabase() {
  if (!supabase || fetchStarted) return;
  fetchStarted = true;
  try {
    const { data, error } = await supabase
      .from("exercises")
      .select(COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    const rows = normalizeExerciseList((data ?? []) as Array<Record<string, unknown>>);
    if (rows.length === 0) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(rows));
    } catch {
      /* storage full: the in-memory list still works */
    }
    publish(mergeExerciseCatalogs(BUNDLED_EXERCISES, rows));
  } catch (error) {
    // Offline or table missing: keep the cached / bundled list, try again next launch.
    fetchStarted = false;
    console.warn("Exercise library refresh failed, using the saved copy:", error);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): FighterExercise[] {
  readCacheOnce();
  return catalog;
}

function getServerSnapshot(): FighterExercise[] {
  return BUNDLED_EXERCISES;
}

/** Live exercise library: cached copy right away, then the database version once it downloads. */
export function useExerciseCatalog(): FighterExercise[] {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    void refreshFromDatabase();
  }, []);
  return current;
}
