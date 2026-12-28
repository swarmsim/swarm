import { activeMs, timedFactor } from "../game/abilities.ts";
import { useEffect, useRef, useState } from "react";
import {
  Orbit,
  Trophy,
  ChevronsUp,
  Boxes,
  Bug,
  Target,
  Activity,
  ArrowUpRight,
  Check,
  Plus,
  Maximize2,
  Minimize2,
  ChevronRight,
  Clock3,
  Sparkles,
  X,
} from "lucide-react";
import { IconHexagons } from "@tabler/icons-react";
import {
  catalog,
  resources,
  workers,
  scouts,
  type Item,
} from "../game/catalog.ts";
import {
  type Colony,
  type Order,
  advance,
  limit,
  nextNexusGain,
  output,
  production,
  quote,
} from "../game/model.ts";
import { evolution } from "../game/evolution.ts";
import { format, short } from "../game/rank.ts";
import type { Action } from "../game/protocol.ts";
import { Emblem, worldName } from "./Rewards.tsx";
import { solo } from "./edition.ts";
import { readPreference, savePreference } from "./preferences.ts";
import { Art } from "./common.tsx";
import { t, rich, name, noun, description, language } from "./i18n.ts";
import type { Guide, Lesson } from "./guide.ts";

export type Controls = { c: Colony; act: (a: Action) => void; busy: boolean };
function WorldTitle({ c }: { c: Colony }) {
  return (
    <>
      <div className="eyebrow">
        {c.emblem ? <Emblem /> : <Orbit size={16} />}
        {c.title
          ? t(`title.${c.title}`)
          : t(solo ? "solo.title" : "world.homeworld")}
      </div>
      <h1>{worldName(c.world)}</h1>
    </>
  );
}
export function World({
  c,
  motion,
  population,
  rank,
  showBoard,
}: {
  c: Colony;
  motion: boolean;
  population: number;
  rank: number;
  showBoard: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const count = useRef(population);
  const [expanded, expand] = useState(false);
  useEffect(() => {
    count.current = population;
  }, [population]);
  useFlight(motion, holder, count);
  // New players see the full homeworld; returning players get a shorter
  // scene so the hatching controls sit higher. Decided once per visit so
  // the layout never shifts under the cursor mid-play.
  const [compact] = useState(population > 0);
  const state = expanded ? "expanded" : compact ? "compact" : "";
  return (
    <div className={"world " + state} data-world={c.world} ref={holder}>
      <div className="worldContent">
        <WorldTitle c={c} />
        <div className="summary">
          <div>
            <span>
              <IconHexagons /> {t("world.size")}
            </span>
            <strong>{format(population)}</strong>
          </div>
          {solo ? (
            <div>
              <span>
                <Art id="meat" /> {t("metric.harvest")}
              </span>
              <strong>{format(c.harvest)}</strong>
            </div>
          ) : (
            <button onClick={showBoard}>
              <span>
                <Trophy /> {t("world.rank")}
              </span>
              <strong>
                {rank ? "#" + rank : "–"} <ArrowUpRight size={17} />
              </strong>
            </button>
          )}
        </div>
      </div>
      <button
        className="expand icon"
        aria-label={t(expanded ? "world.collapse" : "world.expand")}
        aria-pressed={expanded}
        onClick={() => expand(!expanded)}
      >
        {expanded ? <Minimize2 /> : <Maximize2 />}
      </button>
    </div>
  );
}
export function Overview({
  c,
  motion,
  population,
  rank,
  showBoard,
}: {
  c: Colony;
  motion: boolean;
  population: number;
  rank: number;
  showBoard: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [pinned, pin] = useState(false);
  useEffect(() => {
    const target = ref.current?.querySelector(".resources");
    if (!target || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) =>
      pin(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    watch.observe(target);
    return () => watch.disconnect();
  }, []);
  const rates = production(c);
  return (
    <>
      <section className="panel overview" ref={ref}>
        <World c={c} {...{ motion, population, rank, showBoard }} />
        <Resources c={c} />
      </section>
      {/* A compact copy of the resources stays in view while scrolling. */}
      <div className={"ticker" + (pinned ? " pinned" : "")} aria-hidden="true">
        <div className="wrap">
          {resources.map((id) => (
            <span key={id}>
              <Art id={id} />
              <b>
                {c.stock[id] < 100
                  ? format(c.stock[id], decimals(id))
                  : short(c.stock[id])}
              </b>
              <small>+{format(rates[id], 2)}/s</small>
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
const decimals = (id: string) =>
  id === "territory" || id === "energy" ? 2 : 0;
export function Resources({ c }: { c: Colony }) {
  const rates = production(c);
  return (
    <div className="resources">
      {resources.map((id) => (
        <div key={id} className={"resource " + id}>
          <Art id={id} />
          <div>
            <span>{name(id, 2)}</span>
            <div className="amount">
              <strong>{format(c.stock[id], decimals(id))}</strong>
              <small>+{format(rates[id], 2)}/s</small>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
const groups = { Units: Bug, Structures: Boxes, Upgrades: ChevronsUp };
type Group = keyof typeof groups;
function Tip({ lesson, dismiss }: { lesson: Lesson; dismiss: () => void }) {
  return (
    <p className="tip" role="note">
      <Sparkles />
      {t(`guide.${lesson.id}`)}
      <button aria-label={t("guide.dismiss")} onClick={dismiss}>
        <X />
      </button>
    </p>
  );
}
function capacity(item: Item, c: Colony) {
  const unit = item.group === "Units";
  return {
    maxed: c.stock[item.id] >= (unit ? limit : 100),
    ceiling: t(unit ? "unit.full" : "unit.maxLevel"),
  };
}
function unitDescription(c: Colony, item: Item, maxed: boolean) {
  if (item.id === "nexus") {
    const rate = maxed ? production(c).energy : nextNexusGain(c);
    return rich(maxed ? "unit.nexusTotal" : "unit.nexusGain", {
      rate: <b>{format(Number(rate.toPrecision(12)), rate < 1 ? 5 : 2)}</b>,
    });
  }
  const rate = output(c, item);
  return (
    description(item.id) ??
    rich("unit.produces", {
      rate: <b>{format(rate, 2)}</b>,
      unit: noun(item.output, rate),
    })
  );
}
function UnitRow({
  item,
  c,
  order,
  act,
  busy,
  tip,
  guided,
}: Controls & {
  item: Item;
  order: Order;
  tip?: React.ReactNode;
  guided?: boolean;
}) {
  const { id, group } = item;
  const { quantity, cost, canBuy, tooSmall } = quote(c, id, order);
  const { maxed, ceiling } = capacity(item, c);
  return (
    <div className="unit">
      <div className="portrait">
        <Art id={id} />
      </div>
      <div className="identity">
        <h3>
          {name(id)}{" "}
          <span>
            <data value={c.stock[id]} key={format(c.stock[id])}>
              {format(c.stock[id])}
            </data>
          </span>
        </h3>
        <p>{unitDescription(c, item, maxed)}</p>
        {tip}
      </div>
      {!maxed && (
        <Cost id={id} cost={cost} c={c} wait={!canBuy} tooSmall={tooSmall} />
      )}
      <button
        className={"primary" + (guided && canBuy && !busy ? " guided" : "")}
        disabled={!canBuy || busy}
        aria-label={
          maxed
            ? ceiling
            : t(`buyLabel.${group}`, {
                n: format(quantity),
                unit: name(id, quantity),
              })
        }
        onClick={() => act({ type: "buy", id, order })}
      >
        {maxed ? ceiling : t(`buy.${group}`, { n: short(quantity) })}
      </button>
    </div>
  );
}
function visibleUnits(c: Colony) {
  const targets = remainingGoals(c)
    .slice(0, 3)
    .map(([id]): string => id);
  const show = (chain: Item[], minimum: number) =>
    chain.filter(
      (unit, i) =>
        i < minimum ||
        targets.includes(unit.id) ||
        c.stock[chain[i - 1].id] > 0 ||
        c.stock[unit.id] > 0,
    );
  return [...show(workers, 2), ...show(scouts, 2)];
}
const goals = [
  ["drone", 10],
  ["queen", 1],
  ["swarmling", 1],
  ["hatchery", 1],
  ["metabolism", 1],
  ["nexus", 1],
  ["expansion", 1],
  ["nest", 1],
  ["synapse", 1],
] as const;
function remainingGoals(c: Colony) {
  // Only workers are consumed. Every higher worker proves its prerequisite
  // hatch goals in this run, even after the activity log rolls over.
  const highest = workers.findLastIndex((w) => c.stock[w.id] > 0);
  return goals.filter(([id, n]) => {
    const tier = workers.findIndex((w) => w.id === id);
    return c.stock[id] < n && (tier < 0 || tier >= highest);
  });
}
function Goals({ c, focus }: { c: Colony; focus: (item: Item) => void }) {
  const left = remainingGoals(c);
  return (
    <section className="panel goals">
      <h2>
        <Target />
        {t("goals.title")}{" "}
        <span>
          {goals.length - left.length} / {goals.length}
        </span>
      </h2>
      {!left.length && (
        <p>
          {t("goals.done")}
          {!evolution(c).complete && " " + t("goals.evolve")}
        </p>
      )}
      {left.slice(0, 3).map(([id, target]) => {
        const item = catalog.find((x) => x.id === id)!;
        return (
          <button key={id} onClick={() => focus(item)}>
            <span>
              <Art id={id} />
              {t(`goal.${id}`)}
              <ChevronRight />
            </span>
            <span className="goalText">
              {t(`goalTask.${item.group}`, {
                n: target,
                unit: noun(id, target),
              })}{" "}
              <b>
                {format(c.stock[id])} / {target}
              </b>
            </span>
            <progress max={target} value={c.stock[id]} />
          </button>
        );
      })}
    </section>
  );
}
// Where the goals panel stacks below the units, the next goal stays on top.
function NextGoal({ c, focus }: { c: Colony; focus: (item: Item) => void }) {
  const [next] = remainingGoals(c);
  if (!next) return null;
  const [id, target] = next;
  const item = catalog.find((x) => x.id === id)!;
  return (
    <button className="nextGoal" onClick={() => focus(item)}>
      <Target />
      <span>
        <small>{t("goals.next")}</small>
        {t(`goal.${id}`)}
      </span>
      <b>
        {format(c.stock[id])} / {target}
      </b>
      <ChevronRight />
    </button>
  );
}
function Log({ c }: { c: Colony }) {
  const [open, toggle] = useState(false);
  return (
    <section className="panel log">
      <h2>
        <Activity />
        {t("log.title")}
      </h2>
      {c.log.slice(0, open ? 20 : 4).map(({ time, id, quantity }, i) => {
        const { group, message } = describe(id, quantity);
        return (
          <div key={time + "-" + i}>
            {group ? <Plus /> : <Check />}
            {message}
            <time>
              {new Date(time).toLocaleTimeString(language(), {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </div>
        );
      })}
      {c.log.length > 4 && (
        <button onClick={() => toggle(!open)}>
          {t(open ? "log.less" : "log.more")}
        </button>
      )}
    </section>
  );
}
type SelectGroup = (group: Group) => void;
function useGoalFocus(select: SelectGroup, motion: boolean) {
  const [highlight, mark] = useState("");
  function focus(item: Item) {
    select(item.group);
    mark(item.id);
    requestAnimationFrame(() =>
      document.getElementById(item.id)?.scrollIntoView({
        block: "center",
        behavior: motion ? "smooth" : "instant",
      }),
    );
    setTimeout(() => mark(""), 1600);
  }
  return { highlight, focus };
}
function lessonTarget(guide: Guide | undefined, group: Group) {
  // Where the current hint points: a row in some tab, or another page.
  const lesson = guide?.lesson;
  const dismiss = () => lesson && guide?.complete(lesson.id);
  const goal = lesson && catalog.find((x) => x.id === lesson.target);
  const home: Group | undefined =
    lesson?.target === "quantity" ? "Units" : goal?.group;
  const away = lesson && home !== group;
  return { lesson, dismiss, goal, home, away };
}
function GroupTabs({
  group,
  select,
  home,
}: {
  group: Group;
  select: SelectGroup;
  home?: Group;
}) {
  return (
    <div className="tabs">
      {(Object.keys(groups) as Group[]).map((key) => {
        const Icon = groups[key];
        return (
          <button
            key={key}
            aria-pressed={key === group}
            onClick={() => select(key)}
          >
            <Icon />
            {t(`group.${key}`)}
            {home !== group && home === key && (
              <span className="dot" aria-label={t("hint.badge")} />
            )}
          </button>
        );
      })}
    </div>
  );
}
const batchSizes = [1, 10, "half", "max"] as const;
type BatchSize = (typeof batchSizes)[number];

export function useHatchQuantity() {
  const [order, setOrder] = useState<BatchSize>(() => {
    const saved = readPreference("hatchQuantity");
    return batchSizes.find((n) => String(n) === saved) ?? 1;
  });
  function choose(n: BatchSize) {
    setOrder(n);
    savePreference("hatchQuantity", String(n));
  }
  return { order, choose };
}
function Batch({
  order,
  choose,
  guide,
}: ReturnType<typeof useHatchQuantity> & { guide?: Guide }) {
  const lesson = guide?.lesson;
  return (
    <div
      className={"quantity" + (lesson?.target === "quantity" ? " guided" : "")}
      aria-label={t("unit.quantity")}
    >
      {batchSizes.map((n) => (
        <button
          key={n}
          aria-pressed={order === n}
          onClick={() => {
            choose(n);
            if (n !== 1) guide?.complete("bulk");
          }}
        >
          {n === "max" ? t("unit.max") : n === "half" ? "50%" : "×" + n}
        </button>
      ))}
    </div>
  );
}
function GuideLink({
  lesson,
  home,
  goal,
  focus,
  select,
  openEvolution,
  dismiss,
}: {
  lesson: Lesson;
  home?: Group;
  goal?: Item;
  focus: (item: Item) => void;
  select: SelectGroup;
  openEvolution?: () => void;
  dismiss: () => void;
}) {
  return (
    <div className="guideStrip">
      <button
        onClick={() =>
          goal ? focus(goal) : home ? select(home) : openEvolution?.()
        }
      >
        <Sparkles />
        <span>{t(`guide.${lesson.id}`)}</span>{" "}
        <b>
          {t("guide.open", {
            place: t(home ? `group.${home}` : "page.Evolution"),
          })}
        </b>
        <ChevronRight />
      </button>
      <button aria-label={t("guide.dismiss")} onClick={dismiss}>
        <X />
      </button>
    </div>
  );
}
function groupItems(c: Colony, group: Group) {
  return group === "Units"
    ? visibleUnits(c)
    : catalog.filter((x) => x.group === group);
}
function WorkshopRows({
  group,
  order,
  highlight,
  lesson,
  dismiss,
  ...props
}: Controls & {
  group: Group;
  order: Order;
  highlight: string;
  lesson?: Lesson;
  dismiss: () => void;
}) {
  const { c } = props;
  const items = groupItems(c, group);
  const tipRow = lesson?.target === "quantity" ? "drone" : lesson?.target;
  return (
    <>
      {items.map((item) => (
        <div
          id={item.id}
          key={item.id}
          className={highlight === item.id ? "highlight" : ""}
        >
          <UnitRow
            {...props}
            item={item}
            order={group === "Units" ? order : 1}
            tip={
              lesson &&
              tipRow === item.id && <Tip lesson={lesson} dismiss={dismiss} />
            }
            guided={lesson?.target === item.id}
          />
        </div>
      ))}
    </>
  );
}
export function Workshop({
  batch,
  guide,
  openEvolution,
  motion = true,
  ...props
}: Controls & {
  batch: ReturnType<typeof useHatchQuantity>;
  guide?: Guide;
  motion?: boolean;
  openEvolution?: () => void;
}) {
  const { c } = props;
  const [group, select] = useState<Group>("Units");
  const { focus, highlight } = useGoalFocus(select, motion);
  const { lesson, dismiss, goal, home, away } = lessonTarget(guide, group);
  return (
    <div className="layout">
      <div>
        {!lesson && <NextGoal c={c} focus={focus} />}
        <section className="panel workshop">
          <div className="toolbar">
            <GroupTabs {...{ group, select, home }} />
            {group === "Units" && <Batch {...batch} guide={guide} />}
          </div>
          {lesson && away && (
            <GuideLink
              {...{ lesson, home, goal, focus, select, openEvolution, dismiss }}
            />
          )}
          <WorkshopRows
            {...props}
            order={batch.order}
            {...{ group, highlight, dismiss }}
            lesson={away ? undefined : lesson}
          />
        </section>
        <div className="hint">
          <Clock3 />{" "}
          {t(group === "Units" ? "workshop.awayHint" : "workshop.levelHint")}
        </div>
      </div>
      <aside>
        <Goals c={c} focus={focus} />
        <Log c={c} />
      </aside>
    </div>
  );
}

// Constant rates have an exact solution. For a growing worker chain,
// bracket the first affordable instant, then refine to a fraction of a second.
const yearSeconds = 365 * 86400;
function growing(c: Colony, key: string) {
  if (key === "meat" && c.projects?.active && c.stock.drone > 0) return true;
  const source = workers.findIndex((w) => w.output === key);
  return source >= 0 && workers.some((w, i) => i > source && c.stock[w.id] > 0);
}
function forecast(c: Colony, key: string, target: number) {
  const covered = (seconds: number) =>
    advance(c, c.at + seconds * 1000).stock[key] >= target;
  let lo = 0,
    hi = 1;
  while (hi < yearSeconds && !covered(hi)) {
    lo = hi;
    hi *= 2;
  }
  if (hi >= yearSeconds && !covered(yearSeconds)) return yearSeconds;
  while (hi - lo > 0.05) {
    const mid = (lo + hi) / 2;
    if (covered(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
// Constant-rate purchases can span the end of a temporary boost.
// Growing worker chains are handled by forecast using the full simulation.
function waitForStock(c: Colony, key: string, missing: number, rate: number) {
  const fast = missing / rate;
  if (!c.cooldowns || key === "larva") return fast;
  const id = key === "energy" ? "overdrive" : "frenzy";
  const remaining = activeMs(c, id) / 1000;
  return remaining > 0 && fast > remaining
    ? remaining + (fast - remaining) * timedFactor(c, id)
    : fast;
}
export function eta(c: Colony, cost: Colony["stock"]) {
  const rates = production(c);
  let seconds = 0;
  for (const [key, n] of Object.entries(cost)) {
    const missing = n - c.stock[key];
    if (missing <= 0) continue;
    if (growing(c, key)) seconds = Math.max(seconds, forecast(c, key, n));
    else if (rates[key] > 0)
      seconds = Math.max(seconds, waitForStock(c, key, missing, rates[key]));
    else return { missing: key, amount: missing };
  }
  return { seconds };
}
export function duration(seconds: number) {
  if (seconds < 60) return t("time.s", { n: Math.max(1, Math.ceil(seconds)) });
  if (seconds < 3600) return t("time.m", { n: Math.round(seconds / 60) });
  if (seconds < 86400) return t("time.h", { n: Math.round(seconds / 3600) });
  if (seconds < 365 * 86400)
    return t("time.d", { n: Math.round(seconds / 86400) });
  return t("time.year");
}
type Price = { id: string; c: Colony; cost: Colony["stock"] };
function Wait({ id, c, cost }: Price) {
  const { seconds, missing, amount = 0 } = eta(c, cost);
  // A saved bulk order can exceed the starting biomass. Waiting cannot
  // unlock it until the player hatches a smaller batch of drones.
  if (missing === "meat")
    return id === "drone" ? (
      <span className="eta">{t("wait.firstDrones")}</span>
    ) : null;
  return (
    <span className="eta">
      <Clock3 />
      {!missing
        ? t("wait.ready", { time: duration(seconds ?? 0) })
        : resources.includes(missing)
          ? t("wait.noIncome", { unit: noun(missing, 2) })
          : t("wait.needs", {
              n: format(Math.ceil(amount)),
              unit: noun(missing, Math.ceil(amount)),
            })}
    </span>
  );
}
function Cost({
  id,
  cost,
  c,
  wait,
  tooSmall,
}: Price & {
  wait: boolean;
  tooSmall: boolean;
}) {
  return (
    <div className="cost" aria-label={t("unit.cost")}>
      {Object.entries(cost).map(([k, n]) => (
        <span key={k} className={n > c.stock[k] ? "short" : ""}>
          <Art id={k} />
          {format(n)}
          {"\n"}
          {name(k, n)}
        </span>
      ))}
      {tooSmall ? (
        <span className="eta">{t("wait.tooSmall")}</span>
      ) : (
        wait && <Wait id={id} c={c} cost={cost} />
      )}
    </div>
  );
}
function describe(id: string, quantity: number) {
  const group = catalog.find((x) => x.id === id)?.group;
  return {
    group,
    message: group
      ? t(`log.${group}`, {
          n: format(quantity),
          unit: group === "Upgrades" ? name(id) : noun(id, quantity),
        })
      : t(id === "start" ? "log.start" : "log.ascend"),
  };
}
function useFlight(
  motion: boolean,
  holder: React.RefObject<HTMLDivElement | null>,
  count: React.RefObject<number>,
) {
  useEffect(() => {
    let cleanup: (() => void) | undefined,
      done = false;
    if (motion)
      void import("./flight.ts")
        .then(({ attach }) => {
          if (!done && holder.current)
            cleanup = attach(holder.current, () => count.current);
        })
        .catch(() => console.warn("Flight unavailable. Using still scenery."));
    return () => {
      done = true;
      cleanup?.();
    };
  }, [motion]);
}
