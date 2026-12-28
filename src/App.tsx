import { Abilities, SkillTree } from "./Abilities.tsx";
import { structureFactor } from "../game/abilities.ts";
import { nexus } from "../game/catalog.ts";
import { readPreference, savePreference } from "./preferences.ts";
import { useEffect, useState } from "react";

import { Brand, SwarmMark } from "./Brand.tsx";
import { IconHexagons } from "@tabler/icons-react";
import {
  ChevronDown,
  Settings2,
  ChartNoAxesCombined,
  Trash2,
  Dna,
  Telescope,
  Trophy,
  Volume2,
  VolumeX,
  ArrowUpRight,
  Check,
  TriangleAlert,
  Lock,
  Orbit,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import { solo } from "./edition.ts";
import { useSolo } from "./solo.ts";
import { DeviceAccess, StartupSignIn } from "./DeviceAccess.tsx";
import { SaveTransfer } from "./SaveTransfer.tsx";
import { useSession, signInQuery } from "./session.ts";
import { useGuide, type Guide } from "./guide.ts";
import {
  Overview,
  Workshop,
  eta,
  Resources,
  useHatchQuantity,
  type Controls,
} from "./Colony.tsx";
import { ascensionBonus, evolution } from "../game/evolution.ts";
import { type Colony } from "../game/model.ts";
import type { Standing, Action, Player } from "../game/protocol.ts";
import { size, format, formatGap } from "../game/rank.ts";
import { ProjectStatus, Projects, UnlockNotice } from "./Projects.tsx";
import { Statistics } from "./Statistics.tsx";
import { Board } from "./Board.tsx";
import { Art, Modal, countdown } from "./common.tsx";
import { t, language, languages, setLanguage, type Lang } from "./i18n.ts";
import "./style.css";

let sound: AudioContext | undefined;
function chime() {
  sound ??= new AudioContext();
  const osc = sound.createOscillator(),
    gain = sound.createGain(),
    now = sound.currentTime;
  osc.frequency.setValueAtTime(420, now);
  osc.frequency.exponentialRampToValueAtTime(850, now + 0.12);
  gain.gain.setValueAtTime(0.045, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
  osc.connect(gain).connect(sound.destination);
  osc.start();
  osc.stop(now + 0.33);
}
function preference(key: string, fallback: boolean) {
  const stored = readPreference(key);
  return stored === null ? fallback : stored === "true";
}
function useSetting(key: string, fallback: boolean) {
  const [value, set] = useState(() => preference(key, fallback));
  return [
    value,
    () => {
      savePreference(key, String(!value));
      set(!value);
    },
  ] as const;
}
const tabs = {
  Colony: IconHexagons,
  Evolution: Dna,
  Projects: Telescope,
  Stats: ChartNoAxesCombined,
  Leaderboard: Trophy,
};
type Tab = keyof typeof tabs;
type Page = Tab | "Achievements";
const pages = (Object.keys(tabs) as Tab[]).filter(
  (page) => !solo || page !== "Leaderboard",
);
type Game = ReturnType<typeof useSolo> | ReturnType<typeof useSession>;
const useGame: (showBoard: boolean) => Game = solo ? useSolo : useSession;
const savedLabel = solo ? "solo.saved" : "status.saved";
const loadingLabel = solo ? "solo.loading" : "loading.connecting";
const privacyLabel = solo ? "solo.privacy" : "settings.privacy";
function EnergyProgress({ c, cost }: { c: Colony; cost: number }) {
  const { energy } = c.stock;
  const { seconds } = eta(c, { energy: cost });
  const remaining = cost - energy;
  const ready = remaining <= 0;
  const have = format(energy, 2),
    need = format(cost);
  // Compact numbers can look identical just before the threshold.
  const label =
    !ready && have === need
      ? t("evolution.remaining", { remaining: formatGap(remaining), need })
      : t("evolution.progress", { have, need });
  return (
    <>
      <progress
        aria-label={t("metric.energy")}
        aria-valuetext={label}
        value={energy}
        max={cost}
      />
      <p className="energyStatus">
        <span>{label}</span>
        {seconds !== undefined && (
          <span className={ready ? "win" : undefined}>
            {ready
              ? t("evolution.ready")
              : t("evolution.wait", { time: countdown(seconds * 1000) })}
          </span>
        )}
      </p>
    </>
  );
}
function Evolution({ c, act, busy }: Controls) {
  const [confirm, set] = useState(false);
  const { multiplier, cost, complete, ready } = evolution(c);
  const price = structureFactor(c);
  return (
    <div className="evolution">
      <h1>{t("page.Evolution")}</h1>
      <Resources c={c} />
      <section className="panel">
        <Art id="adaptation" />
        <div>
          <div className="eyebrow">
            <Orbit />
            {t("evolution.ascension", { n: c.ascensions })}
          </div>
          {complete ? (
            <>
              <h2>{t("evolution.complete")}</h2>
              <p>{t("evolution.completedBody")}</p>
              <strong>{t("evolution.final", { n: format(multiplier) })}</strong>
            </>
          ) : (
            <>
              <h2>{t("evolution.title")}</h2>
              <p>{t("evolution.body")}</p>
              <strong>
                {t("evolution.multiplier", { n: format(multiplier) })}
              </strong>
              <EnergyProgress c={c} cost={cost} />
              <button
                className="primary"
                disabled={!ready || busy}
                onClick={() => set(true)}
              >
                {ready ? <ArrowUpRight /> : <Lock />} {t("evolution.ascend")}
              </button>
            </>
          )}
        </div>
      </section>
      <Abilities {...{ c, act, busy }} />
      <SkillTree {...{ c, act, busy }} />
      {!complete && !c.stock.nexus && (
        <section className="panel">
          <Art id="nexus" />
          <div>
            <h2>{t("evolution.energyTitle")}</h2>
            <p>
              {t("evolution.energyBody", {
                meat: format(nexus.cost.meat * price, 2),
                territory: format(nexus.cost.territory * price, 2),
              })}
            </p>
          </div>
        </section>
      )}
      {confirm && (
        <Modal title={t("evolution.confirmTitle")} close={() => set(false)}>
          <div className="ascensionBonus">
            <Art id="adaptation" />
            <div>
              {t("evolution.bonus")}
              <strong>
                ×{format(multiplier)} →{" "}
                <b>×{format(ascensionBonus(c.ascensions + 1))}</b>
              </strong>
            </div>
          </div>
          <p>{t("evolution.confirmBody")}</p>
          <div className="saveButtons">
            <button onClick={() => set(false)}>{t("backup.cancel")}</button>
            <button
              className="primary"
              disabled={!ready || busy}
              onClick={() => {
                act({ type: "ascend" });
                set(false);
              }}
            >
              {t("evolution.confirm")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Header({
  page,
  go,
  audio,
  toggleAudio,
  open,
  player,
  hinted,
}: {
  page: Page;
  go: (page: Page) => void;
  audio: boolean;
  toggleAudio: () => void;
  open: (value: boolean) => void;
  player: { name: string };
  hinted?: Page;
}) {
  return (
    <header>
      <div className="wrap">
        <Brand home={() => go("Colony")} />
        <nav>
          {pages.map((key) => {
            const Icon = tabs[key];
            return (
              <button
                key={key}
                aria-current={
                  (page === "Achievements" ? "Projects" : page) === key
                    ? "page"
                    : undefined
                }
                onClick={() => go(key)}
              >
                <Icon />
                {t(`page.${key}`)}
                {hinted === key && page !== key && (
                  <span className="dot" aria-label={t("hint.badge")} />
                )}
              </button>
            );
          })}
        </nav>
        <div className="actions">
          <SoundButton audio={audio} toggleAudio={toggleAudio} />
          <button
            className="icon"
            aria-label={t("header.settings")}
            onClick={() => open(true)}
          >
            <Settings2 />
          </button>
          <button
            className="profile"
            aria-label={t("header.profile")}
            onClick={() => open(true)}
          >
            <Art id="drone" />
            <span>{player.name}</span>
            <ChevronDown />
          </button>
        </div>
      </div>
    </header>
  );
}
function Alerts({
  offline,
  error,
  clear,
}: {
  offline: boolean;
  error: string;
  clear: () => void;
}) {
  return (
    <>
      {offline && <div role="alert">{t("alert.offline")}</div>}
      {error && (
        <button role="alert" onClick={clear}>
          {t("alert.dismiss", { error })}
        </button>
      )}
    </>
  );
}
function Status({ game }: { game: Game }) {
  const { offline, busy } = game;
  const failed = "saveFailed" in game && game.saveFailed;
  const label = failed ? "solo.failed" : savedLabel;
  return (
    <footer>
      <span className={failed ? "saveFailed" : undefined}>
        {failed ? <TriangleAlert /> : <Check />}{" "}
        {t(offline ? "status.reconnecting" : busy ? "status.saving" : label)}
      </span>
      <a href="https://github.com/Endogen/swarm">Swarm Simulator · GPLv3</a>
    </footer>
  );
}
function Content({
  page,
  me,
  controls,
  motion,
  rank,
  go,
  guide,
}: {
  page: Page;
  me: Standing;
  controls: Controls;
  motion: boolean;
  rank: number;
  go: (page: Page) => void;
  guide: Guide;
}) {
  const { c } = controls;
  const batch = useHatchQuantity();
  return (
    <>
      <UnlockNotice {...controls} open={() => go("Achievements")} />
      {page === "Colony" && (
        <>
          <Overview
            c={c}
            population={size(me)}
            motion={motion}
            rank={rank}
            showBoard={() => go("Leaderboard")}
          />
          <Abilities {...controls} openTree={() => go("Evolution")} />
          <ProjectStatus c={c} open={() => go("Projects")} />
          <Workshop
            {...controls}
            batch={batch}
            motion={motion}
            guide={guide}
            openEvolution={() => go("Evolution")}
          />
        </>
      )}
      {page === "Evolution" && <Evolution key={c.ascensions} {...controls} />}
      {(page === "Projects" || page === "Achievements") && (
        <Projects {...controls} collection={page === "Achievements"} go={go} />
      )}
      {page === "Stats" && (
        <Statistics c={c} player={me.name} open={() => go("Achievements")} />
      )}
      {!solo && page === "Leaderboard" && <Board id={me.id} />}
    </>
  );
}
function ResetSave({
  game,
  name,
  onReset,
}: {
  game: Game;
  name?: string;
  onReset: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!solo || !("reset" in game)) return null;
  return (
    <div className="resetSave">
      {confirm ? (
        <>
          <p id="reset-warning">
            {name ? t("reset.warning", { name }) : t("reset.damaged")}
          </p>
          <div className="saveButtons">
            <button
              autoFocus
              aria-describedby="reset-warning"
              disabled={game.busy}
              onClick={() => setConfirm(false)}
            >
              {t("backup.cancel")}
            </button>
            <button
              className="primary"
              aria-describedby="reset-warning"
              disabled={game.busy}
              onClick={async () => {
                if (await game.reset()) onReset();
              }}
            >
              {t("reset.confirm")}
            </button>
          </div>
        </>
      ) : (
        <button disabled={game.busy} onClick={() => setConfirm(true)}>
          <Trash2 /> {t("reset.action")}
        </button>
      )}
    </div>
  );
}
function useNameDraft(name: string) {
  const [draft, setDraft] = useState<{ base: string; value: string }>();
  // Once another session saves the draft, follow subsequent changes again.
  if (draft?.value === name) setDraft(undefined);
  const conflict = !!draft && draft.base !== name;
  function edit(value: string) {
    setDraft({ base: draft ? draft.base : name, value });
  }
  return {
    value: draft?.value ?? name,
    conflict,
    edit,
    discard: () => setDraft(undefined),
  };
}
function Rename({
  player,
  controls,
  error,
}: {
  player: Player;
  controls: Controls;
  error: string;
}) {
  const { value, edit, conflict, discard } = useNameDraft(player.name);
  return (
    <form
      className="rename"
      onSubmit={(e) => {
        e.preventDefault();
        if (conflict) return;
        void controls.act({
          type: "rename",
          name: String(new FormData(e.currentTarget).get("name")),
        });
      }}
    >
      <label htmlFor="player-name">{t("settings.name")}</label>
      <div>
        <input
          id="player-name"
          name="name"
          required
          minLength={2}
          maxLength={20}
          value={value}
          onChange={(event) => edit(event.target.value)}
        />
        <button
          type="submit"
          className="primary"
          disabled={controls.busy || conflict}
        >
          {t("settings.save")}
        </button>
      </div>
      {conflict && (
        <p role="alert">
          {t("settings.conflict", { name: player.name })}{" "}
          <button type="button" onClick={discard}>
            {t("settings.current")}
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <p>{t(privacyLabel)}</p>
    </form>
  );
}
function ProfileSettings({
  game,
  player,
  controls,
  close,
}: {
  game: Game;
  player: Player;
  controls: Controls;
  close: () => void;
}) {
  return (
    <>
      <Rename
        key={player.id}
        player={player}
        controls={controls}
        error={game.error}
      />
      {!solo && "linked" in game && (
        <DeviceAccess
          key={player.id}
          playerId={player.id}
          linked={game.linked}
          busy={controls.busy}
        />
      )}
      {solo && "restore" in game && (
        <SaveTransfer
          key={player.id + ":" + player.version}
          player={{ ...player, colony: controls.c }}
          busy={game.busy}
          restore={game.restore}
          onRestored={close}
        />
      )}
    </>
  );
}
function ClockNotice({ game }: { game: Game }) {
  if (!("adjust" in game) || !game.adjust) return null;
  return (
    <div
      role="alert"
      className={game.unsaved ? "clockNotice saveFailed" : "clockNotice"}
    >
      {t(game.unsaved ? "solo.checkpoint" : "solo.clock")}{" "}
      <button disabled={game.busy} onClick={game.adjust}>
        {t("solo.adjust")}
      </button>
    </div>
  );
}
function StartupAccess({ direct }: { direct: boolean }) {
  return (
    <main className="startup">
      <section className="panel">
        <SwarmMark />
        <h1>{t("device.title")}</h1>
        {!direct && <p>{t("error.signup")}</p>}
        <p>{t("device.existing")}</p>
        <StartupSignIn />
        <button
          className="retry"
          onClick={() => (direct ? location.replace("/") : location.reload())}
        >
          {t(direct ? "device.start" : "device.retry")}
        </button>
      </section>
    </main>
  );
}
function signedOut(problem: Game["problem"]) {
  return problem === "error.session" && location.search === signInQuery;
}
function Startup({ game, onRecovery }: { game: Game; onRecovery: () => void }) {
  const { busy, problem, error } = game;
  if (!solo && (problem === "error.signup" || signedOut(problem)))
    return <StartupAccess direct={problem !== "error.signup"} />;
  if (solo && "damaged" in game && game.damaged)
    return (
      <main className="startup">
        <section className="panel" key={game.damaged.raw}>
          <SwarmMark />
          <h1>{t("solo.recover")}</h1>
          <p>{t("solo.corrupt")}</p>
          {error && <div role="alert">{error}</div>}
          <SaveTransfer
            player={game.damaged}
            busy={busy}
            restore={game.restore}
            onRestored={onRecovery}
          />
          <ResetSave game={game} onReset={onRecovery} />
        </section>
      </main>
    );

  return (
    <div className="loading">
      <SwarmMark />
      {t(problem ?? loadingLabel)}
    </div>
  );
}
export function App() {
  const [page, go] = useState<Page>("Colony");
  const game = useGame(page === "Leaderboard");
  const { player, colony: c, send, busy, error, offline, clear, rank } = game;
  const { guide, hinted } = usePageGuide(page, c);
  const [modal, open] = useState(false);
  // Text is looked up when rendering, so switching only needs a re-render.
  const [lang, setLang] = useState(language);
  function changeLanguage(next: Lang) {
    setLanguage(next, true);
    setLang(next);
  }
  const [audio, toggleAudio] = useSetting("audio", false);
  const [motion, toggleMotion] = useSetting(
    "motion",
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  function close() {
    open(false);
    clear();
  }
  const act = createAction(send, close, audio);
  function returnHome() {
    go("Colony");
    close();
  }
  if (!player || !c) return <Startup game={game} onRecovery={returnHome} />;
  const me: Standing = { ...c, id: player.id, name: player.name };
  const controls = { c, busy: busy || offline, act };
  return (
    <div className={motion ? "" : "still"}>
      <Header
        {...{ page, go, audio, toggleAudio, open, player }}
        hinted={hinted}
      />
      <main className="wrap">
        <Alerts offline={offline} error={modal ? "" : error} clear={clear} />
        {solo && <ClockNotice game={game} />}
        <Content
          key={player.id}
          {...{ page, me, controls, motion, rank, go, guide }}
        />
        <Status game={game} />
      </main>
      {modal && (
        <Modal title={t("settings.title")} close={close}>
          <ProfileSettings {...{ game, player, controls, close }} />
          <h3 className="preferences">{t("settings.preferences")}</h3>
          <label className="setting">
            {t("settings.language")}
            <select
              value={lang}
              onChange={(e) => changeLanguage(e.target.value as Lang)}
            >
              {(Object.keys(languages) as Lang[]).map((key) => (
                <option key={key} value={key} lang={key}>
                  {languages[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="setting">
            {t("settings.sound")}
            <input type="checkbox" checked={audio} onChange={toggleAudio} />
          </label>
          <label className="setting">
            {t("settings.motion")}
            <input type="checkbox" checked={motion} onChange={toggleMotion} />
          </label>
          <label className="setting">
            {t("settings.hints")}
            <input
              type="checkbox"
              checked={guide.enabled}
              onChange={guide.toggle}
            />
          </label>
          <ResetSave
            key={player.id + ":" + player.version}
            game={game}
            name={player.name}
            onReset={returnHome}
          />
        </Modal>
      )}
    </div>
  );
}

function createAction(
  send: (a: Action) => Promise<boolean>,
  close: () => void,
  audio: boolean,
) {
  return async function act(a: Action) {
    if (await send(a)) {
      if (a.type === "rename") close();
      if (audio) chime();
    }
  };
}

function usePageGuide(page: Page, c: Controls["c"] | undefined) {
  const guide = useGuide(c);
  // Seeing the Evolution page teaches what ascension is.
  useEffect(() => {
    if (page === "Evolution") guide.complete("evolution");
  }, [page]);
  const hinted: Page | undefined =
    guide.lesson?.target === "Evolution" ? "Evolution" : undefined;
  return { guide, hinted };
}

function SoundButton({
  audio,
  toggleAudio,
}: {
  audio: boolean;
  toggleAudio: () => void;
}) {
  return (
    <button
      className="icon"
      aria-label={t("header.sound")}
      aria-pressed={audio}
      onClick={() => {
        if (!audio) chime();
        toggleAudio();
      }}
    >
      {audio ? <Volume2 /> : <VolumeX />}
    </button>
  );
}
