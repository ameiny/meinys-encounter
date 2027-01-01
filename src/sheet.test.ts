import assert from "node:assert/strict";
import test from "node:test";
import { parseStats } from "./encounter";
import { ABILITIES, average, calculate, cleanText, completeHp, convertNote, fromCallout, hitPoints, lost, newSheet, noteSheet, parseSheet, serializeSheet, sheetBlock, sheetStats, toCallout, toSave, WORDS } from "./sheet";
import { explain, INLINE } from "./terms";

const CALLOUT = `> [!statblock] Goblin-Boss
> *Kleines Feenwesen, chaotisch neutral*
>
> **[[HG]]:** 1 (200 [[EP]]; +2 [[ÜB]])
> **[[RK]]:** 17 (Kettenhemd, Schild)
> **[[TP]]:** 21 (6W6)
> **[[Bewegung]]:** 9 m
> **[[Initiative]]:** +2 (12)
>
> | | STÄ | GES | KON | INT | WEI | CHA |
> |---|---|---|---|---|---|---|
> | [[WERT]] | 10 | 15 | 10 | 10 | 8 | 10 |
> | [[MOD]] | +0 | +2 | +0 | +0 | -1 | +0 |
> | [[RW]] | +0 | +4 | +0 | +0 | -1 | +0 |
>
> **Fertigkeiten:** Heimlichkeit +6
> **Sinne:** Dunkelsicht 18 m, [[PW]] 9
>
> ---
> #### AKTIONEN
> **Krummsäbel:**
> > *Nahkampfangriff:* +4, siehe [[Goblin|den Goblin]].
> > *Treffer:* 5 (1W6+2) Hiebschaden.
>
> ^statblock`;

void test("hit points: a typed number wins, dice alone give the average", () => {
	assert.equal(average("6W6"), 21);
	assert.equal(average("2d8 + 4"), 13);
	assert.equal(hitPoints("6W6"), 21);
	assert.equal(hitPoints("40 (6W6)"), 40);
	assert.equal(hitPoints("40"), 40);
	assert.equal(hitPoints("1.200"), 1200);
	assert.equal(hitPoints("viel"), null);
	assert.equal(completeHp("6W6"), "21 (6W6)");
	assert.equal(completeHp("40 (6W6)"), "40 (6W6)");
});

void test("calculated values, and typed ones that win", () => {
	const s = parseSheet("HG: 5\nAttribute: 10, 15, 10, 10, 14, 10\nRettungswürfe: GES +5");
	const v = calculate(s);
	assert.deepEqual([v.xp, v.pb, v.init, v.perception], [1800, 3, 2, 12]);
	assert.deepEqual(v.saves, [0, 5, 0, 0, 2, 0]);
	s.xp = 1; s.pb = 4; s.init = "+7";
	s.infos.push({ label: "Fertigkeiten", text: "Wahrnehmung +6" });
	const own = calculate(s);
	assert.deepEqual([own.xp, own.pb, own.init, own.perception], [1, 4, 7, 16]);
});

void test("proficient saving throws follow the modifier and the CR", () => {
	const s = parseSheet("HG: 1\nAttribute: 10, 14, 10, 10, 10, 10\nRettungswürfe: GES geübt, WEI +7");
	assert.deepEqual(calculate(s).saves, [0, 4, 0, 0, 7, 0]);
	s.cr = "9"; s.abilities[1] = 16;
	assert.deepEqual(calculate(s).saves, [0, 7, 0, 0, 7, 0]);
	assert.match(serializeSheet(s, "en"), /^Saves: DEX proficient, WIS \+7$/m);
	assert.deepEqual(parseSheet(serializeSheet(s, "en")).saves, s.saves);
	assert.deepEqual([toSave(s, 1, 3), toSave(s, 1, 7), toSave(s, 1, 9), toSave(s, 1, null)], [null, "proficient", 9, null]);
});

void test("proficiency bonus by CR", () => {
	for (const [cr, pb] of [["", 2], ["1/4", 2], ["4", 2], ["5", 3], ["9", 4], ["17", 6], ["30", 9]] as const) assert.equal(calculate({ ...newSheet(), cr }).pb, pb, cr);
});

void test("sheet survives saving in both languages", () => {
	const s = parseSheet("Name: X\nHG: 1/2\nTP: 40\nMarotte: kichert\nohne Doppelpunkt\n\n# Aktionen\nEinleitung\n## Biss\nZeile 1\n\nZeile 2\n\n# Höhlenaktionen\n## Beben\nText");
	assert.equal(serializeSheet(parseSheet(serializeSheet(s, "de")), "de"), serializeSheet(s, "de"));
	const en = serializeSheet(s, "en");
	assert.match(en, /^CR: 1\/2$/m);
	assert.match(en, /^# Actions$/m);
	assert.deepEqual(serializeSheet(parseSheet(en), "de"), serializeSheet(s, "de"));
	assert.equal(s.sections[0].entries[0].text, "Zeile 1\n\nZeile 2");
});

void test("folded blocks stay folded in both formats", () => {
	const s = fromCallout("> [!statblock]- X\n> **TP:** 5", "X");
	assert.ok(s.folded);
	assert.match(serializeSheet(s, "de"), /^Eingeklappt: ja$/m);
	assert.ok(parseSheet(serializeSheet(s, "en")).folded);
	assert.match(toCallout(s, "X", "de", undefined, "-"), /^> \[!statblock\]- X/);
	assert.equal(fromCallout("> [!statblock]+ X", "X").folded, false);
	assert.equal(convertNote("> [!statblock]- X\n> **TP:** 5", "X", "de")?.sheet.folded, false, "converted ones are open");
});

void test("text can't break out of its entry or the block", () => {
	assert.equal(cleanText("# A\n## B\n```\nx"), "### A\n### B\n''\nx");
});

void test("an empty sheet is an enemy without values", () => {
	const s = noteSheet(`# X\n\n${sheetBlock("")}\n`);
	assert.ok(s);
	assert.deepEqual(sheetStats(s), { hp: null, ac: null, xp: null, mod: 0, cr: null });
	assert.equal(noteSheet("nothing"), null);
});

void test("callout becomes a sheet and back without losing anything", () => {
	const note = `# Boss\n\n${CALLOUT}\n\nEnde`;
	const c = convertNote(note, "Goblin-Boss", "de");
	assert.ok(c);
	assert.equal(c.before, CALLOUT);
	assert.ok(c.after.endsWith("```"));
	assert.ok(convertNote(note.replace("^statblock", "^boss"), "Goblin-Boss", "de")?.after.endsWith("```\n\n^boss"));
	const s = noteSheet(c.after);
	assert.ok(s);
	assert.deepEqual(sheetStats(s), parseStats(note));
	assert.deepEqual([s.name, s.init, s.xp, s.pb], [null, null, null, null]);
	assert.deepEqual(s.saves, [null, "proficient", null, null, null, null]);
	assert.match(s.sections[0].entries[0].text, /\[\[Goblin\|den Goblin\]\]/);
	const back = toCallout(s, "Goblin-Boss", "de");
	assert.deepEqual(lost(CALLOUT, back), []);
	assert.equal(serializeSheet(fromCallout(back, "Goblin-Boss"), "de"), serializeSheet(s, "de"));
	assert.deepEqual(lost("eins zwei", "eins"), ["zwei"]);
});

void test("every term is explained in both languages", () => {
	// These are no terms: they are not shown, or explain themselves
	const plain = new Set(["name", "type", "abilities", "saves", "folded"]);
	for (const from of ["de", "en"] as const) {
		const shown = [...Object.entries(WORDS[from]).filter(([key]) => !plain.has(key)).map(([, word]) => word), ...ABILITIES[from], "MOD", ...{ de: ["WERT", "RW", "PW"], en: ["SCORE", "SAVE", "Passive Perception"] }[from]];
		assert.equal(shown.length, 17);
		for (const word of shown) for (const to of ["de", "en"] as const) assert.ok(explain(word, to), `${word} (${to})`);
	}
	assert.equal(explain("HG", "en"), "Challenge Rating");
	assert.equal(explain("Str", "de"), "Stärke");
	assert.equal(explain("Aktionen", "de"), undefined);
	assert.equal(INLINE.exec("(200 EP; +2 ÜB)")?.[2], "EP");
	assert.equal(INLINE.exec("REP EPOS"), null);
});

void test("values are read in other spellings, and nothing gets lost", () => {
	const s = parseSheet("Attribute: STÄ 16 (+3), Dex: 12, KON 14, 10, 11, CHA 13\nRettungswürfe: STÄ, Konstitution, WEI +4, Glück +1\nEP: viel");
	assert.deepEqual(s.abilities, [16, 12, 14, 10, 11, 13]);
	assert.deepEqual(s.saves, ["proficient", null, "proficient", null, 4, null]);
	const text = serializeSheet(s, "de");
	assert.match(text, /^Rettungswürfe: STÄ geübt, KON geübt, WEI \+4$/m);
	assert.match(text, /^Rettungswürfe: Glück \+1$/m);
	assert.match(text, /^EP: viel$/m);
	assert.equal(serializeSheet(parseSheet(text), "de"), text, "stays the same");
	assert.deepEqual(parseSheet("Abilities: 8, 15, x, 10, 8, 8").rest, ["Abilities: x"]);
	const long = parseSheet(serializeSheet(parseSheet("Abilities: 8, 15, 10, 10, 8, 8, 99"), "en"));
	assert.deepEqual([long.abilities[0], long.rest], [8, ["Abilities: 99"]]);
	assert.equal(parseSheet("EP: 50\nEP: viel").xp, 50);
});
