/** The usual wordings of attacks, saving throws and reactions: reading and writing them. Knows nothing about Obsidian. */
import { Lang, signed, toNumber } from "./encounter";
import { average, Sheet, calculate } from "./sheet";

export type Reach = "melee" | "ranged" | "both";
export interface Attack {
	kind: "attack"; reach: Reach; bonus: number | null;
	/** What stands between the bonus and the range: " (Vorteil bei …)" */
	note: string;
	range: string;
	/** "2W6", a plain number, or empty if the hit does something else */
	dice: string; damage: number; type: string;
	/** The number in front of the dice, as long as they are not changed */
	hit: number | null;
	/** Text after the damage, and what separates it from there */
	extra: string; glue: string;
}
export interface SaveAction { kind: "save"; ability: number; dc: number | null; target: string; fail: string; success: string }
export interface Response { kind: "response"; trigger: string; response: string }
export interface Free { kind: "free"; text: string }
export type Action = Attack | SaveAction | Response | Free;
export type ActionKind = Action["kind"];

const WORDS = {
	en: {
		melee: "Melee Attack Roll", ranged: "Ranged Attack Roll", both: "Melee or Ranged Attack Roll", reach: "reach", range: "range", hit: "Hit",
		dc: "DC", fail: "Failure", success: "Success", trigger: "Trigger", response: "Response",
	},
	de: {
		melee: "Nahkampfangriff", ranged: "Fernkampfangriff", both: "Nah-/Fernkampfangriff", reach: "Reichweite", range: "Reichweite", hit: "Treffer",
		dc: "SG", fail: "Misserfolg", success: "Erfolg", trigger: "Auslöser", response: "Antwort",
	},
};
export const ABILITY_NAMES = {
	en: ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"],
	de: ["Stärke", "Geschicklichkeit", "Konstitution", "Intelligenz", "Weisheit", "Charisma"],
};
export const DAMAGE_TYPES = {
	en: ["Slashing", "Piercing", "Bludgeoning", "Fire", "Cold", "Lightning", "Thunder", "Acid", "Poison", "Necrotic", "Radiant", "Psychic", "Force"].map((type) => `${type} damage`),
	de: ["Hiebschaden", "Stichschaden", "Wuchtschaden", "Feuerschaden", "Kälteschaden", "Blitzschaden", "Schallschaden", "Säureschaden", "Giftschaden", "nekrotischer Schaden", "gleißender Schaden", "psychischer Schaden", "Energieschaden"],
};

/** A word in italics with a colon: "*Treffer:*", "_Hit_:" */
const label = (words: string) => `[*_]{0,3}(?:${words}):?[*_]{0,3}:?[ \\t]*`;
/** Lines of their own, or all in one line as in the English books */
const NEXT = "[ \\t]*(?:\\n|(?=[*_]))[ \\t]*";
const names = [...ABILITY_NAMES.en, ...ABILITY_NAMES.de];
const ABILITY = names.join("|");

const ATTACK = new RegExp(`^${label("(Melee or Ranged|Nah-?(?:/-?| oder )Fern|Melee|Ranged|Nah|Fern)(?:[- ]?kampfangriff(?:swurf)?| Attack(?: Roll)?)?")}([+\\-−–]\\d+)([^,\\n]*), *(?:Reichweite|reach|range) +([^\\n]*?)${NEXT}${label("Treffer|Hit")}([\\s\\S]*)$`, "i");
const DAMAGE = /^(?:(\d+) *\((\d+ *[wd] *\d+) *(?:([+\-−–]) *(\d+))? *\)|(\d+)) +((?:\p{L}+ +)?\p{L}*schaden|(?:\p{L}+ +)?damage)(?!\p{L})([\s\S]*)$/iu;
const SAVE = new RegExp(`^${label(`(?:Rettungswurf auf (${ABILITY})|(${ABILITY})(?:s?-?rettungswurf| Saving Throw))`)}(?:SG|DC) *(\\d+)([^\\n]*?)${NEXT}${label("Misserfolg|Failure")}([\\s\\S]*)$`, "i");
const RESPONSE = new RegExp(`^${label("Auslöser|Trigger")}([^\\n]*?)${NEXT}${label("Antwort|Response")}([\\s\\S]*)$`, "i");
const SUCCESS = new RegExp(`(?:^|\\n|[ \\t]+(?=[*_]))${label("Erfolg|Success")}([\\s\\S]*)$`, "i");
/** Without the italics these words could just as well begin a sentence */
const ITALIC = /^[*_]/;

function parseAttack(text: string): Attack | null {
	const m = ATTACK.exec(text);
	if (!m) return null;
	const both = /or|oder|\//i.test(m[1]);
	const attack: Attack = {
		kind: "attack", reach: both ? "both" : /^(fern|ranged)/i.test(m[1]) ? "ranged" : "melee", bonus: toNumber(m[2]), note: m[3].trimEnd().replace(/ zu treffen$/i, ""),
		range: m[4].replace(/\.$/, "").trim(), dice: "", damage: 0, type: "", hit: null, extra: m[5].trim(), glue: ". ",
	};
	const d = DAMAGE.exec(m[5].trim());
	if (!d) return attack;
	attack.dice = (d[2] ?? d[5]).replace(/ /g, "");
	attack.damage = d[4] ? Number(d[4]) * (d[3] === "+" ? 1 : -1) : 0;
	attack.hit = d[1] ? Number(d[1]) : null;
	attack.type = d[6];
	const [, glue, extra] = /^(\.?\s*)([\s\S]*)$/.exec(d[7]) ?? [];
	attack.extra = extra.trim();
	attack.glue = extra ? glue : ". ";
	return attack;
}

function parseSave(text: string): SaveAction | null {
	const m = SAVE.exec(text);
	if (!m) return null;
	const at = names.findIndex((name) => name.toLowerCase() === (m[1] ?? m[2]).toLowerCase());
	const success = SUCCESS.exec(m[5]);
	return {
		kind: "save", ability: at % 6, dc: Number(m[3]), target: m[4].replace(/^[\s,;.]+/, "").trim(),
		fail: (success ? m[5].slice(0, success.index) : m[5]).trim(), success: success?.[1].trim() ?? "",
	};
}

/** Text without one of the usual wordings stays free text */
export function parseAction(text: string): Action {
	const plain = text.trim();
	if (ITALIC.test(plain)) {
		const response = RESPONSE.exec(plain);
		if (response) return { kind: "response", trigger: response[1].trim(), response: response[2].trim() };
		const known = parseAttack(plain) ?? parseSave(plain);
		if (known) return known;
	}
	return { kind: "free", text };
}

const isDice = (text: string) => /^\d+[wd]\d+$/i.test(text);
export const validDice = (text: string) => text === "" || /^\d+$/.test(text) || (isDice(text) && average(text) !== null);
/** "1W6" and +1 → 4 */
const averageHit = (a: Attack) => (isDice(a.dice) ? average(`${a.dice}${signed(a.damage)}`) : null);

export const dot = (text: string) => (!text || /[.!?:]["“)*_]*$/.test(text) ? text : `${text}.`);

function damageText(a: Attack) {
	if (!a.dice) return a.extra;
	const hit = isDice(a.dice) ? `${a.hit ?? averageHit(a)} (${a.dice}${a.damage ? signed(a.damage) : ""})` : a.dice;
	const start = `${hit} ${a.type}`;
	if (!a.extra) return `${start}.`;
	// The separator has to fit what is written now: "…, und …", "… plus …", "…. Das Ziel …"
	const { glue } = a;
	const fits = glue.includes(".") || glue.includes("\n") || (/^[,;:]/.test(a.extra) ? glue === "" : glue === " " && /^[+(\p{Ll}]/u.test(a.extra));
	if (/^[,;:]/.test(a.extra)) return start + a.extra;
	return start + (fits ? glue : /^[+(\p{Ll}]/u.test(a.extra) ? " " : ". ") + a.extra;
}

export function actionText(a: Action, lang: Lang): string {
	const w = WORDS[lang];
	if (a.kind === "free") return a.text;
	if (a.kind === "response") return `*${w.trigger}:* ${dot(a.trigger)}\n*${w.response}:* ${dot(a.response)}`;
	if (a.kind === "save") {
		const name = lang === "de" ? `Rettungswurf auf ${ABILITY_NAMES.de[a.ability]}` : `${ABILITY_NAMES.en[a.ability]} Saving Throw`;
		const lines = [`*${name}:* ${w.dc} ${a.dc}${dot(a.target ? `, ${a.target}` : "") || "."}`, `*${w.fail}:* ${dot(a.fail)}`];
		if (a.success) lines.push(`*${w.success}:* ${dot(a.success)}`);
		return lines.join("\n");
	}
	return `*${w[a.reach]}:* ${signed(a.bonus ?? 0)}${a.note}, ${a.reach === "ranged" ? w.range : w.reach} ${dot(a.range)}\n*${w.hit}:* ${damageText(a)}`;
}

// ---------- Suggestions from the ability scores ----------

export const usualAbility = (reach: Reach) => (reach === "ranged" ? 1 : 0);

/** To hit and damage with an ability, for somebody who is proficient */
export function suggestAttack(s: Sheet, ability: number) {
	const { mods, pb } = calculate(s);
	return { bonus: mods[ability] + pb, damage: mods[ability] };
}

/** The ability that explains the values of an attack */
export function abilityOf(s: Sheet, a: Attack): number | null {
	const order = a.reach === "ranged" ? [1, 0, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5];
	return order.find((i) => {
		const usual = suggestAttack(s, i);
		return usual.bonus === a.bonus && (usual.damage === a.damage || !isDice(a.dice));
	}) ?? null;
}

export function newAction(kind: ActionKind, s: Sheet, lang: Lang): Action {
	if (kind === "attack") return { kind, reach: "melee", ...suggestAttack(s, 0), note: "", range: lang === "de" ? "1,5 m" : "5 ft.", dice: "", type: DAMAGE_TYPES[lang][0], hit: null, extra: "", glue: ". " };
	if (kind === "save") {
		const { mods, pb } = calculate(s);
		return { kind, ability: 1, dc: 8 + pb + Math.max(...mods), target: "", fail: "", success: "" };
	}
	return kind === "response" ? { kind, trigger: "", response: "" } : { kind, text: "" };
}

/** What an entry of this section usually is: the numbers are those of `sectionIndex` */
export const usualKind = (section: number): ActionKind => (section === 1 ? "attack" : section === 3 ? "response" : "free");


// ---------- Using them in a fight ----------

/** One kind of damage of a hit. Without dice the damage is always the same. */
export interface Damage {
	dice: string; bonus: number; type: string;
	/** "beim Vorteil": whoever is attacking has to decide whether it applies */
	condition: string;
}

const AMOUNT = "(?:\\d+ *\\((\\d+ *[wd] *\\d+) *(?:([+\\-−–]) *(\\d+))? *\\)|(\\d+)) +((?:\\p{L}+ +)?\\p{L}*schaden|(?:\\p{L}+ +)?damage)(?!\\p{L})";
const AND = "(?:plus|\\+|und|and) +";
const MORE = new RegExp(`^,? *${AND}${AMOUNT}((?:(?! ${AND}\\d)[^.,;\\n])*)`, "iu");
const FIRST = new RegExp(AMOUNT.replace("|(\\d+))", "|(?!)(\\d+))"), "iu");

const toDamage = (m: RegExpExecArray, condition = ""): Damage => ({
	dice: (m[1] ?? "").replace(/ /g, ""), bonus: m[4] ? Number(m[4]) : m[3] ? Number(m[3]) * (m[2] === "+" ? 1 : -1) : 0, type: m[5], condition: condition.trim(),
});

/** "plus 3 (1W6) nekrotischer Schaden + 2 (1W4) …" */
function more(text: string): { damage: Damage[]; rest: string } {
	const damage: Damage[] = [];
	let rest = text;
	for (let m = MORE.exec(rest); m; m = MORE.exec(rest)) {
		damage.push(toDamage(m, m[6]));
		rest = rest.slice(m[0].length);
	}
	return { damage, rest: rest.replace(/^[.,;\s]+/, "") };
}

/** Everything that a hit does: damage, and an effect in words */
export function hitOf(a: Attack): { damage: Damage[]; effect: string } {
	if (!a.dice) return { damage: [], effect: a.extra };
	const dice = isDice(a.dice);
	const { damage, rest } = more(a.extra);
	return { damage: [{ dice: dice ? a.dice : "", bonus: dice ? a.damage : Number(a.dice), type: a.type, condition: "" }, ...damage], effect: rest };
}

/** The damage of a failed saving throw, and which part of it is left after a success */
export function failureOf(a: SaveAction): { damage: Damage[]; success: number } {
	const m = FIRST.exec(a.fail);
	if (!m) return { damage: [], success: 0 };
	return { damage: [toDamage(m), ...more(a.fail.slice(m.index + m[0].length)).damage], success: /halb|hälfte|half/i.test(a.success) ? 0.5 : 0 };
}

/** Something a stat block offers for a fight */
export interface Option { name: string; action: Attack | SaveAction }

/** The entries that can be used against somebody, and what the stat block says about attacking several times */
export function optionsOf(s: Sheet): { options: Option[]; multi: string } {
	const options: Option[] = [];
	let multi = "";
	for (const { name, text } of s.sections.flatMap((part) => part.entries)) {
		const action = parseAction(text);
		if (action.kind === "attack" || (action.kind === "save" && failureOf(action).damage.length)) options.push({ name: plainName(name), action });
		else if (/^(mehrfachangriff|multiattack)/i.test(plainName(name))) multi = text;
	}
	return { options, multi };
}
/** Without links, formatting and the colon at the end */
export const plainName = (text: string) => text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/[*_\s]+/g, " ").replace(/[:.]?\s*$/, "").trim();

export type Strike = "miss" | "hit" | "crit";
/** 20 always hits and 1 never does. null: nobody knows the armor class. */
export function strike(die: number, bonus: number, ac: number | null): Strike | null {
	if (die === 20) return "crit";
	if (die === 1) return "miss";
	return ac === null ? null : die + bonus >= ac ? "hit" : "miss";
}

/** A critical hit doubles the dice, but not the bonus */
export const diceOf = (d: Damage, crit: boolean) => (crit ? d.dice.replace(/^\d+/, (n) => String(Number(n) * 2)) : d.dice);
export const averageRoll = (dice: string) => (dice ? average(dice) ?? 0 : 0);
export function rollDice(dice: string): number {
	const [n, sides] = dice.split(/[wd]/i).map(Number);
	let sum = 0;
	for (let i = 0; i < n; i++) sum += 1 + Math.floor(Math.random() * sides);
	return sum;
}
