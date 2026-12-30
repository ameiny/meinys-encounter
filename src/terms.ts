/** What the terms of a stat block mean. Knows nothing about Obsidian. */
import type { Lang } from "./encounter";

/** German and English term, and their meaning in both languages */
const TERMS: { de: string; en: string; meaning: Record<Lang, string> }[] = [
	{ de: "HG", en: "CR", meaning: { de: "Herausforderungsgrad", en: "Challenge Rating" } },
	{ de: "EP", en: "XP", meaning: { de: "Erfahrungspunkte", en: "Experience Points" } },
	{ de: "ÜB", en: "PB", meaning: { de: "Übungsbonus", en: "Proficiency Bonus" } },
	{ de: "RK", en: "AC", meaning: { de: "Rüstungsklasse", en: "Armor Class" } },
	{ de: "TP", en: "HP", meaning: { de: "Trefferpunkte", en: "Hit Points" } },
	{ de: "Bewegung", en: "Speed", meaning: { de: "Bewegungsrate pro Zug", en: "Movement per turn" } },
	{ de: "Initiative", en: "Initiative", meaning: { de: "Bestimmt die Reihenfolge im Kampf", en: "Determines the order in combat" } },
	{ de: "WERT", en: "SCORE", meaning: { de: "Attributswert", en: "Ability score" } },
	{ de: "MOD", en: "MOD", meaning: { de: "Attributsmodifikator, wird auf Würfe addiert", en: "Ability modifier, added to rolls" } },
	{ de: "RW", en: "SAVE", meaning: { de: "Rettungswurf", en: "Saving throw" } },
	{ de: "PW", en: "Passive Perception", meaning: { de: "Passive Wahrnehmung", en: "How well it notices things without a roll" } },
	{ de: "STÄ", en: "STR", meaning: { de: "Stärke", en: "Strength" } },
	{ de: "GES", en: "DEX", meaning: { de: "Geschicklichkeit", en: "Dexterity" } },
	{ de: "KON", en: "CON", meaning: { de: "Konstitution", en: "Constitution" } },
	{ de: "INT", en: "INT", meaning: { de: "Intelligenz", en: "Intelligence" } },
	{ de: "WEI", en: "WIS", meaning: { de: "Weisheit", en: "Wisdom" } },
	{ de: "CHA", en: "CHA", meaning: { de: "Charisma", en: "Charisma" } },
];

const MEANINGS = new Map(TERMS.flatMap(({ de, en, meaning }) => [de, en].map((term) => [term.toLowerCase(), meaning] as const)));

/** Terms of both languages are understood, the explanation is in the given one */
export const explain = (term: string, lang: Lang) => MEANINGS.get(term.trim().toLowerCase())?.[lang];

/** Terms that stand in the middle of a line, without being set off from it */
export const INLINE = /(^|[^\p{L}\d])(EP|XP|ÜB|PB|PW|Passive Perception)(?![\p{L}\d])/u;
