/** Stat blocks of enemies: reading, writing, calculating and converting. Knows nothing about Obsidian. */
import { CR_XP, firstBlock, Lang, signed, statblockCallout, Stats, toNumber } from "./encounter";

export const ENEMY = "encounter-enemy";

export interface Entry { name: string; text: string }
export interface Section { title: string; intro: string; entries: Entry[] }
export interface Info { label: string; text: string }

/** Proficient: the proficiency bonus is added to the modifier. A number is used as it is. */
export type Save = number | "proficient" | null;
const PROFICIENT = { en: "proficient", de: "geübt" };

/** Everything is stored as it was typed; null means that it is calculated */
export interface Sheet {
	/** Whether only the title is shown at first */
	folded: boolean;
	name: string | null;
	type: string;
	cr: string;
	xp: number | null;
	pb: number | null;
	ac: string;
	hp: string;
	speed: string;
	init: string | null;
	abilities: number[];
	saves: Save[];
	infos: Info[];
	sections: Section[];
	/** Lines we don't understand are kept */
	rest: string[];
}

export const WORDS = {
	en: { name: "Name", type: "Type", cr: "CR", xp: "XP", pb: "PB", ac: "AC", hp: "HP", speed: "Speed", init: "Initiative", abilities: "Abilities", saves: "Saves", folded: "Folded" },
	de: { name: "Name", type: "Art", cr: "HG", xp: "EP", pb: "ÜB", ac: "RK", hp: "TP", speed: "Bewegung", init: "Initiative", abilities: "Attribute", saves: "Rettungswürfe", folded: "Eingeklappt" },
};
type Word = keyof typeof WORDS.en;

export const ABILITIES = { en: ["STR", "DEX", "CON", "INT", "WIS", "CHA"], de: ["STÄ", "GES", "KON", "INT", "WEI", "CHA"] };

/** The first four are always shown, the others on demand */
export const INFOS = {
	en: ["Skills", "Gear", "Senses", "Languages", "Vulnerabilities", "Resistances", "Immunities"],
	de: ["Fertigkeiten", "Ausrüstung", "Sinne", "Sprachen", "Anfälligkeiten", "Resistenzen", "Immunitäten"],
};
export const ALWAYS = 4;
const SKILLS = 0;
export const SENSES = 2;

export const SECTIONS = {
	en: ["Traits", "Actions", "Bonus Actions", "Reactions", "Legendary Actions"],
	de: ["Merkmale", "Aktionen", "Bonusaktionen", "Reaktionen", "Legendäre Aktionen"],
};
const SINGULAR = {
	en: ["Trait", "Action", "Bonus Action", "Reaction", "Legendary Action"],
	de: ["Merkmal", "Aktion", "Bonusaktion", "Reaktion", "Legendäre Aktion"],
};

const KNOWN = new Map<string, Word>();
for (const words of [WORDS.en, WORDS.de]) for (const [key, word] of Object.entries(words)) KNOWN.set(word.toLowerCase(), key as Word);

const indexIn = (lists: string[][], word: string) => {
	for (const list of lists) {
		const i = list.findIndex((w) => w.toLowerCase() === word.toLowerCase());
		if (i >= 0) return i;
	}
	return -1;
};
export const infoIndex = (label: string) => indexIn([INFOS.en, INFOS.de], label);
export const sectionIndex = (title: string) => indexIn([SECTIONS.en, SECTIONS.de, SINGULAR.en, SINGULAR.de], title);
const abilityIndex = (word: string) => indexIn([ABILITIES.en, ABILITIES.de], word);
/** Written out as well: every name starts with its abbreviation */
const namedAbility = (word = "") => abilityIndex(word.slice(0, 3));

/** Known names appear in the language of the interface */
export const infoLabel = (label: string, lang: Lang) => INFOS[lang][infoIndex(label)] ?? label;
export const sectionTitle = (title: string, lang: Lang) => SECTIONS[lang][sectionIndex(title)] ?? title;

export const newSheet = (): Sheet => ({
	folded: false, name: null, type: "", cr: "", xp: null, pb: null, ac: "", hp: "", speed: "", init: null,
	abilities: [10, 10, 10, 10, 10, 10], saves: [null, null, null, null, null, null], infos: [], sections: [], rest: [],
});

// ---------- Calculating ----------

export const modifier = (score: number) => Math.floor((score - 10) / 2);

/** "6W6+3" → 24 */
export function average(text: string): number | null {
	const m = /(\d+)\s*[wd]\s*(\d+)\s*(?:([+\-−–])\s*(\d+))?/i.exec(text);
	if (!m) return null;
	const extra = m[4] ? Number(m[4]) * (m[3] === "+" ? 1 : -1) : 0;
	return Math.max(1, Math.floor((Number(m[1]) * (Number(m[2]) + 1)) / 2) + extra);
}

/** The number somebody typed always wins; only dice alone are turned into their average */
export function hitPoints(text: string): number | null {
	const m = /^\s*(\d[\d.,]*)(?!\s*[wd\d])/i.exec(text);
	return m ? toNumber(m[1].replace(/[.,]$/, "")) : average(text);
}

/** "6W6" → "21 (6W6)", everything else stays as it is */
export const completeHp = (text: string) => (/^\d+\s*[wd]\s*\d+/i.test(text.trim()) ? `${average(text)} (${text.trim()})` : text);

const firstNumber = (text: string) => {
	const m = /[+\-−–]?\d+/.exec(text);
	return m && toNumber(m[0]);
};

export const isCr = (text: string) => /^(\d+|\d+\/\d+|\d+ \d+\/\d+)?$/.test(text);

export interface Values { hp: number | null; ac: number | null; xp: number | null; pb: number; init: number; mods: number[]; saves: number[]; perception: number }

export function calculate(s: Sheet): Values {
	const mods = s.abilities.map(modifier);
	const cr = s.cr.includes("/") && !s.cr.includes(" ") ? 0 : parseInt(s.cr) || 0;
	const pb = s.pb ?? Math.max(2, 2 + Math.floor((cr - 1) / 4));
	const skills = s.infos.find((i) => infoIndex(i.label) === SKILLS)?.text ?? "";
	const perception = /(?:Wahrnehmung|Perception)\S*\s*([+\-−–]\d+)/i.exec(skills);
	return {
		hp: hitPoints(s.hp),
		ac: firstNumber(s.ac),
		xp: s.xp ?? CR_XP[s.cr] ?? null,
		pb,
		init: (s.init === null ? null : firstNumber(s.init)) ?? mods[1],
		mods,
		saves: s.saves.map((v, i) => (v === "proficient" ? mods[i] + pb : v ?? mods[i])),
		perception: 10 + (perception ? toNumber(perception[1]) ?? mods[4] : mods[4]),
	};
}

/** Recognizes how a saving throw comes about, so that it follows later changes */
export function toSave(s: Sheet, i: number, value: number | null): Save {
	const { mods, pb } = calculate(s);
	if (value === null || value === mods[i]) return null;
	return value === mods[i] + pb ? "proficient" : value;
}

export const initText = (s: Sheet) => {
	const { init } = calculate(s);
	return s.init?.includes("(") ? s.init : `${signed(init)} (${10 + init})`;
};

/** Whether the senses already mention the passive perception */
export const hasPassive = (text: string) => /\bPW\b|passive/i.test(text);

export function sheetStats(s: Sheet): Stats {
	const { hp, ac, xp, init } = calculate(s);
	return { hp, ac, xp, mod: init, cr: s.cr || null };
}

// ---------- File format ----------

/** Text of an entry must not look like the start of the next one, or end the block */
export const cleanText = (text: string) => text.replace(/\r/g, "").replace(/^#{1,2}(?=\s)/gm, "###").replace(/`{3,}|~{3,}/g, "''").trim();
export const cleanLine = (text: string) => text.replace(/\s+/g, " ").replace(/^#+\s*/, "").replace(/`{3,}|~{3,}/g, "''").trim();

export function parseSheet(source: string): Sheet {
	const s = newSheet();
	let section: Section | null = null;
	let entry: Entry | null = null;
	for (const raw of source.split(/\r?\n/)) {
		const line = raw.trimEnd();
		const heading = /^(#{1,2})\s+(.*)$/.exec(line);
		if (heading?.[1] === "#") {
			s.sections.push(section = { title: heading[2], intro: "", entries: [] });
			entry = null;
		} else if (heading && section) {
			section.entries.push(entry = { name: heading[2], text: "" });
		} else if (entry) {
			entry.text += `${line}\n`;
		} else if (section) {
			section.intro += `${line}\n`;
		} else if (line.trim()) {
			parseField(s, line.trim());
		}
	}
	for (const part of s.sections) {
		part.intro = part.intro.trim();
		for (const e of part.entries) e.text = e.text.trim();
	}
	return s;
}

function parseField(s: Sheet, line: string) {
	const m = /^([^:]+):\s*(.*)$/.exec(line);
	if (!m) {
		s.rest.push(line);
		return;
	}
	const [, label, value] = m;
	const key = KNOWN.get(label.trim().toLowerCase());
	if (key === "folded") s.folded = /^(ja|yes)$/i.test(value.trim());
	else if (key === "xp" || key === "pb") {
		const n = toNumber(value);
		if (n !== null) s[key] = n;
		else if (value) s.rest.push(line);
	} else if (key === "abilities") {
		// Numbers that were left over from a longer list must not replace the real ones
		const first = s.abilities.every((n) => n === 10);
		const lost = value.split(/[,;]/).filter((part, i) => {
			const [, word, number] = /^\s*(?:(\p{L}{3,}):?\s+)?(\d+)\s*(?:\([+\-−–]?\d+\))?\s*$/u.exec(part) ?? [];
			const at = word ? namedAbility(word) : first ? i : -1;
			if (number && at >= 0 && at < 6) s.abilities[at] = Number(number);
			return part.trim() && !(number && at >= 0 && at < 6);
		});
		keepLost(s, label, lost);
	} else if (key === "saves") {
		const lost = value.split(/[,;]/).filter((part) => {
			// Without anything else the name means that they are proficient
			const save = /^\s*(\p{L}{3,}):?(?:\s+([+\-−–]?\d+|geübt|proficient))?\s*$/iu.exec(part);
			const at = namedAbility(save?.[1]);
			if (save && at >= 0) s.saves[at] = toNumber(save[2] ?? "") ?? "proficient";
			return part.trim() && at < 0;
		});
		keepLost(s, label, lost);
	} else if (key === "name" || key === "init") s[key] = value || null;
	else if (key) s[key] = value;
	else s.infos.push({ label: label.trim(), text: value });
}

/** What we don't understand stays in the note */
function keepLost(s: Sheet, label: string, parts: string[]) {
	if (parts.length) s.rest.push(`${label.trim()}: ${parts.map((p) => p.trim()).join(", ")}`);
}

export function serializeSheet(s: Sheet, lang: Lang): string {
	const w = WORDS[lang];
	const lines: string[] = [];
	const add = (key: Word, value: string | number | null) => {
		if (value !== null && value !== "") lines.push(`${w[key]}: ${value}`);
	};
	add("folded", s.folded ? { en: "yes", de: "ja" }[lang] : null);
	add("name", s.name);
	add("type", s.type);
	add("cr", s.cr);
	add("xp", s.xp);
	add("pb", s.pb);
	add("ac", s.ac);
	add("hp", s.hp);
	add("speed", s.speed);
	add("init", s.init);
	add("abilities", s.abilities.join(", "));
	add("saves", s.saves.map((v, i) => (v === null ? "" : `${ABILITIES[lang][i]} ${v === "proficient" ? PROFICIENT[lang] : signed(v)}`)).filter(Boolean).join(", "));
	for (const { label, text } of s.infos) lines.push(`${infoLabel(label, lang)}: ${text}`.trimEnd());
	lines.push(...s.rest);
	for (const { title, intro, entries } of s.sections) {
		lines.push("", `# ${sectionTitle(title, lang)}`);
		if (intro) lines.push(...intro.split("\n"));
		for (const { name, text } of entries) {
			lines.push(`## ${name}`);
			if (text) lines.push(...text.split("\n"));
		}
	}
	return lines.join("\n");
}

// ---------- Callouts ----------

/** As a callout. `term` can turn the names of values into links. */
export function toCallout(s: Sheet, name: string, lang: Lang, term: (word: string) => string = (w) => w, fold = ""): string {
	const w = WORDS[lang];
	const de = lang === "de";
	const v = calculate(s);
	const field = (word: string, text: string) => `**${term(word)}:** ${text || "–"}`;
	const row = (first: string, cells: (string | number)[]) => `| ${first} | ${cells.join(" | ")} |`;
	const xp = v.xp === null ? "–" : v.xp.toLocaleString(lang);
	const out = [
		`[!statblock]${fold} ${s.name ?? name}`,
		...(s.type ? [`*${s.type}*`] : []),
		"",
		field(w.cr, `${s.cr || "–"} (${de ? `${xp} ${term("EP")}; ${signed(v.pb)} ${term("ÜB")}` : `XP ${xp}; PB ${signed(v.pb)}`})`),
		field(w.ac, s.ac),
		field(w.hp, completeHp(s.hp)),
		field(w.speed, s.speed),
		field(w.init, initText(s)),
		"",
		row(" ", ABILITIES[lang]),
		"|---|---|---|---|---|---|---|",
		row(term(de ? "WERT" : "SCORE"), s.abilities),
		row(term("MOD"), v.mods.map(signed)),
		row(term(de ? "RW" : "SAVE"), v.saves.map(signed)),
		"",
	];
	const passive = `${de ? term("PW") : "Passive Perception"} ${v.perception}`;
	const infos = s.infos.filter((i) => i.text);
	if (!infos.some((i) => infoIndex(i.label) === SENSES)) infos.push({ label: INFOS[lang][SENSES], text: passive });
	for (const { label, text } of infos) {
		const senses = infoIndex(label) === SENSES && text !== passive && !hasPassive(text);
		out.push(`**${infoLabel(label, lang)}:** ${text}${senses ? `, ${passive}` : ""}`);
	}
	out.push(...s.rest);
	for (const { title, intro, entries } of s.sections) {
		out.push("", "---", `#### ${sectionTitle(title, lang).toUpperCase()}`);
		if (intro) out.push(...intro.split("\n"), "");
		for (const e of entries) {
			out.push(`**${e.name}:**`);
			if (e.text) out.push(...e.text.split("\n").map((l) => (l ? `> ${l}` : ">")));
			out.push("");
		}
	}
	while (out[out.length - 1] === "") out.pop();
	return out.map((l) => (l ? `> ${l}` : ">")).join("\n");
}

const unlink = (text: string) => text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");

/** Reads a callout. What has no place of its own is kept as text. */
export function fromCallout(callout: string, noteName: string): Sheet {
	const s = newSheet();
	const lines = callout.split(/\r?\n/).map((l) => l.replace(/^>[ \t]?/, "").trimEnd());
	const first = lines.shift() ?? "";
	s.folded = /^\s*\[![^\]]*\]-/.test(first);
	const title = first.replace(/^\s*\[![^\]]*\][-+]?\s*/, "").trim();
	if (title && title !== noteName) s.name = title;

	let section: Section | null = null;
	let entry: Entry | null = null;
	/** The original lines of the text we are in */
	let text: string[] = [];
	const finish = () => {
		const body = text.join("\n").trim().split("\n");
		// The quote is how text is set off from its title, which the sheet does by itself
		const quoted = body.every((l) => !l.trim() || /^\s*>/.test(l));
		const plain = cleanText((quoted ? body.map((l) => l.replace(/^\s*>[ \t]?/, "")) : body).join("\n"));
		if (entry) entry.text = [entry.text, plain].filter(Boolean).join("\n");
		else if (section) section.intro = plain;
		text = [];
	};
	const scores: number[] = [];
	const saves: (number | null)[] = [];
	for (const line of lines) {
		if (/^\s*\^[\w-]+\s*$/.test(line)) continue;
		if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
		const heading = /^#{1,6}\s+(.*)$/.exec(line);
		if (heading) {
			finish();
			const name = unlink(heading[1]).trim();
			s.sections.push(section = { title: SECTIONS.de[SECTIONS.de.indexOf(name)] ?? name, intro: "", entries: [] });
			entry = null;
			continue;
		}
		const bold = /^\*\*(.+?)\*\*(:?)\s*(.*)$/.exec(line);
		if (section) {
			if (bold && (bold[2] || /[:.]$/.test(bold[1]) || !bold[3])) {
				finish();
				section.entries.push(entry = { name: bold[1].replace(/[:.]$/, "").trim(), text: bold[3] });
			} else {
				text.push(line);
			}
			continue;
		}
		if (!line.trim()) continue;
		if (/^\s*\|/.test(line)) {
			const cells = unlink(line).replace(/[*_]/g, "").split("|").slice(1, -1).map((c) => c.trim());
			const values = cells.slice(-6).map((c) => toNumber(c.replace(/^\+/, "")));
			if (cells.length < 6 || values.some((n) => n === null)) continue; // header, or nothing filled in
			if (!scores.length) scores.push(...(values as number[]));
			else saves.splice(0, saves.length, ...values); // scores, modifiers, saves
			continue;
		}
		if (bold) {
			const label = unlink(bold[1]).replace(/:$/, "").trim();
			const key = KNOWN.get(label.toLowerCase());
			if (key === "cr") readCr(s, unlink(bold[3]));
			else if (key === "ac" || key === "hp" || key === "speed" || key === "init") s[key] = empty(bold[3]) ? "" : unlink(bold[3]);
			else if (!key) s.infos.push({ label, text: bold[3] === "–" ? "" : bold[3] });
			else s.rest.push(line);
			continue;
		}
		const type = /^\*([^*].*)\*$/.exec(line.trim());
		if (type && !s.type) s.type = type[1];
		else s.rest.push(line.trim());
	}
	finish();
	if (scores.length) s.abilities = scores;
	const v = calculate(s);
	if (!s.init || s.init.replace(/−/g, "-") === `${signed(v.mods[1])} (${10 + v.mods[1]})`) s.init = null;
	if (s.xp === CR_XP[s.cr]) s.xp = null;
	const { pb } = s;
	s.pb = null;
	if (pb !== calculate(s).pb) s.pb = pb;
	s.saves = s.abilities.map((_, i) => toSave(s, i, saves[i] ?? null));
	return s;
}

const empty = (text: string) => /^[–\s()+;]*$/.test(text);

function readCr(s: Sheet, text: string) {
	const m = /^(\d+ \d+\/\d+|\d+\/\d+|\d+)?\s*(.*)$/.exec(text.trim());
	s.cr = m?.[1] ?? "";
	const inside = m?.[2] ?? "";
	const xp = /([\d.,]*\d)\s*(?:EP|XP)\b/i.exec(inside) ?? /\b(?:EP|XP)\s*([\d.,]*\d)/i.exec(inside);
	const pb = /([+]?\d+)\s*(?:ÜB|PB)(?![\p{L}])/iu.exec(inside) ?? /(?:ÜB|PB)\s*([+]?\d+)/i.exec(inside);
	s.xp = xp && toNumber(xp[1]);
	s.pb = pb && toNumber(pb[1]);
	const left = inside.replace(xp?.[0] ?? "", "").replace(pb?.[0] ?? "", "");
	if (/[\p{L}\d]/u.test(left.replace(/EP|XP|ÜB|PB/g, ""))) s.rest.push(`(${left.replace(/^[\s(;,]+|[\s);,]+$/g, "")})`);
}

/** Words of the original that are missing in the result, to show before converting */
export function lost(before: string, after: string): string[] {
	const words = (text: string) => unlink(text).replace(/^([> \t]*#{1,6}\s+)(.*)$/gm, (_, mark: string, title: string) => mark + sectionTitle(title.trim(), "de")).replace(/(\d)[.,](?=\d{3}(?!\d))/g, "$1").replace(/−/g, "-").replace(/\^[\w-]+/g, "").match(/[\p{L}\d]+/gu) ?? [];
	const rest = new Map<string, number>();
	for (const word of words(after)) rest.set(word.toLowerCase(), (rest.get(word.toLowerCase()) ?? 0) + 1);
	return words(before).filter((word) => {
		const n = rest.get(word.toLowerCase()) ?? 0;
		rest.set(word.toLowerCase(), n - 1);
		return n <= 0;
	});
}

/** The id by which stat blocks are embedded: ![[Goblin#^statblock]]. Our own blocks have it without it being written down. */
export const BLOCK_ID = "statblock";

/** Replaces the callout in a note by the new block. Another block id moves behind it, so that embeds keep working. */
export function convertNote(note: string, noteName: string, lang: Lang): { sheet: Sheet; before: string; after: string } | null {
	const before = statblockCallout(note);
	if (!before) return null;
	const sheet = fromCallout(before, noteName);
	// Somebody who converts a stat block wants to work with it
	sheet.folded = false;
	const id = /^>\s*(\^[\w-]+)\s*$/m.exec(before)?.[1];
	return { sheet, before, after: sheetBlock(serializeSheet(sheet, lang), id === `^${BLOCK_ID}` ? undefined : id) };
}

export const sheetBlock = (content: string, id?: string) => `\`\`\`${ENEMY}\n${content ? `${content}\n` : ""}\`\`\`${id ? `\n\n${id}` : ""}`;

export const noteSheet = (note: string): Sheet | null => {
	const source = firstBlock(note, ENEMY);
	return source === null ? null : parseSheet(source);
};
