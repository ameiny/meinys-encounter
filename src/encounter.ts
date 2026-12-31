/** Reading, writing and changing encounters. Knows nothing about Obsidian. */

export type Kind = "player" | "ally" | "enemy";
export type Lang = "en" | "de";

export interface Fighter {
	/** Unique within its block */
	name: string;
	kind: Kind;
	/** Companions: name of the player they belong to and share the initiative with */
	owner: string | null;
	/** Note with the stat block. All enemies with the same link are of the same type. */
	link: string | null;
	level: number | null;
	init: number | null;
	hp: number | null;
	maxHp: number | null;
	tempHp: number;
	ac: number | null;
	/** Enemies: what they are worth. Players: what they have. */
	xp: number | null;
	/** Initiative modifier */
	mod: number | null;
	status: string[];
	/** One of the places of the encounter */
	place: string | null;
	/** Values of the user's own columns */
	extra: Record<string, string>;
}

/** `color`: a name from PLACE_COLORS or "#rrggbb"; null if the note doesn't say */
export interface Place { name: string; color: string | null }

export interface Encounter {
	party: string | null;
	columns: string[];
	/** Where the fight happens, such as "On deck" and "Below deck" */
	places: Place[];
	/** 0: still being planned */
	round: number;
	/** Name of the fighter whose turn it is */
	active: string | null;
	/** Set once the fight is over */
	result: string | null;
	/** In turn order */
	fighters: Fighter[];
	/** Lines we don't understand are kept */
	rest: string[];
}

export interface Stats { hp: number | null; ac: number | null; xp: number | null; mod: number | null; cr: string | null }

// ---------- File format ----------

const WORDS = {
	en: { init: "Init", hp: "HP", ac: "AC", xp: "XP", mod: "Mod", status: "Status", level: "Level", party: "Party", round: "Round", columns: "Columns", result: "Result", place: "Place", places: "Places", player: "Player", ally: "Companion", of: "of" },
	de: { init: "Init", hp: "TP", ac: "RK", xp: "EP", mod: "Mod", status: "Status", level: "Stufe", party: "Gruppe", round: "Runde", columns: "Spalten", result: "Ergebnis", place: "Ort", places: "Orte", player: "Spieler", ally: "Begleiter", of: "von" },
};
type Word = keyof typeof WORDS.en;

/** Both languages can always be read, whatever language Obsidian is set to */
const KNOWN = new Map<string, Word>();
for (const words of [WORDS.en, WORDS.de]) {
	for (const [key, word] of Object.entries(words)) if (key !== "of") KNOWN.set(word.toLowerCase(), key as Word);
}

const TURN = "⭐";

export const newFighter = (name: string, kind: Kind, values: Partial<Fighter> = {}): Fighter => ({
	name, kind, owner: null, link: null, level: null, init: null, hp: null, maxHp: null, tempHp: 0, ac: null, xp: null, mod: null, status: [], place: null, extra: {}, ...values,
});

export const newEncounter = (party: string | null = null): Encounter => ({
	party, columns: [], places: [], round: 0, active: null, result: null, fighters: [], rest: [],
});

KNOWN.set("ally", "ally"); // understood as well

/** "(Spieler)", "(Begleiter)" or "(Begleiter von Varis)" after a name */
const REMARK = /\s*\((Spieler|Begleiter|Player|Companion|Ally)(?:\s+(?:von|of)\s+(\S.*))?\)$/i;

/** Text that can stand in a block without being mistaken for its syntax */
export const clean = (text: string) => text.replace(/[|[\]`\r\n]+/g, " ").replace(/\s+/g, " ").trim();
export const cleanName = (text: string) => clean(text.replace(TURN, "")).replace(/^[-*+\s]+/, "").replace(REMARK, "");

export function isColumnName(name: string) { return name !== "" && !/[,:]/.test(name) && !KNOWN.has(name.toLowerCase()); }

/** In the order they are offered */
export const PLACE_COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "brown", "gray", "white"];
const COLOR_WORDS = { en: PLACE_COLORS, de: ["rot", "orange", "gelb", "grün", "türkis", "blau", "lila", "rosa", "braun", "grau", "weiß"] };
/** Suggested one after the other: easy to tell apart, and those of the kinds of fighters come last */
const SUGGESTED = ["orange", "green", "pink", "yellow", "purple", "brown", "gray", "white", "cyan", "blue", "red"];

/** "An Deck (orange)", "Below deck (#a0522d)" */
function parsePlace(text: string): Place {
	const m = /^(.*\S)\s*\((\p{L}+|#[\da-f]{6})\)$/iu.exec(text.trim());
	const word = m?.[2].toLowerCase() ?? "";
	const color = word.startsWith("#") ? word : PLACE_COLORS.find((_, i) => COLOR_WORDS.en[i] === word || COLOR_WORDS.de[i] === word);
	return m && color ? { name: m[1], color } : { name: text, color: null };
}

/** A comma separates places from each other */
const isPlaceName = (name: string) => name !== "" && !name.includes(",");
const samePlace = (e: Encounter, name: string) => e.places.find((p) => p.name.toLowerCase() === name.toLowerCase())?.name;

/** "1.100" and "1,100" are both 1100 */
export function toNumber(text: string): number | null {
	const plain = text.trim().replace(/[−–]/g, "-").replace(/(\d)[.,\s](?=\d{3}(?!\d))/g, "$1");
	return /^[+-]?\d+$/.test(plain) ? Number(plain) : null;
}

export const signed = (n: number) => (n < 0 ? `-${-n}` : `+${n}`);
export const linkName = (link: string) => (link.split("|")[1] ?? link.split("#")[0].split("/").pop() ?? link).trim();
const linkPath = (link: string) => link.split("|")[0].trim();
/** Enemies of the same type roll for initiative together */
export const typeOf = (f: Fighter) => (f.link ? linkName(linkPath(f.link)) : f.name);

function parseValue(f: Fighter, part: string) {
	const colon = /^([^:]+):\s*(.*)$/.exec(part);
	const [, label, value] = colon ?? /^(\S+)\s*(.*)$/.exec(part) ?? ["", part, ""];
	const key = KNOWN.get(label.trim().toLowerCase());
	if (key === "hp") {
		const m = /^(?:(-?\d+)\s*\/\s*)?(\d+)\s*(?:\+\s*(\d+))?$/.exec(value.trim());
		if (m) {
			f.maxHp = Number(m[2]);
			f.hp = m[1] === undefined ? f.maxHp : Math.max(0, Number(m[1]));
			f.tempHp = Number(m[3] ?? 0);
			return;
		}
	} else if (key === "status") {
		f.status = value.split(",").map((s) => s.trim()).filter(Boolean);
		return;
	} else if (key === "place" && isPlaceName(clean(value))) {
		f.place = clean(value);
		return;
	} else if (key === "init" || key === "ac" || key === "xp" || key === "mod" || key === "level") {
		const n = toNumber(value);
		if (n !== null || !value.trim()) {
			f[key] = n;
			return;
		}
	}
	f.extra[(colon ? label : part).trim()] = colon ? value.trim() : "";
}

function parseFighter(text: string, kind: Kind): { fighter: Fighter; count: number; active: boolean } | null {
	let link: string | null = null;
	// The link first, because it may contain a "|" itself
	const plain = text.replace(/!?\[\[([^\]]+)\]\]/, (_, l: string) => {
		link = l.trim();
		return "";
	});
	const [head, ...parts] = plain.split("|").map((s) => s.trim());
	const active = head.includes(TURN);
	let name = head.replace(TURN, "").trim();
	const times = /^(\d+)\s*x(?:\s+|$)/i.exec(name);
	if (times) name = name.slice(times[0].length).trim();
	const who = REMARK.exec(name);
	if (who) {
		kind = KNOWN.get(who[1].toLowerCase()) as Kind;
		name = name.slice(0, who.index).trim();
	}
	if (!name && !link) return null;
	const fighter = newFighter(name, kind, { link, owner: (kind === "ally" && who?.[2]?.trim()) || null });
	for (const part of parts) if (part) parseValue(fighter, part);
	return { fighter, count: Math.min(50, Math.max(1, Number(times?.[1] ?? 1))), active };
}

export function parse(source: string, kind: Kind = "enemy"): Encounter {
	const e = newEncounter();
	const pending: { fighter: Fighter; count: number; active: boolean }[] = [];
	for (const line of source.split(/\r?\n/)) {
		if (!line.trim()) continue;
		const item = /^\s*[-*+]\s+(.*)$/.exec(line);
		const row = item && parseFighter(item[1], kind);
		if (row) {
			pending.push(row);
			continue;
		}
		const m = item ? null : /^\s*([^:]+):\s*(.*)$/.exec(line);
		const key = m && KNOWN.get(m[1].trim().toLowerCase());
		const value = m?.[2].trim() ?? "";
		if (key === "party") e.party = /\[\[([^\]]+)\]\]/.exec(value)?.[1].trim() ?? (value || null);
		else if (key === "round" && /^\d+$/.test(value)) e.round = Number(value);
		else if (key === "columns") e.columns = [...new Set(value.split(",").map((s) => s.trim()).filter(isColumnName))];
		else if (key === "places") for (const text of value.split(",")) {
			const { name, color } = parsePlace(text);
			addPlace(e, name, color);
		}
		else if (key === "result") e.result = value;
		else if (/^(gegner|enemies):?$/i.test(line.trim())) continue;
		else e.rest.push(line);
	}
	// Names written by hand go first, so that numbering does not take them away
	const taken = new Set(pending.filter((p) => p.count === 1).map((p) => p.fighter.name.toLowerCase()));
	for (const { fighter, count, active } of pending) {
		const type = fighter.link ? linkName(fighter.link) : fighter.name;
		for (let i = 0; i < count; i++) {
			const f = copy(fighter);
			if (count > 1) f.name = freeName(e.fighters, f.name || type, true, taken);
			else if (!f.name) f.name = freeName(e.fighters, type, false, taken);
			else if (has(e.fighters, f.name)) f.name = freeName(e.fighters, f.name, false);
			e.fighters.push(f);
			if (active) e.active = f.name;
		}
	}
	for (const f of e.fighters) {
		if (f.place) f.place = samePlace(e, f.place) ?? addPlace(e, f.place, null);
		for (const [name, value] of Object.entries(f.extra)) if (value && isColumnName(name) && !e.columns.includes(name)) e.columns.push(name);
	}
	if (e.round && !e.active) e.active = e.fighters[0]?.name ?? null;
	return e;
}

export function serialize(e: Encounter, lang: Lang, kind: Kind = "enemy"): string {
	const w = WORDS[lang];
	const lines: string[] = [];
	if (e.party) lines.push(`${w.party}: [[${e.party}]]`);
	if (e.columns.length) lines.push(`${w.columns}: ${e.columns.join(", ")}`);
	if (e.places.length) lines.push(`${w.places}: ${e.places.map(({ name, color }) => (color ? `${name} (${COLOR_WORDS[lang][PLACE_COLORS.indexOf(color)] ?? color})` : name)).join(", ")}`);
	if (e.round) lines.push(`${w.round}: ${e.round}`);
	if (e.result !== null) lines.push(`${w.result}: ${e.result}`);
	lines.push(...e.rest);
	for (const f of e.fighters) {
		let head = f.name;
		if (e.round && e.active === f.name) head = `${TURN} ${head}`;
		if (f.kind === "player" && kind !== "player") head += ` (${w.player})`;
		if (f.kind === "ally") head += f.owner ? ` (${w.ally} ${w.of} ${f.owner})` : ` (${w.ally})`;
		if (f.link) head += ` [[${f.link}]]`;
		const parts = [head];
		if (f.level !== null) parts.push(`${w.level} ${f.level}`);
		if (f.init !== null) parts.push(`${w.init} ${f.init}`);
		if (f.maxHp !== null) parts.push(`${w.hp} ${f.hp ?? f.maxHp}/${f.maxHp}${f.tempHp ? `+${f.tempHp}` : ""}`);
		if (f.ac !== null) parts.push(`${w.ac} ${f.ac}`);
		if (f.xp !== null) parts.push(`${w.xp} ${f.xp}`);
		if (f.mod !== null) parts.push(`${w.mod} ${signed(f.mod)}`);
		if (f.status.length) parts.push(`${w.status}: ${f.status.join(", ")}`);
		if (f.place) parts.push(`${w.place}: ${f.place}`);
		for (const [name, value] of Object.entries(f.extra)) parts.push(value ? `${name}: ${value}` : name);
		lines.push(`- ${parts.join(" | ")}`);
	}
	return lines.join("\n");
}

// ---------- Names ----------

const has = (fighters: Fighter[], name: string) => fighters.some((f) => f.name.toLowerCase() === name.toLowerCase());

/** "Goblin-Krieger" → "GK1", "GK2"; "Harpyie" → "Harpyie 1", "Harpyie 2" */
export function freeName(fighters: Fighter[], type: string, number: boolean, taken = new Set<string>()): string {
	const used = (name: string) => has(fighters, name) || taken.has(name.toLowerCase());
	if (!number && !used(type)) return type;
	const words = type.split(/[\s-]+/).filter((s) => /^\p{L}/u.test(s));
	const short = words.length > 1 ? words.map((s) => s[0].toUpperCase()).join("") : `${type} `;
	let n = 1;
	while (used(short + n)) n++;
	return short + n;
}

export function rename(e: Encounter, f: Fighter, name: string): boolean {
	name = cleanName(name);
	if (!name || e.fighters.some((o) => o !== f && o.name.toLowerCase() === name.toLowerCase())) return false;
	if (e.active === f.name) e.active = name;
	for (const pet of petsOf(e.fighters, f)) pet.owner = name;
	f.name = name;
	return true;
}

// ---------- Places ----------

/** The color to show: places written by hand don't need one */
export const placeColor = (e: Encounter, name: string) => {
	const at = e.places.findIndex((p) => p.name === name);
	return e.places[at]?.color ?? SUGGESTED[Math.max(0, at) % SUGGESTED.length];
};
/** Suggestion for the next place: a color that isn't in use yet */
export const freeColor = (e: Encounter) => {
	const used = e.places.map((p) => placeColor(e, p.name));
	return SUGGESTED.find((c) => !used.includes(c)) ?? SUGGESTED[e.places.length % SUGGESTED.length];
};

/** Returns the name as it is kept, or null if it can't be used */
export function addPlace(e: Encounter, name: string, color: string | null = freeColor(e)): string | null {
	name = clean(name);
	if (!isPlaceName(name) || samePlace(e, name)) return null;
	e.places.push({ name, color });
	return name;
}

/** `null` removes the place */
export function changePlace(e: Encounter, place: string, next: Place | null): boolean {
	const name = next && clean(next.name);
	if (next && (!isPlaceName(name ?? "") || ![undefined, place].includes(samePlace(e, name ?? "")))) return false;
	e.places = e.places.flatMap((p) => (p.name !== place ? [p] : next ? [{ name: clean(next.name), color: next.color }] : []));
	for (const f of e.fighters) if (f.place === place) f.place = name;
	return true;
}

// ---------- The party while planning ----------

/** While planning, a line for a member of the party only says where they are. Everything else is in the party's note. */
export const isRemark = (f: Fighter, party: Fighter[]) => f.kind !== "enemy" && f.maxHp === null && f.ac === null && !f.link && has(party, f.name);

export function withRemarks(e: Encounter, party: Fighter[]): Fighter[] {
	return party.map((member) => {
		const remark = e.fighters.find((f) => isRemark(f, party) && f.name.toLowerCase() === member.name.toLowerCase());
		return { ...copy(member), place: remark?.place ?? null, extra: { ...member.extra, ...remark?.extra } };
	});
}

// ---------- Companions that belong to a player ----------

/** The player a companion belongs to, if that player is there */
export const ownerOf = (fighters: Fighter[], f: Fighter) =>
	(f.kind === "ally" && f.owner ? fighters.find((o) => o.kind === "player" && o.name.toLowerCase() === f.owner?.toLowerCase()) : undefined);
export const petsOf = (fighters: Fighter[], f: Fighter) => fighters.filter((o) => ownerOf(fighters, o) === f);

/** Gives the companion to a player, or to nobody */
export function assign(e: Encounter, pet: Fighter, owner: Fighter | null) {
	pet.owner = owner?.name ?? null;
	if (!owner || !e.fighters.includes(owner)) return;
	if (e.round) pet.init = owner.init;
	const others = e.fighters.filter((f) => f !== pet);
	const group = [owner, ...petsOf(others, owner)];
	others.splice(Math.max(...group.map((f) => others.indexOf(f))) + 1, 0, pet);
	e.fighters = others;
}

export function setKind(e: Encounter, f: Fighter, kind: Kind) {
	for (const pet of petsOf(e.fighters, f)) pet.owner = null;
	f.owner = null;
	f.kind = kind;
}

// ---------- Stat blocks ----------

export const CR_XP: Record<string, number> = {
	"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900,
	"11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
	"21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000,
};

function readStats(text: string): Stats {
	const plain = text
		.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
		.replace(/[*_]/g, "")
		.replace(/^[ \t>]+/gm, "");
	const number = (pattern: RegExp) => {
		const m = pattern.exec(plain);
		return m && toNumber(m[1]);
	};
	const cr = /^(?:HG|CR|Herausforderungsgrad|Challenge(?: Rating)?)[ \t]*:?[ \t]*(\d+(?: \d+)?(?:\/\d+)?)(.*)$/im.exec(plain);
	const inCr = cr && (/([\d.,]*\d)\s*(?:EP|XP)\b/i.exec(cr[2]) ?? /\b(?:EP|XP)[ \t]*:?[ \t]*([\d.,]*\d)/i.exec(cr[2]));
	return {
		cr: cr?.[1] ?? null,
		xp: (inCr ? toNumber(inCr[1]) : null) ?? number(/^(?:EP|XP)[ \t]*:?[ \t]*([\d.,]*\d)/im) ?? (cr ? CR_XP[cr[1]] ?? null : null),
		ac: number(/^(?:RK|AC|Rüstungsklasse|Armor Class)(?:[ \t]*\(\w+\))?[ \t]*:?[ \t]*(\d+)/im),
		hp: number(/^(?:TP|HP|Trefferpunkte|Hit Points)(?:[ \t]*\(\w+\))?[ \t]*:?[ \t]*([\d.,]*\d)/im),
		mod: number(/^(?:(?:AC|RK)\b.*\s)?Initiative[ \t]*:?[ \t]*([+\-−–]?\d+)/im),
	};
}

/** This callout is what marks a note as an enemy */
const SHEET = /^>\s*\[!statblock\]/i;

/** The callout exactly as it is in the note */
export function statblockCallout(note: string): string | null {
	const lines = note.split("\n");
	const start = lines.findIndex((l) => SHEET.test(l));
	if (start < 0) return null;
	let end = start + 1;
	while (end < lines.length && lines[end].startsWith(">")) end++;
	return lines.slice(start, end).join("\n").replace(/\r$/, "");
}

/** The stat block, unfolded. Notes without the callout: another one with the values, or the whole note. */
export function statblock(note: string): string {
	const lines = note.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		if (!/^>\s*\[!/.test(lines[i])) continue;
		let end = i + 1;
		while (end < lines.length && lines[end].startsWith(">") && !/^>\s*\[!/.test(lines[end])) end++;
		const block = lines.slice(i, end).join("\n");
		const { hp, ac } = readStats(block);
		if (SHEET.test(block) || (hp !== null && ac !== null)) return block.replace(/^(>\s*\[![^\]]+\])[-+]/, "$1").replace(/^>\s*\^[\w-]+\s*$/m, ">");
		i = end - 1;
	}
	return lines.join("\n").trim();
}

/** Values from a stat block. Properties such as "hp: 20" work too. */
export function parseStats(note: string): Stats {
	const block = readStats(statblock(note));
	const all = readStats(note);
	return { hp: block.hp ?? all.hp, ac: block.ac ?? all.ac, xp: block.xp ?? all.xp, mod: block.mod ?? all.mod, cr: block.cr ?? all.cr };
}

/** A stat block that isn't filled in yet counts as well */
export function isEnemy(note: string): boolean {
	const stats = parseStats(note);
	return SHEET.test(statblock(note)) || (stats.hp !== null && stats.ac !== null);
}

/** What isn't set in the encounter comes from the stat block */
export function withStats(f: Fighter, stats: Stats | undefined): Fighter {
	if (!stats) return f;
	const maxHp = f.maxHp ?? stats.hp;
	return { ...f, maxHp, hp: f.hp ?? maxHp, ac: f.ac ?? stats.ac, xp: f.xp ?? stats.xp, mod: f.mod ?? stats.mod };
}

// ---------- Fighting ----------

export const copy = (f: Fighter): Fighter => ({ ...f, status: [...f.status], extra: { ...f.extra } });
export const isDown = (f: Fighter) => f.maxHp !== null && f.hp === 0;
/** Players at 0 hit points still get their turn, for the death saving throw */
const skipped = (f: Fighter) => f.kind === "enemy" && isDown(f);

const byInit = (a: Fighter, b: Fighter) => {
	if (a.init !== b.init) return a.init === null ? 1 : b.init === null ? -1 : b.init - a.init;
	return Number(a.kind === "enemy") - Number(b.kind === "enemy");
};

/** `fighters` with all their values; the order of ties can be changed later by hand */
export function start(e: Encounter, fighters: Fighter[]) {
	e.fighters = fighters.map(copy);
	for (const f of e.fighters) if (f.maxHp !== null) f.hp ??= f.maxHp;
	for (const f of e.fighters) f.init = ownerOf(e.fighters, f)?.init ?? f.init;
	// Companions act right after the player they belong to
	const { fighters: all } = e;
	e.fighters = all.filter((f) => !ownerOf(all, f)).sort(byInit).flatMap((f) => [f, ...petsOf(all, f)]);
	e.round = 1;
	e.result = null;
	e.active = (e.fighters.find((f) => !skipped(f)) ?? e.fighters[0])?.name ?? null;
}

/** Puts the fighter where the initiative says, without touching the order of the others. A player and their companions stay together. */
export function place(e: Encounter, f: Fighter) {
	const lead = ownerOf(e.fighters, f) ?? f;
	const group = e.fighters.filter((o) => o === lead || ownerOf(e.fighters, o) === lead);
	if (!group.length) group.push(f);
	for (const o of group) o.init = f.init;
	const others = e.fighters.filter((o) => !group.includes(o));
	const at = others.findIndex((o) => byInit(lead, o) < 0);
	others.splice(at < 0 ? others.length : at, 0, ...group);
	e.fighters = others;
}

export function step(e: Encounter, direction: 1 | -1) {
	const n = e.fighters.length;
	if (!n || !e.round) return;
	let at = e.fighters.findIndex((f) => f.name === e.active);
	let round = e.round;
	if (at < 0) at = direction > 0 ? -1 : 0;
	for (let i = 0; i < n; i++) {
		at += direction;
		if (at >= n) {
			at = 0;
			round++;
		} else if (at < 0) {
			if (round === 1) return; // already at the very beginning
			at = n - 1;
			round--;
		}
		if (skipped(e.fighters[at])) continue;
		e.active = e.fighters[at].name;
		e.round = round;
		return;
	}
}

/** The order after moving someone up or down, or null at the end of the list. Companions go along with their player. */
function moved({ fighters }: Encounter, f: Fighter, by: 1 | -1): Fighter[] | null {
	const group = fighters.filter((o) => o === f || ownerOf(fighters, o) === f);
	const others = fighters.filter((o) => !group.includes(o));
	const at = fighters.slice(0, fighters.indexOf(f)).filter((o) => others.includes(o)).length + by;
	return at < 0 || at > others.length ? null : [...others.slice(0, at), ...group, ...others.slice(at)];
}
export const canMove = (e: Encounter, f: Fighter, by: 1 | -1) => moved(e, f, by) !== null;
export function move(e: Encounter, f: Fighter, by: 1 | -1) { e.fighters = moved(e, f, by) ?? e.fighters; }

export function remove(e: Encounter, f: Fighter) {
	if (e.round && e.active === f.name) {
		const round = e.round;
		step(e, 1);
		// Everyone else is down: at least don't point to somebody who is gone
		if (e.active === f.name) {
			e.active = e.fighters.find((o) => o !== f)?.name ?? null;
			e.round = round;
		}
	}
	for (const pet of petsOf(e.fighters, f)) pet.owner = null;
	e.fighters = e.fighters.filter((o) => o !== f);
}

export function damage(f: Fighter, amount: number) {
	if (f.hp === null) return;
	const absorbed = Math.min(f.tempHp, amount);
	f.tempHp -= absorbed;
	f.hp = Math.max(0, f.hp - (amount - absorbed));
}

export function heal(f: Fighter, amount: number) {
	if (f.hp === null) return;
	f.hp = Math.min(f.maxHp ?? Infinity, f.hp + amount);
}

export const hpText = (f: Fighter) => (f.maxHp === null ? "" : `${f.hp ?? f.maxHp}/${f.maxHp}${f.tempHp ? ` +${f.tempHp}` : ""}`);

export type HpChange = "damage" | "heal" | "temp";

/** Returns the damage taken. Temporary hit points don't add up: the new ones replace the old ones. */
export function changeHp(f: Fighter, change: HpChange, amount: number): number {
	if (change === "damage") damage(f, amount);
	else if (change === "heal") heal(f, amount);
	else f.tempHp = amount;
	return change === "damage" ? amount : 0;
}

/** DC to keep up concentration (2024 rules) */
export const concentrationDc = (taken: number) => Math.min(30, Math.max(10, Math.floor(taken / 2)));

/**
 * "-7" damage, "+5" healing, "t5" temporary hit points, "12" current, "12/30" current and maximum.
 * Returns the damage taken, or null if the text can't be used.
 */
export function enterHp(f: Fighter, text: string): number | null {
	const s = text.replace(/\s+/g, "").replace(/[−–]/g, "-");
	let m;
	if ((m = /^(\d+)\/(\d+)$/.exec(s))) {
		f.maxHp = Number(m[2]);
		f.hp = Math.min(Number(m[1]), f.maxHp);
		return 0;
	}
	if ((m = /^t(\d+)$/i.exec(s))) {
		if (f.hp === null) return null;
		f.tempHp = Number(m[1]);
		return 0;
	}
	if (!(m = /^([+-]?)(\d+)$/.exec(s))) return null;
	const n = Number(m[2]);
	if (f.hp === null) {
		if (m[1]) return null;
		f.hp = f.maxHp = n;
		return 0;
	}
	if (m[1] === "-") {
		damage(f, n);
		return n;
	}
	if (m[1] === "+") heal(f, n);
	else f.hp = Math.min(n, f.maxHp ?? n);
	return 0;
}

export function addStatus(f: Fighter, text: string) {
	for (const s of clean(text).split(",").map((x) => x.trim()).filter(Boolean)) {
		if (!f.status.some((x) => x.toLowerCase() === s.toLowerCase())) f.status.push(s);
	}
}

/** Back to planning: the party is left out, everyone else is healthy again */
export function reset(e: Encounter, party: string[]) {
	const members = new Set(party.map((name) => name.toLowerCase()));
	const isMember = (f: Fighter) => f.kind !== "enemy" && members.has(f.name.toLowerCase());
	const remarks = e.fighters.filter((f) => isMember(f) && (f.place || Object.keys(f.extra).length))
		.map(({ name, kind, owner, place, extra }) => newFighter(name, kind, { owner, place, extra }));
	e.fighters = [...remarks, ...e.fighters.filter((f) => !isMember(f))];
	for (const f of e.fighters) {
		f.init = null;
		f.hp = f.maxHp;
		f.tempHp = 0;
		f.status = [];
	}
	e.round = 0;
	e.active = null;
	e.result = null;
}

// ---------- Experience points ----------

/** XP budget per character by level: low, moderate, high (Dungeon Master's Guide 2024) */
const BUDGET = [
	[50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
	[600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
	[1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
	[3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000],
];

export type Difficulty = "low" | "moderate" | "high" | "extreme";

/** null if a level is missing */
export function budget(party: Fighter[]): [number, number, number] | null {
	const players = party.filter((f) => f.kind === "player");
	if (!players.length) return null;
	const sum: [number, number, number] = [0, 0, 0];
	for (const { level } of players) {
		const row = level === null ? undefined : BUDGET[level - 1];
		if (!row) return null;
		row.forEach((xp, i) => (sum[i] += xp));
	}
	return sum;
}

export function difficulty(xp: number, [low, moderate, high]: [number, number, number]): Difficulty {
	return xp <= low ? "low" : xp <= moderate ? "moderate" : xp <= high ? "high" : "extreme";
}

export const totalXp = (fighters: Fighter[]) => fighters.reduce((sum, f) => sum + (f.kind === "enemy" ? f.xp ?? 0 : 0), 0);

/** Takes over hit points and XP into the party. Returns the names that were not found. */
export function updateParty(party: Encounter, fighters: Fighter[], share: number, receivers: Set<string>): string[] {
	const missing: string[] = [];
	for (const f of fighters) {
		if (f.kind === "enemy") continue;
		const member = party.fighters.find((m) => m.name.toLowerCase() === f.name.toLowerCase());
		if (!member) {
			missing.push(f.name);
			continue;
		}
		if (f.maxHp !== null) {
			// The maximum may have been lowered just for this fight
			member.maxHp ??= f.maxHp;
			member.hp = Math.min(f.hp ?? member.maxHp, member.maxHp);
			member.tempHp = f.tempHp;
		}
		if (receivers.has(f.name) && share) member.xp = (member.xp ?? 0) + share;
	}
	return missing;
}

// ---------- Blocks in notes ----------

export const ENCOUNTER = "encounter";
export const PARTY = "encounter-party";

interface Block { start: number; end: number; prefix: string; source: string }

function findBlocks(lines: string[], language: string): Block[] {
	const found: Block[] = [];
	for (let i = 0; i < lines.length; i++) {
		const open = /^([ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?)(`{3,}|~{3,})[ \t]*([^\s`]*)/.exec(lines[i]);
		if (!open) continue;
		const fence = open[2];
		// Inside a list item the following lines are indented instead of repeating the bullet
		const prefix = open[1].replace(/[^ \t>]/g, " ");
		const closes = (s: string) => {
			const rest = s.replace(/^[ \t>]*/, "").trimEnd();
			return rest.length >= fence.length && rest === fence[0].repeat(rest.length);
		};
		let end = i + 1;
		while (end < lines.length && !closes(lines[end])) end++;
		if (end < lines.length && open[3].toLowerCase() === language) {
			const inner = lines.slice(i + 1, end).map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : l.trim() === prefix.trim() ? "" : l));
			found.push({ start: i, end, prefix, source: inner.join("\n") });
		}
		i = end;
	}
	return found;
}

/** Content of the first block, or null */
export function firstBlock(text: string, language: string): string | null {
	return findBlocks(text.split(/\r?\n/), language)[0]?.source ?? null;
}

/** Replaces the block with the content `before`, or with `whole` the block including its fences. `line` decides between several; null if it can't be found. */
export function replaceBlock(text: string, language: string, line: number | null, before: string, after: string, whole = false): string | null {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);
	const same = (s: string) => s.split("\n").map((l) => l.trimEnd()).join("\n").trimEnd();
	const found = findBlocks(lines, language).filter((b) => same(b.source) === same(before));
	const hit = found.find((b) => b.start === line) ?? (found.length === 1 ? found[0] : null);
	if (!hit) return null;
	const body = after.trim() ? after.trimEnd().split("\n") : [];
	lines.splice(whole ? hit.start : hit.start + 1, hit.end - hit.start + (whole ? 1 : -1), ...body.map((l) => (hit.prefix + l).trimEnd()));
	return lines.join(eol);
}
