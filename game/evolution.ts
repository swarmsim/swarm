import type { Colony } from "./model.ts";

export const maxAscensions = 100;
export const ascensionBonus = (level: number) => 2 ** level;

const baseCost = 1000;
export const ascensionStepPercent = 5;
// Add a fixed share of the first wait before scaling by Nexus output.
// Keeping this step in whole energy avoids rounding at exact unlock times.
const step = (baseCost * ascensionStepPercent) / 100;

export function evolution(c: Colony, rules: "current" | "legacy" = "current") {
  const multiplier = ascensionBonus(c.ascensions);
  // Replay historical logs at the original fixed price.
  const cost =
    rules === "legacy"
      ? baseCost
      : (baseCost + step * c.ascensions) * multiplier;
  const complete = c.ascensions >= maxAscensions;
  return {
    multiplier,
    cost,
    complete,
    ready: !complete && c.stock.energy >= cost,
  };
}
