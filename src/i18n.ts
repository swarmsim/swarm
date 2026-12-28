import { readPreference, savePreference } from "./preferences.ts";
import { createElement, Fragment, type ReactNode } from "react";
import { en, enNames, enDescriptions, type Key } from "./locales/en.ts";
import { de, deNames, deDescriptions } from "./locales/de.ts";
import { setNumberLocale } from "../game/rank.ts";

// Languages show their own names so players can find theirs in any UI.
export const languages = { en: "English", de: "Deutsch" } as const;
export type Lang = keyof typeof languages;
const packs = {
  en: { text: en, names: enNames, descriptions: enDescriptions },
  de: { text: de, names: deNames, descriptions: deDescriptions },
};
const storageKey = "language";
const supported = (value: unknown): value is Lang =>
  typeof value === "string" && Object.hasOwn(languages, value);

// A saved choice wins; otherwise follow the browser's preferred languages.
export function detectLanguage(): Lang {
  const saved = readPreference(storageKey);
  if (supported(saved)) return saved;
  const preferred = navigator.languages?.length
    ? navigator.languages
    : [navigator.language];
  for (const tag of preferred) {
    const base = tag?.toLowerCase().split("-")[0];
    if (supported(base)) return base;
  }
  return "en";
}
let current: Lang = "en";
let plurals = new Intl.PluralRules("en");
export function setLanguage(lang: Lang, remember = false) {
  current = lang;
  plurals = new Intl.PluralRules(lang);
  setNumberLocale(lang);
  document.documentElement.lang = lang;
  if (remember) savePreference(storageKey, lang);
}
export const language = () => current;

export function t(key: Key, vars: Record<string, string | number> = {}) {
  return packs[current].text[key].replace(/\{(\w+)\}/g, (match, name) =>
    name in vars ? String(vars[name]) : match,
  );
}
// Display name of a unit or resource, singular or plural for n.
export function name(id: string, n = 1) {
  const forms = packs[current].names[id];
  if (!forms) return id;
  return forms[plurals.select(n) === "one" ? 0 : 1];
}
// English writes nouns in lower case inside sentences; German does not.
export function inSentence(text: string) {
  return current === "en" ? text[0].toLowerCase() + text.slice(1) : text;
}
export const noun = (id: string, n: number) => inSentence(name(id, n));
export const description = (id: string) =>
  packs[current].descriptions[id] as string | undefined;

// The server and game model report errors in English; show them translated.
const errors: Record<string, Key> = {
  [en["error.name"]]: "error.name",
  [en["error.nameTaken"]]: "error.nameTaken",
  [en["error.afford"]]: "error.afford",
  [en["error.ascend"]]: "error.ascend",
  "Invalid quantity": "error.invalid",
  "Invalid order": "error.invalid",
  "Unknown item": "error.invalid",
  "Invalid sign-in code": "device.invalid",
  "Project unavailable": "error.project",
  "Reward unavailable": "error.reward",
  "Ability unavailable": "error.ability",
  "Skill unavailable": "error.skill",
  "Unknown action": "error.invalid",
};
export function errorKey(message: string): Key {
  return Object.hasOwn(errors, message) ? errors[message] : "error.invalid";
}

// Like t, but values may be elements, e.g. a bold number inside a sentence.
export function rich(key: Key, vars: Record<string, ReactNode>) {
  return packs[current].text[key]
    .split(/\{(\w+)\}/)
    .map((part, i) =>
      createElement(Fragment, { key: i }, i % 2 ? (vars[part] ?? part) : part),
    );
}
