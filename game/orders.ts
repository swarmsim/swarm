import { evolve } from "./abilities.ts";
import type { Colony } from "./model.ts";
import { command as projectCommand } from "./projects.ts";
import { biomassRate } from "./records.ts";

// Both editions accept choices only. Costs, clocks and point balances
// come from the colony that has already advanced to the action time.
export function command(
  c: Colony,
  action: Parameters<typeof projectCommand>[1] & { order?: unknown },
): Colony {
  if (
    action.type !== "ability" &&
    action.type !== "skill" &&
    action.type !== "respec"
  )
    return projectCommand(c, action);
  const next = evolve(c, action);
  if (!c.records) return next;
  return {
    ...next,
    records: {
      ...c.records,
      peak: Math.max(c.records.peak, biomassRate(next)),
    },
  };
}
