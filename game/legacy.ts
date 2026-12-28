import { catalog, workers, type Item } from "./catalog.ts";
import {
  advanceLegacy,
  ascend,
  buy,
  start,
  type Colony,
  type LogEntry,
} from "./model.ts";
import {
  withRecords,
  livingUnits,
  biomassRate,
  type Records,
} from "./records.ts";

function replayOrder(c: Colony, e: LogEntry) {
  if (e.time < c.at) throw Error("Out of order");
  const ready = advanceLegacy(c, e.time);
  if (e.id === "ascend") return ascend(ready, "legacy");
  const order = Number.isSafeInteger(e.quantity) ? e.quantity : "max";
  const result = buy(ready, e.id, order);
  if (result.log[0].quantity !== e.quantity) throw Error("Different batch");
  return result;
}

function consistent(c: Colony, rebuilt: Colony) {
  if (c.ascensions !== rebuilt.ascensions) return false;
  return Object.entries(rebuilt.stock).every(
    ([key, value]) =>
      Math.abs(c.stock[key] - value) <= Math.max(1, value) * 1e-10,
  );
}

// Replay only when the entire history is available and reproduces the save.
// Purchases may have used different rules in older versions. Never change stock.
function replay(c: Colony) {
  const origin = c.log.at(-1);
  if (origin?.id !== "start") return;
  try {
    const orders = c.log.slice(0, -1).reverse();
    const rebuilt = advanceLegacy(
      orders.reduce(replayOrder, start(origin.time)),
      c.at,
    );
    if (consistent(c, rebuilt)) return rebuilt.records;
  } catch {
    // Use conservative bounds for incompatible logs.
  }
}

const items = new Map(catalog.map((item) => [item.id, item]));
// Current stock already includes surviving hatches. Add only inputs spent
// on higher worker tiers in this run and known purchases in earlier runs.
function extraHatches(item: Item, quantity: number, current: boolean) {
  if (item.group !== "Units") return 0;
  if (!current) return quantity;
  if (item.id === "drone" || !workers.includes(item)) return 0;
  return item.cost[item.output] * quantity;
}

// Structures and upgrades never lose levels within a run. Their present
// levels prove every geometric payment, even after the log rolls over.
// For older runs only count the minimum cost of the retained purchases.
function knownTerritory(c: Colony) {
  let total = c.stock.territory;
  for (const item of catalog) {
    if (item.cost.territory)
      total += (item.cost.territory * (4 ** c.stock[item.id] - 1)) / 3;
  }
  const levels = new Map<string, number>();
  const reset = c.log.findIndex((e) => e.id === "ascend");
  if (reset < 0) return total;
  for (const { id } of c.log.slice(reset + 1)) {
    if (id === "ascend") levels.clear();
    const level = levels.get(id) ?? 0;
    total += (items.get(id)?.cost.territory ?? 0) * 4 ** level;
    levels.set(id, level + 1);
  }
  return total;
}
function lowerBounds(c: Colony, r: Records): Records {
  let current = true;
  let hatched = livingUnits(c.stock);
  let peak = Math.max(r.peak, biomassRate(c)),
    highest = r.highest;
  for (const { id, quantity } of c.log) {
    if (id === "ascend") current = false;
    const item = items.get(id);
    if (!item) continue;
    hatched += extraHatches(item, quantity, current);
    if (!workers.includes(item)) continue;
    highest = Math.max(highest, item.tier);
    if (id === "drone") peak = Math.max(peak, quantity);
    if (id === "queen") peak = Math.max(peak, quantity * item.cost.drone);
  }
  return {
    ...r,
    hatched: Math.max(r.hatched, hatched),
    peak,
    highest,
    territory: Math.max(r.territory, knownTerritory(c)),
  };
}

export function restoreRecords(c: Colony): Colony {
  if (c.records && !c.records.partial) return c;
  const records = replay(c) ?? lowerBounds(c, withRecords(c).records!);
  return { ...c, records };
}
