// Fixed at build time. An unavailable server must never start a local game.
export const solo = import.meta.env.MODE === "solo";
