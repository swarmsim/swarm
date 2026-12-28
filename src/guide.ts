import { readPreference, savePreference } from "./preferences.ts";
import { useEffect, useState } from "react";
import type { Colony } from "../game/model.ts";
import type { Key } from "./locales/en.ts";

// Every lesson has its text under guide.<id> in each locale file.
type Lessons<K> = K extends `guide.${infer Id}` ? Id : never;
type LessonId = Exclude<Lessons<Key>, "open" | "dismiss">;

// Beginner hints: one short line at a time, shown where the player acts and
// finished by doing the thing it suggests. Once every lesson is done the
// guide stays quiet for good, even after ascension resets the colony.
export type Lesson = {
  id: LessonId;
  // A catalog item, "quantity" for the bulk selector, or "Evolution".
  target: string;
  // Only offer the lesson when it is relevant right now.
  when?: (c: Colony) => boolean;
  done: (c: Colony) => boolean;
};
const owns = (id: string) => (c: Colony) => c.stock[id] >= 1;
export const lessons: Lesson[] = [
  {
    id: "drone",
    target: "drone",
    done: owns("drone"),
  },
  {
    id: "bulk",
    target: "quantity",
    done: (c) => c.stock.drone >= 10,
  },
  {
    // Larvae run out early, so this lesson jumps ahead when they do.
    id: "hatchery",
    target: "hatchery",
    when: (c) => c.stock.larva < 3 || c.stock.queen >= 1,
    done: owns("hatchery"),
  },
  {
    id: "queen",
    target: "queen",
    done: owns("queen"),
  },
  {
    id: "swarmling",
    target: "swarmling",
    done: owns("swarmling"),
  },
  {
    id: "metabolism",
    target: "metabolism",
    done: owns("metabolism"),
  },
  {
    id: "nexus",
    target: "nexus",
    done: owns("nexus"),
  },
  {
    id: "evolution",
    target: "Evolution",
    done: (c) => c.ascensions > 0,
  },
];

type Saved = { off?: boolean; done: string[] };
const key = "guide";
function load(): Saved | undefined {
  try {
    const value = JSON.parse(readPreference(key) ?? "null");
    return value && Array.isArray(value.done) ? value : undefined;
  } catch {
    return undefined;
  }
}
export type Guide = {
  lesson?: Lesson;
  // True while hints are switched on and some remain.
  enabled: boolean;
  complete: (id: string) => void;
  toggle: () => void;
};
export function useGuide(c: Colony | undefined): Guide {
  // Players who ascended before hints existed already know the basics.
  const [saved, setSaved] = useState(load);
  useEffect(() => {
    if (saved) savePreference(key, JSON.stringify(saved));
  }, [saved]);
  function update(change: (s: Saved) => Saved) {
    setSaved((current) => change(current ?? { done: [] }));
  }
  const complete = (...ids: string[]) =>
    update((s) => {
      const added = ids.filter((id) => !s.done.includes(id));
      return added.length ? { ...s, done: [...s.done, ...added] } : s;
    });
  const { satisfied, lesson, enabled } = progress(c, saved);
  useEffect(() => {
    if (satisfied.length) complete(...satisfied);
  }, [satisfied.join()]);
  return {
    lesson,
    enabled,
    complete,
    // Turning hints back on replays them; finished steps clear themselves.
    toggle: () => update((s) => (enabled ? { ...s, off: true } : { done: [] })),
  };
}

function progress(c: Colony | undefined, saved: Saved | undefined) {
  const pending = lessons.filter((l) => !saved?.done.includes(l.id));
  const satisfied = c ? completed(pending, c, !saved) : [];
  const open = pending.filter((l) => !satisfied.includes(l.id));
  const enabled = !saved?.off && open.length > 0;
  const lesson = enabled && c ? nextLesson(c, open) : undefined;
  return { satisfied, lesson, enabled };
}
function nextLesson(c: Colony, open: Lesson[]) {
  return open.find((l) => l.when?.(c) ?? true);
}
function completed(pending: Lesson[], c: Colony, fresh: boolean) {
  return pending
    .filter((l) => l.done(c) || (fresh && c.ascensions > 0))
    .map((l) => l.id);
}
