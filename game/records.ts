import { outputFactor } from "./abilities.ts";
import { ascensionBonus } from "./evolution.ts";
import { workers, scouts, type Stock } from "./catalog.ts";
import type { Colony } from "./model.ts";

export type Records = {
  started: number;
  runStart?: number;
  peak: number;
  fastest?: number;
  highest: number;
  hatched: number;
  territory: number;
  partial?: boolean;
};

export function freshRecords(at: number): Records {
  return {
    started: at,
    runStart: at,
    peak: 0,
    highest: 0,
    hatched: 0,
    territory: 0,
  };
}

const units = [...workers, ...scouts];
export function livingUnits(stock: Stock) {
  return units.reduce((n, x) => n + stock[x.id], 0);
}

// Legacy logs only retain 20 actions. Seed known lower bounds, never invent a
// run duration when its beginning is missing.
export function withRecords(c: Colony): Colony {
  if (c.records) return c;
  const oldest = c.log.at(-1)?.time ?? c.at;
  const runStart = c.log.find(
    (e) => e.id === "start" || e.id === "ascend",
  )?.time;
  const highest = workers.findLastIndex((x) => c.stock[x.id] > 0) + 1;
  return {
    ...c,
    records: {
      started: oldest,
      runStart,
      highest,
      hatched: livingUnits(c.stock),
      territory: c.stock.territory,
      peak: biomassRate(c),
      partial: true,
    },
  };
}

export function biomassRate(c: Omit<Colony, "log">) {
  return (
    c.stock.drone *
    ascensionBonus(c.ascensions) *
    2 ** c.stock.metabolism *
    outputFactor(c, "meat")
  );
}

export function produced(
  c: Colony,
  stock: Stock,
  territory: number,
): Records | undefined {
  const r = c.records;
  if (!r) return;
  let hatched = r.hatched;
  for (const worker of workers)
    hatched += stock[worker.id] - c.stock[worker.id];
  return {
    ...r,
    hatched,
    territory: r.territory + territory,
    peak: Math.max(r.peak, biomassRate({ ...c, stock })),
  };
}

export function nextRun(c: Colony): Records {
  const r = withRecords(c).records!;
  const elapsed = r.runStart === undefined ? undefined : c.at - r.runStart;
  const fastest =
    elapsed === undefined
      ? r.fastest
      : Math.min(elapsed, r.fastest ?? Infinity);
  return { ...r, fastest, runStart: c.at };
}
