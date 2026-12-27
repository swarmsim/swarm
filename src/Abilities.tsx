import { useState } from "react";
import {
  Zap,
  Recycle,
  Map,
  Flame,
  Dna,
  Plus,
  LockKeyhole,
  RotateCcw,
  ChevronsUp,
  Sparkles,
  Orbit,
  Leaf,
  Compass,
} from "lucide-react";
import {
  activeMs,
  availableRanks,
  bonusPercent,
  branches,
  canActivate,
  durationMs,
  perRank,
  points,
  powerIds,
  powers,
  prerequisite,
  rankLimit,
  requires,
  trade,
  tradePercent,
  treeUnlock,
  type Branch,
  type Skill,
  type Power,
} from "../game/abilities.ts";
import type { Colony } from "../game/model.ts";
import { format } from "../game/rank.ts";
import { countdown, Modal } from "./common.tsx";
import type { Controls } from "./Colony.tsx";
import { t, noun } from "./i18n.ts";
import "./abilities.css";

const icons = {
  overdrive: Zap,
  conversion: Recycle,
  harvest: Map,
  frenzy: Flame,
};
const symbols = { metabolism: Leaf, expansion: Compass, transcendence: Orbit };

function effect(c: Colony, id: Power) {
  if (id === "overdrive" || id === "frenzy")
    return t(`ability.${id}Effect`, {
      percent: bonusPercent(c, id),
      seconds: durationMs(c, id) / 1000,
    });
  const price = trade(c, id)!;
  return t("ability.exchange", {
    percent: tradePercent,
    amount: format(price.cost, 2),
    resource: noun(price.resource, 2),
    energy: format(price.energy, 2),
  });
}
function status(c: Colony, id: Power, active: number, left: number) {
  if (c.ascensions < powers[id].unlock)
    return t("ability.locked", { n: powers[id].unlock });
  if (active) return t("ability.active", { time: countdown(active) });
  if (left) return t("ability.cooldown", { time: countdown(left) });
  if (!c.stock.nexus && id !== "frenzy") return t("ability.needsNexus");
  const price = trade(c, id);
  if (price && c.stock[price.resource] < price.minimum)
    return t("ability.reserve", {
      n: format(price.minimum),
      unit: noun(price.resource, price.minimum),
    });
  return t("ability.ready", { n: powers[id].cooldown / 60000 });
}
function PowerButton({ c, act, busy, id }: Controls & { id: Power }) {
  const Icon = icons[id];
  const active = id === "overdrive" || id === "frenzy" ? activeMs(c, id) : 0;
  const left = c.cooldowns?.[id] ?? 0;
  const label = t(`ability.${id}`);
  return (
    <button
      type="button"
      className={`power ${id}${active ? " running" : ""}`}
      aria-label={label}
      aria-describedby={`info-${id} state-${id}`}
      disabled={busy || !canActivate(c, id)}
      onClick={() => act({ type: "ability", id })}
    >
      <span className="powerName">
        <Icon size={17} />
        {label}
      </span>
      <span className="powerEffect" id={`info-${id}`}>
        {effect(c, id)}
      </span>
      <span className="powerStatus" id={`state-${id}`}>
        {status(c, id, active, left)}
      </span>
      {left > 0 && (
        <span
          className="charging"
          style={{ width: 100 * (1 - left / powers[id].cooldown) + "%" }}
        />
      )}
    </button>
  );
}
function pointLabel(c: Colony) {
  const n = points(c);
  return t(n === 1 ? "skill.onePoint" : "skill.points", { n });
}
export function Abilities({
  openTree,
  ...props
}: Controls & { openTree?: () => void }) {
  const { c } = props;
  if (openTree && !c.ascensions) return null;
  return (
    <section className="powers" aria-label={t("ability.title")}>
      <div className="traitHeading">
        <h2>
          <Sparkles size={18} />
          {t("ability.title")}
        </h2>
        {openTree && (
          <button className="treeLink" onClick={openTree}>
            <Dna size={16} />
            {c.ascensions >= treeUnlock ? pointLabel(c) : t("skill.title")}
          </button>
        )}
      </div>
      <div className="powerGrid">
        {powerIds.map((id) => (
          <PowerButton key={id} id={id} {...props} />
        ))}
      </div>
      {!openTree && <p className="powerHint">{t("ability.hint")}</p>}
    </section>
  );
}

function Node({ c, act, busy, id }: Controls & { id: Skill }) {
  const rank = c.skills?.[id] ?? 0;
  const available = availableRanks(c, id);
  const parent = requires(c, id);
  const name = t(`skill.${id}`);
  return (
    <li className={rank ? "learned" : ""}>
      <div className="skillLine">
        <b>{name}</b>
        <span>
          {rank}/{rankLimit}
        </span>
      </div>
      <span className="skillDetail">
        {t(`effect.${id}`, { n: format(perRank[id], 1) })}
      </span>
      <div className="skillButtons">
        {parent ? (
          <span>
            <LockKeyhole size={12} />
            {t("skill.requires", {
              name: t(`skill.${parent}`),
              n: prerequisite,
            })}
          </span>
        ) : rank === rankLimit ? (
          <span>
            <ChevronsUp size={15} />
            {t("skill.full")}
          </span>
        ) : (
          <>
            <button
              aria-label={t("skill.improve", { name })}
              disabled={busy || !available}
              onClick={() => act({ type: "skill", id, order: 1 })}
            >
              <Plus size={13} />1
            </button>
            {available > 1 && (
              <button
                aria-label={t("skill.max", { name })}
                disabled={busy}
                onClick={() => act({ type: "skill", id, order: "max" })}
              >
                {t("skill.all", { n: available })}
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
function Refund({ c, busy, act }: Controls) {
  const [confirm, set] = useState(false);
  const disabled = busy || !c.skills || !!c.refunded;
  return (
    <>
      <button
        className="treeLink"
        disabled={disabled}
        onClick={() => set(true)}
      >
        <RotateCcw size={14} />
        {t("skill.refund")}
      </button>
      {confirm && (
        <Modal title={t("skill.refund")} close={() => set(false)}>
          <p>{t("skill.warning")}</p>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => {
              act({ type: "respec" });
              set(false);
            }}
          >
            {t("skill.confirm")}
          </button>
        </Modal>
      )}
    </>
  );
}
export function SkillTree(props: Controls) {
  const { c } = props;
  const locked = c.ascensions < treeUnlock;
  return (
    <section className="skills">
      <div className="traitHeading">
        <h2>
          <Dna size={21} />
          {t("skill.title")}
        </h2>
        {!locked && <Refund {...props} />}
      </div>
      {locked ? (
        <p className="powerHint">
          {t("skill.locked", { n: treeUnlock, points: c.ascensions })}
        </p>
      ) : (
        <>
          <div className="bank">{pointLabel(c)}</div>
          <p className="powerHint">{t("skill.hint", { n: prerequisite })}</p>
          <div className="branches">
            {(Object.keys(branches) as Branch[]).map((branch) => {
              const Symbol = symbols[branch];
              return (
                <article className={branch} key={branch}>
                  <h3>
                    <Symbol size={20} />
                    {t(`branch.${branch}`)}
                  </h3>
                  <ol>
                    {branches[branch].map((id) => (
                      <Node key={id} id={id} {...props} />
                    ))}
                  </ol>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
