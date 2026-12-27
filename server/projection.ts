import { setImmediate as yieldTurn } from "node:timers/promises";
import { workers } from "../game/catalog.ts";
import { advance, limit } from "../game/model.ts";
import type { Standing } from "../game/protocol.ts";
import { scores, stats } from "../game/rank.ts";
import type { Standings } from "./standings.ts";

function eligible(s: Standing) {
  // Only a drone purchase can start production. Harvest survives ascensions.
  return s.harvest > 0 || s.stock.drone > 0 || s.ascensions > 0;
}

function project(s: Standing, now: number): Standing {
  const { at, stock, harvest, projects, cooldowns } = advance(
    { ...s, log: [] },
    now,
  );
  return { ...s, at, stock, harvest, projects, cooldowns };
}

// Save only projections that crossed a worker limit. Ordinary refreshes
// always start from the same point, avoiding repeated rounding. Each saved
// action replaces the map entry, so it cannot inherit an old checkpoint.
function projector() {
  const checkpoints = new WeakMap<Standing, Standing>();
  return (source: Standing, at: number) => {
    const prior = checkpoints.get(source);
    const from = prior && prior.at <= at ? prior : source;
    const next = project(from, at);
    if (
      workers.some(
        ({ id }) => from.stock[id] < limit && next.stock[id] === limit,
      )
    )
      checkpoints.set(source, next);
    return scores(stats(next));
  };
}

export function projections(
  colonies: Map<string, Standing>,
  refreshMs: number,
) {
  const row = projector();
  let current: Standings | undefined;
  let pending: Promise<Standings> | undefined;
  async function rebuild(at: number): Promise<Standings> {
    const rows: Standings["rows"] = [];
    let deadline = performance.now() + 5;
    // Capture immutable references at one instant, even for the first build.
    for (const s of [...colonies.values()]) {
      if (eligible(s)) rows.push(row(s, at));
      if (performance.now() >= deadline) {
        await yieldTurn();
        deadline = performance.now() + 5;
      }
    }
    current = { at, rows, sorted: {} };
    return current;
  }
  return async function standings() {
    const now = Date.now();
    if (pending) return current ?? pending;
    if (current && now - current.at < refreshMs) return current;
    pending = rebuild(now);
    try {
      return await pending;
    } finally {
      pending = undefined;
    }
  };
}
