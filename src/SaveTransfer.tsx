import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import {
  DamagedSave,
  exportSave,
  parseBackup,
  type Backup,
} from "../game/local.ts";
import type { Player } from "../game/protocol.ts";
import { format } from "../game/rank.ts";
import { language, t } from "./i18n.ts";

function download(player: Player | DamagedSave) {
  const now = Date.now();
  const stamp = new Date(now).toISOString().slice(0, 19).replaceAll(":", "-");
  const link = document.createElement("a");
  const damaged = player instanceof DamagedSave;
  link.download = `swarm-${damaged ? "original" : player.name}-${stamp}.json`;
  link.href =
    "data:application/json;charset=utf-8," +
    encodeURIComponent(damaged ? player.raw : exportSave(player, now));
  link.click();
}

function Preview({ backup }: { backup: Backup }) {
  const { name, colony } = backup;
  const time = new Date(colony.at);
  return (
    <div className="savePreview" role="status">
      <div>
        <b>{name}</b>
        <time dateTime={time.toISOString()}>
          {time.toLocaleString(language(), {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </time>
      </div>
      <p>
        {t("metric.harvest")} · {format(colony.harvest)}
        <br />
        {t("metric.ascensions")} · {colony.ascensions}
      </p>
      {colony.at > Date.now() && (
        <p className="clockWarning">{t("backup.future")}</p>
      )}
      {t("backup.warning")}
    </div>
  );
}

function useBackupFile() {
  const [selection, select] = useState<Backup | "reading" | "invalid">();
  async function read(file?: File) {
    if (!file) return;
    select("reading");
    try {
      // A full colony is a few KiB. Bound the read before parsing the file.
      if (file.size > 64 * 1024) throw Error("oversized");
      select(parseBackup(await file.text()));
    } catch {
      select("invalid");
    }
  }
  return { selection, read, cancel: () => select(undefined) };
}

type Props = {
  player: Player | DamagedSave;
  busy: boolean;
  restore: (backup: Backup) => Promise<boolean>;
  onRestored?: () => void;
};

export function SaveTransfer({ player, busy, restore, onRestored }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { selection, read, cancel } = useBackupFile();
  const disabled = busy || selection === "reading";
  return (
    <div className="saveTransfer">
      <h3 className="preferences">{t("backup.title")}</h3>
      <input
        ref={input}
        hidden
        type="file"
        accept=".json,application/json"
        aria-label={t("backup.file")}
        onChange={(event) => {
          void read(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      {typeof selection === "object" ? (
        <>
          <Preview backup={selection} />
          <div className="saveButtons">
            <button disabled={busy} onClick={cancel}>
              {t("backup.cancel")}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                if (await restore(selection)) onRestored?.();
              }}
            >
              {t("backup.replace")}
            </button>
          </div>
        </>
      ) : (
        <div className="saveButtons">
          <button disabled={disabled} onClick={() => download(player)}>
            <Download />
            {t(
              player instanceof DamagedSave
                ? "backup.original"
                : "backup.export",
            )}
          </button>
          <button disabled={disabled} onClick={() => input.current?.click()}>
            <Upload />
            {t("backup.import")}
          </button>
        </div>
      )}
      {selection === "invalid" && <p role="alert">{t("backup.invalid")}</p>}
    </div>
  );
}
