import type { Colony } from "../game/model.ts";
import { t } from "./i18n.ts";

export function worldName(world: Colony["world"]) {
  return world ? t(`world.${world}`) : "Vesper Prime";
}

export function Emblem() {
  return (
    <svg
      className="emblem"
      role="img"
      aria-label={t("reward.orbit")}
      viewBox="0 0 64 64"
      fill="none"
    >
      <path
        d="M32 5 54 18v28L32 59 10 46V18Z"
        fill="#062432"
        stroke="#74ffda"
        strokeWidth="3"
      />
      <path
        d="M32 11 37 26 49 32 37 37 32 53 27 37 15 32 27 26Z"
        fill="#79ffdc"
      />
      <ellipse
        cx="32"
        cy="32"
        rx="33"
        ry="10"
        transform="rotate(-32 32 32)"
        stroke="#ffda91"
        strokeWidth="3"
      />
      <circle cx="53" cy="13" r="4" fill="#ffe2a8" />
    </svg>
  );
}

export function Insignia({ c }: { c: Pick<Colony, "title" | "emblem"> }) {
  if (!c.title && !c.emblem) return null;
  return (
    <small className="insignia">
      {c.emblem && <Emblem />}
      {c.title && <span>{t(`title.${c.title}`)}</span>}
    </small>
  );
}
