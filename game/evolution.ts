import type { Colony } from "./model.ts";

export const maxAscensions = 100;
export const ascensionBonus = (level: number) => 2 ** level;

const baseCost = 1000;
// Each row gives the last reset in a stage and the added base energy
// per reset. Larger steps coincide with conversions and banked skill points.
const stages = [
  [2, 300],
  [3, 400],
  [9, 100],
  [10, 225],
  [18, 65],
  [48, 35],
  [maxAscensions, 55],
];
function target(level: number) {
  let cost = baseCost,
    prior = 0;
  for (const [end, step] of stages) {
    cost += (Math.min(end, level) - prior) * step;
    if (level <= end) break;
    prior = end;
  }
  return cost;
}

export function evolution(c: Colony, rules: "current" | "legacy" = "current") {
  const multiplier = ascensionBonus(c.ascensions);
  // Replay historical logs at the original fixed price.
  const cost =
    rules === "legacy" ? baseCost : target(c.ascensions) * multiplier;
  const complete = c.ascensions >= maxAscensions;
  return {
    multiplier,
    cost,
    complete,
    ready: !complete && c.stock.energy >= cost,
  };
}
