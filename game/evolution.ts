import type { Colony } from "./model.ts";

export const maxAscensions = 100;
export const ascensionBonus = (level: number) => 2 ** level;

const baseCost = 1000;
// The first three resets sharply shorten construction time. Once colonies
// have many Nexuses, a gentler middle stretch keeps the pace rising.
// Restore the normal step when late colonies can skip energy upgrades.
function target(level: number) {
  const opening = Math.min(level, 3);
  const middle = Math.min(Math.max(level - 18, 0), 30);
  const standard = level - opening - middle;
  return baseCost + opening * 300 + standard * 65 + middle * 35;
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
