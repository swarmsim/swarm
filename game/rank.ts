import { catalog } from "./catalog.ts";
import { threshold } from "./projects.ts";
import { biomassRate } from "./records.ts";
import type { Standing, Stats } from "./protocol.ts";
export const metrics = {
  harvest: "Lifetime biomass",
  size: "Swarm size",
  rate: "Biomass /s",
  territory: "Territory",
  energy: "Energy",
  ascensions: "Ascensions",
};
export type Metric = keyof typeof metrics;
const units = catalog.filter((x) => x.group === "Units");
export function size(s: Standing) {
  let sum = 0;
  for (const item of units) sum += Math.floor(s.stock[item.id]);
  return sum;
}
export function stats(p: Standing) {
  return {
    ...p,
    milestone: p.harvest >= threshold,
    size: size(p),
    rate: biomassRate(p),
    territory: p.stock.territory,
    energy: p.stock.energy,
  };
}
// Only leaderboard values are rounded. A stable key makes ties transitive
// across save boundaries, historical snapshots and different sort orders.
function score(n: number) {
  return n === 0 ? 0 : Number(n.toPrecision(12));
}
export function scores<T extends Stats>(p: T): T {
  return {
    ...p,
    harvest: score(p.harvest),
    rate: score(p.rate),
    territory: score(p.territory),
    energy: score(p.energy),
    size: Number.isSafeInteger(p.size) ? p.size : score(p.size),
  };
}
export function byMetric(key: Metric) {
  return (a: Stats & { id: string }, b: Stats & { id: string }) =>
    b[key] - a[key] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function rank(players: Standing[], key: Metric) {
  return players.map((p) => scores(stats(p))).sort(byMetric(key));
}
// Number display follows the interface language. Values are rounded down
// so a displayed amount never looks affordable when it is not. German
// suffixes use a no-break space so "Mio." never wraps away from its number.
const styles = {
  en: { tag: "en-US", short: ["", "K", "M", "B", "T", "Qa", "Qi"] },
  de: {
    tag: "de-DE",
    short: [
      "",
      "\u00a0Tsd.",
      "\u00a0Mio.",
      "\u00a0Mrd.",
      "\u00a0Bio.",
      "\u00a0Brd.",
      "\u00a0Trill.",
    ],
  },
};
function numberFormats(lang: keyof typeof styles) {
  const { tag, short } = styles[lang];
  const decimal = (places: number) =>
    new Intl.NumberFormat(tag, {
      maximumFractionDigits: places,
      roundingMode: "trunc",
    });
  const scientific = new Intl.NumberFormat(tag, {
    notation: "scientific",
    maximumSignificantDigits: 3,
    roundingMode: "trunc",
  });
  return {
    short,
    decimal,
    scientific,
    common: [decimal(0), decimal(1), decimal(2)],
  };
}
let style = numberFormats("en");
export function setNumberLocale(lang: keyof typeof styles) {
  style = numberFormats(lang);
}
export function format(n: number, places = 0) {
  if (n < 10000)
    return (style.common[places] ?? style.decimal(places)).format(n);
  return compact(n, false);
}
// log10 rounds the last few numbers below a power of ten up to the
// next exponent. Count decimal digits before choosing the suffix.
function compact(n: number, tight: boolean) {
  if (n >= 1e21) return style.scientific.format(n).replace("E", "e");
  const digits = String(Math.trunc(n));
  const power = Math.floor((digits.length - 1) / 3);
  const point = digits.length - 3 * power;
  const places = tight ? 3 - point : 2;
  const scaled = Number(
    digits.slice(0, point) + "." + digits.slice(point, point + places),
  );
  return style.common[places].format(scaled) + style.short[power];
}
export function short(n: number) {
  return n < 10000 ? format(n) : compact(n, true);
}
export function brief(n: number) {
  return format(n, n < 10 ? 2 : 0);
}
export function formatGap(difference: number) {
  return difference > 0 && difference < 0.01
    ? "<" + format(0.01, 2)
    : brief(difference);
}
