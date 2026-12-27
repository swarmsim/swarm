import type { Colony } from "./model.ts";

export const maxAscensions = 100;
export const ascensionBonus = (level: number) => 2 ** level;

// Match the Nexus bonus so the wait depends on how many the player builds.
// Only historical log replay uses the original fixed price.
export function evolution(c: Colony, rules: "current" | "legacy" = "current") {
  const multiplier = ascensionBonus(c.ascensions);
  const cost = 1000 * (rules === "legacy" ? 1 : multiplier);
  const complete = c.ascensions >= maxAscensions;
  return {
    multiplier,
    cost,
    complete,
    ready: !complete && c.stock.energy >= cost,
  };
}
