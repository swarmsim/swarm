import { solo } from "./edition.ts";

// Project sites on the same GitHub Pages domain share browser storage.
const prefix = solo ? "swarm.vesper.solo." : "";

// Storage may be disabled or full. In that case settings still work in memory.
export function readPreference(key: string) {
  try {
    return localStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}
export function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(prefix + key, value);
  } catch {
    // The setting can only last for the current page.
  }
}
