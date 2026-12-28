import { useEffect, useRef, useState } from "react";
import {
  Check,
  CircleAlert,
  KeyRound,
  LogIn,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { deviceCodeLifetimeMs } from "../game/protocol.ts";
import { request, RequestError, signInQuery } from "./session.ts";
import { rich, t } from "./i18n.ts";
import { Modal } from "./common.tsx";
import type { Key } from "./locales/en.ts";

type Operation = "code" | "signin" | "signout" | "revoke";
type Panel = "create" | "enter" | "confirm" | "revoked";

type IssuedCode = { code: string; id: number };

function useCode() {
  const [issued, setIssued] = useState<IssuedCode>();
  const [inactive, setInactive] = useState(false);
  useEffect(() => {
    if (!issued) return;
    const { id } = issued;
    let live = true;
    async function check() {
      if (document.hidden) return;
      try {
        const current = await request("devices/status");
        if (live && current.id !== id) {
          setInactive(true);
          setIssued(undefined);
        }
      } catch {
        // A dropped request says nothing about validity. Retry on the next poll.
      }
    }
    const timer = setTimeout(() => setIssued(undefined), deviceCodeLifetimeMs);
    const poll = setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", check);
    };
  }, [issued]);
  function setCode(value?: IssuedCode) {
    setInactive(false);
    setIssued(value);
  }
  return { code: issued?.code, inactive, setCode };
}

function useDevices(playerId: string | null) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Key>();
  const [panel, setPanel] = useState<Panel>();
  const { code, inactive, setCode } = useCode();
  function show(next?: Panel) {
    setError(undefined);
    setCode();
    setPanel(next);
  }
  async function run(operation: Operation, input?: string) {
    if (operation === "code") show("create");
    setPending(true);
    setError(undefined);
    try {
      const result = await request("devices/" + operation, {
        playerId,
        code: input,
      });
      if (operation === "code") {
        setCode(result);
      } else if (operation === "revoke") {
        show("revoked");
      } else {
        // A new identity needs a fresh snapshot, rank and polling cycle.
        location.reload();
      }
    } catch (e) {
      setError(e instanceof RequestError ? e.key : "error.connection");
    } finally {
      setPending(false);
    }
  }
  return {
    pending,
    error,
    panel,
    show,
    code,
    inactive,
    fresh: playerId === null,
    run,
  };
}

type Props = { playerId: string; linked: boolean; busy: boolean };

type DeviceState = ReturnType<typeof useDevices>;

function CodeField({ devices }: { devices: DeviceState }) {
  const { code, pending, error, panel, show } = devices;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  if (panel === "create") {
    const status = pending
      ? "device.creating"
      : error
        ? "device.unavailable"
        : devices.inactive
          ? "device.inactive"
          : "device.expired";
    return (
      <output id="device-code" aria-describedby="device-hint">
        {code ? <code>{code}</code> : t(status)}
      </output>
    );
  }
  return (
    <input
      ref={input}
      id="device-code"
      name="code"
      aria-invalid={error === "device.invalid"}
      aria-describedby={error ? "device-hint device-error" : "device-hint"}
      onChange={() => show("enter")}
      readOnly={pending}
      autoComplete="one-time-code"
      spellCheck={false}
      autoCapitalize="characters"
      required
      maxLength={32}
      placeholder="XXXX-XXXX-XXXX"
    />
  );
}

function CodeDialog({
  devices,
  disabled,
}: {
  devices: DeviceState;
  disabled: boolean;
}) {
  const { show, run, error, pending, panel } = devices;
  const creating = panel === "create";
  const close = () => {
    if (!pending) show();
  };
  return (
    <Modal title={t("device.title")} close={close}>
      <form
        className="deviceSignIn"
        onSubmit={(event) => {
          event.preventDefault();
          if (creating) return close();
          void run(
            "signin",
            String(new FormData(event.currentTarget).get("code")),
          );
        }}
      >
        <p id="device-hint">
          {rich("device.enterHint", {
            path: (
              <b>
                {t("header.settings")} →{" "}
                {t(creating ? "device.enter" : "device.create")}
              </b>
            ),
          })}
          {creating && (
            <>
              {" "}
              <a
                href={"/" + signInQuery}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("device.direct")}
              </a>
            </>
          )}
        </p>
        <label htmlFor="device-code">{t("device.label")}</label>
        <CodeField devices={devices} />
        {error && (
          <p id="device-error" role="alert">
            <CircleAlert aria-hidden="true" />
            {t(error)}
          </p>
        )}
        <p className="deviceNote">
          <ShieldCheck aria-hidden="true" />
          {t(
            creating
              ? "device.secret"
              : devices.fresh
                ? "device.fresh"
                : "device.keep",
          )}
        </p>
        <div className="deviceButtons">
          {creating ? (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => run("code")}
              >
                {t("device.replace")}
              </button>
              <button type="submit" className="primary" disabled={pending}>
                <Check aria-hidden="true" />
                {t("device.done")}
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={pending} onClick={close}>
                {t("backup.cancel")}
              </button>
              <button type="submit" className="primary" disabled={disabled}>
                <LogIn aria-hidden="true" />
                {t("device.signin")}
              </button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

function DeviceActions({
  linked,
  disabled,
  devices,
}: {
  linked: boolean;
  disabled: boolean;
  devices: DeviceState;
}) {
  const { run, show, panel } = devices;
  return (
    <>
      <p>{t(linked ? "device.linked" : "device.hint")}</p>
      <div className="saveButtons">
        <button disabled={disabled} onClick={() => run("code")}>
          <KeyRound />
          {t("device.create")}
        </button>
        {linked ? (
          <button disabled={disabled} onClick={() => show("confirm")}>
            <LogOut />
            {t("device.signout")}
          </button>
        ) : (
          <button disabled={disabled} onClick={() => show("enter")}>
            <LogIn />
            {t("device.enter")}
          </button>
        )}
      </div>
      {!linked && (
        <button
          className="revoke"
          disabled={disabled}
          onClick={() => show("confirm")}
        >
          {t("device.revoke")}
        </button>
      )}
      {panel === "revoked" && <p role="status">{t("device.revoked")}</p>}
    </>
  );
}

export function DeviceAccess({ playerId, linked, busy }: Props) {
  const devices = useDevices(playerId);
  const { pending, error, panel, show, run } = devices;
  const disabled = busy || pending;
  const cancel = () => show();
  return (
    <div className="saveTransfer devices">
      <h3 className="preferences">{t("device.title")}</h3>
      {panel === "confirm" ? (
        <>
          <p>{t(linked ? "device.leave" : "device.revokeHint")}</p>
          <div className="deviceButtons">
            <button autoFocus disabled={disabled} onClick={cancel}>
              {t("backup.cancel")}
            </button>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => run(linked ? "signout" : "revoke")}
            >
              {t("device.confirm")}
            </button>
          </div>
        </>
      ) : (
        <DeviceActions linked={linked} disabled={disabled} devices={devices} />
      )}
      {panel === "enter" || panel === "create" ? (
        <CodeDialog devices={devices} disabled={disabled} />
      ) : (
        error && <p role="alert">{t(error)}</p>
      )}
    </div>
  );
}

export function StartupSignIn() {
  const devices = useDevices(null);
  return (
    <>
      <button className="primary" onClick={() => devices.show("enter")}>
        <LogIn />
        {t("device.enter")}
      </button>
      {devices.panel === "enter" && (
        <CodeDialog devices={devices} disabled={devices.pending} />
      )}
    </>
  );
}
