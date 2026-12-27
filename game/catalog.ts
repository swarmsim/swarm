export type Stock = Record<string, number>;
export type Item = {
  id: string;
  name: string;
  group: "Units" | "Structures" | "Upgrades";
  cost: Stock;
  output: string;
  rate: number;
  tier: number;
  description?: string;
};
// Swarm Simulator unit values, adapted from the original spreadsheet (52bb61d).
// Order determines tier and the worker production cascade.
type UnitRow = [
  id: string,
  name: string,
  cost: Stock,
  output: string,
  rate: number,
];
function units(rows: UnitRow[]): Item[] {
  return rows.map(([id, name, cost, output, rate], index) => ({
    id,
    name,
    group: "Units",
    cost,
    output,
    rate,
    tier: index + 1,
  }));
}
export const initial: Stock = { invisiblehatchery: 1, meat: 35, larva: 10 };
// prettier-ignore
export const workers = units([
  ["drone", "Drone", { meat: 10, larva: 1 }, "meat", 1],
  ["queen", "Queen", { meat: 810, drone: 100, larva: 1 }, "drone", 2],
  ["nest", "Nest", { meat: 72900, queen: 1000, larva: 1 }, "queen", 3],
  ["greaterqueen", "Greater queen", { meat: 6561000, nest: 10000, larva: 1 }, "nest", 4],
  ["hive", "Hive", { meat: 590490000, greaterqueen: 100000, larva: 1 }, "greaterqueen", 5],
  ["hivequeen", "Hive queen", { meat: 5.31441e10, hive: 1000000, larva: 1 }, "hive", 6],
  ["empress", "Hive empress", { meat: 4.782969e12, hivequeen: 10000000, larva: 1 }, "hivequeen", 7],
  ["prophet", "Neuroprophet", { meat: 4.3046721e14, empress: 100000000, larva: 1 }, "empress", 8],
  ["goddess", "Hive neuron", { meat: 3.8742e16, prophet: 1e9, larva: 1 }, "prophet", 9],
  ["pantheon", "Neural cluster", { meat: 3.48678e18, goddess: 1e10, larva: 1 }, "goddess", 10],
  ["pantheon2", "Hive network", { meat: 3.13811e20, pantheon: 1e12, larva: 1 }, "pantheon", 11],
  ["pantheon3", "Lesser hive mind", { meat: 2.8243e22, pantheon2: 1e14, larva: 1 }, "pantheon2", 12],
  ["pantheon4", "Hive mind", { meat: 2.54187e24, pantheon3: 1e16, larva: 1 }, "pantheon3", 13],
  ["pantheon5", "Arch-mind", { meat: 2.28768e26, pantheon4: 1e19, larva: 1 }, "pantheon4", 14],
  ["overmind", "Overmind", { meat: 2.05891e28, pantheon5: 1e23, larva: 1 }, "pantheon5", 15],
  ["overmind2", "Overmind II", { meat: 1.85302e30, overmind: 1e28, larva: 1 }, "overmind", 16],
  ["overmind3", "Overmind III", { meat: 1.66772e32, overmind2: 1e34, larva: 1 }, "overmind2", 17],
  ["overmind4", "Overmind IV", { meat: 1.50095e34, overmind3: 1e41, larva: 1 }, "overmind3", 18],
  ["overmind5", "Overmind V", { meat: 1.35085e36, overmind4: 1e49, larva: 1 }, "overmind4", 19],
  ["overmind6", "Overmind VI", { meat: 1.21577e38, overmind5: 1e58, larva: 1 }, "overmind5", 20],
]);
// prettier-ignore
export const scouts = units([
  ["swarmling", "Swarmling", { meat: 750, larva: 1 }, "territory", 0.07],
  ["stinger", "Stinger", { meat: 337500, larva: 1 }, "territory", 3.15],
  ["spider", "Arachnomorph", { meat: 151875000, larva: 1 }, "territory", 141.75],
  ["mosquito", "Culicimorph", { meat: 6.834375e10, larva: 1 }, "territory", 6378.75],
  ["locust", "Locust", { meat: 3.07546875e13, larva: 1 }, "territory", 287043.75],
  ["roach", "Roach", { meat: 1.38396e16, larva: 1 }, "territory", 12916968.75],
  ["giantspider", "Giant arachnomorph", { meat: 6.22782e18, larva: 1 }, "territory", 581263593.8],
  ["centipede", "Chilopodomorph", { meat: 2.80252e21, larva: 1 }, "territory", 2.6156861719e10],
  ["wasp", "Wasp", { meat: 1.26113e24, larva: 1 }, "territory", 1.177058777344e12],
  ["devourer", "Devourer", { meat: 5.6751e26, larva: 1 }, "territory", 5.2967644980469e13],
  ["goon", "Goon", { meat: 2.5538e29, larva: 1 }, "territory", 2.38354e15],
]);
function item(
  id: string,
  name: string,
  cost: Stock,
  output: string,
  rate: number,
  description?: string,
): Item {
  return {
    id,
    name,
    cost,
    output,
    rate,
    group: description ? "Upgrades" : "Structures",
    tier: 0,
    description,
  };
}
export const nexus = item(
  "nexus",
  "Nexus",
  { meat: 1000, territory: 1 },
  "energy",
  0.35,
);
export const catalog = [
  ...workers,
  ...scouts,
  item("hatchery", "Hatchery", { meat: 250 }, "larva", 2),
  item("expansion", "Expansion", { territory: 5 }, "larva", 10),
  nexus,
  item(
    "metabolism",
    "Metabolism",
    { meat: 500 },
    "meat",
    2,
    "Double drone production of biomass",
  ),
  item(
    "incubation",
    "Incubation",
    { territory: 10 },
    "larva",
    2,
    "Double all larva production",
  ),
  item(
    "synapse",
    "Synaptic link",
    { energy: 5 },
    "drone",
    2,
    "Double queen production of drones",
  ),
  item(
    "adaptation",
    "Adaptation",
    { energy: 10 },
    "territory",
    2,
    "Double territory gained by all scouts",
  ),
];
export const resources = ["meat", "larva", "territory", "energy"];
export const names: Record<string, string> = {
  ...Object.fromEntries(catalog.map((x) => [x.id, x.name])),
  meat: "Biomass",
  larva: "Larvae",
  territory: "Territory",
  energy: "Energy",
};
