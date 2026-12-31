import assert from "node:assert/strict";
import test from "node:test";
import { abilityOf, Action, actionText, Attack, averageRoll, diceOf, failureOf, hitOf, newAction, optionsOf, parseAction, rollDice, SaveAction, strike } from "./actions";
import { newSheet, parseSheet } from "./sheet";

const same = (text: string, lang: "de" | "en" = "de") => assert.equal(actionText(parseAction(text), lang), text);

void test("attacks are read and written", () => {
	const text = "*Nahkampfangriff:* +3, Reichweite 1,5 m.\n*Treffer:* 4 (1W6+1) Hiebschaden.";
	const a = parseAction(text) as Attack;
	assert.deepEqual([a.kind, a.reach, a.bonus, a.range, a.dice, a.damage, a.type, a.hit, a.extra], ["attack", "melee", 3, "1,5 m", "1W6", 1, "Hiebschaden", 4, ""]);
	same(text);
	same("*Nah-/Fernkampfangriff:* +4 (Vorteil bei selbst gepackten Zielen), Reichweite 3 m oder 6/18 m (Wurf).\n*Treffer:* 5 (1W6+2) Stichschaden plus 3 (1W6) nekrotischer Schaden.");
	same("*Nahkampfangriff:* +5, Reichweite 1,5 m.\n*Treffer:* 6 (1W6+3) Stichschaden, und die Blutmücke heftet sich an das Ziel.");
	same("*Nahkampfangriff:* +2, Reichweite 1,5 m.\n*Treffer:* 1 Wuchtschaden.");
	same("*Nahkampfangriff:* +5, Reichweite 1,5 m.\n*Treffer:* 4 (1W4+2) Hiebschaden. Das Ziel ist [[Gepackt]].");
	same("*Fernkampfangriff:* +5, Reichweite 9 m.\n*Treffer:* 12 (2W8+2) Psychischer Schaden.\n*Treffer BUFF:* mehr.");
	same("*Nahkampfangriff:* +5, Reichweite 1,5 m.\n*Treffer:* Das Ziel wird gepackt.");
	same("*Melee Attack Roll:* +4, reach 5 ft.\n*Hit:* 5 (1d6+2) Slashing damage.", "en");
	// Everything in one line, spaces around the plus
	assert.equal(actionText(parseAction("*Ranged Attack Roll:* +4, range 80/320 ft. *Hit:* 5 (1d6 + 2) Piercing damage."), "en"), "*Ranged Attack Roll:* +4, range 80/320 ft.\n*Hit:* 5 (1d6+2) Piercing damage.");
	assert.equal(actionText(parseAction("*Fernkampfangriff:* +4 zu treffen, Reichweite 24/96 m.\n*Treffer:* 5 (1W6+2) Stichschaden."), "de"), "*Fernkampfangriff:* +4, Reichweite 24/96 m.\n*Treffer:* 5 (1W6+2) Stichschaden.");
});
void test("the text after the damage keeps a fitting separator", () => {
	const a = parseAction("*Nahkampfangriff:* +5, Reichweite 1,5 m.\n*Treffer:* 5 (1W6+2) Stichschaden plus Gift.") as Attack;
	const end = (extra: string) => actionText({ ...a, extra }, "de").split("Stichschaden")[1];
	assert.deepEqual([end(""), end("Das Ziel fällt."), end(", und es fällt."), end("plus Gift.")], [".", ". Das Ziel fällt.", ", und es fällt.", " plus Gift."]);
});
void test("saving throws and reactions", () => {
	const save = "*Rettungswurf auf Weisheit:* SG 12, jede Kreatur in 9 m.\n*Misserfolg:* Das Ziel ist verängstigt.\n*Erfolg:* Halber Schaden.";
	assert.deepEqual(parseAction(save), { kind: "save", ability: 4, dc: 12, target: "jede Kreatur in 9 m.", fail: "Das Ziel ist verängstigt.", success: "Halber Schaden." });
	same(save);
	same("*Dexterity Saving Throw:* DC 13, one creature.\n*Failure:* 7 (2d6) Fire damage.\n*Success:* Half damage.", "en");
	assert.equal((parseAction("*Geschicklichkeitsrettungswurf:* SG 13; ein Ziel.\n*Misserfolg:* Es fällt.") as { ability: number }).ability, 1);
	same("*Auslöser:* Ein Treffer.\n*Antwort:* +2 auf die RK.");
});
void test("everything else stays as it is", () => {
	for (const text of ["", "Der Goblin versteckt sich.", "Treffer oder nicht: egal.", "*Beliebig oft:* Licht", "*Rettungswurf auf Konstitution:* SG 10."]) assert.deepEqual(parseAction(text), { kind: "free", text });
});
void test("suggestions follow the ability scores", () => {
	const s = { ...newSheet(), abilities: [8, 14, 10, 10, 10, 10] };
	const a = newAction("attack", s, "de") as Attack;
	assert.deepEqual([a.bonus, a.damage, (newAction("save", s, "de") as { dc: number }).dc], [1, -1, 12]);
	assert.equal(abilityOf(s, { ...a, dice: "1W6", bonus: 4, damage: 2 }), 1);
	assert.equal(abilityOf(s, { ...a, dice: "1W6", bonus: 9, damage: 2 }), null);
	const texts: Action[] = [{ ...a, dice: "1W6" }];
	assert.equal(actionText(texts[0], "de"), "*Nahkampfangriff:* +1, Reichweite 1,5 m.\n*Treffer:* 2 (1W6-1) Hiebschaden.");
});
void test("a hit in a fight", () => {
	const hit = (text: string) => hitOf(parseAction(`*Nahkampfangriff:* +3, Reichweite 1,5 m.\n*Treffer:* ${text}`) as Attack);
	assert.deepEqual(hit("4 (1W6+1) Hiebschaden."), { damage: [{ dice: "1W6", bonus: 1, type: "Hiebschaden", condition: "" }], effect: "" });
	assert.deepEqual(hit("5 (1W6+2) Stichschaden plus 3 (1W6) nekrotischer Schaden.").damage[1], { dice: "1W6", bonus: 0, type: "nekrotischer Schaden", condition: "" });
	assert.deepEqual(hit("5 (1W6+2) Hiebschaden + 2 (1W4) Hiebschaden beim Vorteil.\n*Treffer BUFF:* 6 (1W8+2) Hiebschaden + 2 (1W4) Hiebschaden."), {
		damage: [{ dice: "1W6", bonus: 2, type: "Hiebschaden", condition: "" }, { dice: "1W4", bonus: 0, type: "Hiebschaden", condition: "beim Vorteil" }],
		effect: "*Treffer BUFF:* 6 (1W8+2) Hiebschaden + 2 (1W4) Hiebschaden.",
	});
	assert.equal(hit("5 (1W8+1) Stichschaden plus 7 (3W4) Giftschaden plus 2 Feuerschaden.").damage.length, 3);
	assert.deepEqual(hit("3 Wuchtschaden. Das Ziel fällt."), { damage: [{ dice: "", bonus: 3, type: "Wuchtschaden", condition: "" }], effect: "Das Ziel fällt." });
	assert.deepEqual(hit("Das Ziel wird gepackt."), { damage: [], effect: "Das Ziel wird gepackt." });
	assert.deepEqual([strike(12, 3, 15), strike(11, 3, 15), strike(1, 30, 15), strike(20, 0, 30), strike(10, 3, null)], ["hit", "miss", "miss", "crit", null]);
	const [d] = hit("7 (2W6-1) Hiebschaden.").damage;
	assert.deepEqual([d.bonus, diceOf(d, true), diceOf(d, false), averageRoll(diceOf(d, true)), averageRoll("")], [-1, "4W6", "2W6", 14, 0]);
	for (let i = 0; i < 50; i++) assert.ok(rollDice("2W4") >= 2 && rollDice("2W4") <= 8);
});
void test("damage after a saving throw", () => {
	const save = (fail: string, success = "") => failureOf(parseAction(`*Rettungswurf auf Geschicklichkeit:* SG 12, alle.\n*Misserfolg:* ${fail}${success && `\n*Erfolg:* ${success}`}`) as SaveAction);
	assert.deepEqual(save("7 (2W6) Feuerschaden.", "Halber Schaden."), { damage: [{ dice: "2W6", bonus: 0, type: "Feuerschaden", condition: "" }], success: 0.5 });
	assert.deepEqual([save("Das Ziel erleidet 9 (2W8) Kälteschaden und ist liegend.").damage[0].dice, save("7 (2W6) Feuerschaden.").success], ["2W8", 0]);
	assert.deepEqual(save("Das Ziel ist 1 Minute verängstigt.").damage, []);
});
void test("what a stat block offers for a fight", () => {
	const sheet = parseSheet("# Merkmale\n## Rudeltaktik\nVorteil.\n# Aktionen\n## Mehrfachangriff\nZwei Angriffe.\n## [[Biss]]\n*Nahkampfangriff:* +3, Reichweite 1,5 m.\n*Treffer:* 4 (1W6+1) Stichschaden.\n## Atem (Aufladung 5–6)\n*Rettungswurf auf Geschicklichkeit:* SG 12, alle.\n*Misserfolg:* 7 (2W6) Feuerschaden.\n## Blick\n*Rettungswurf auf Weisheit:* SG 12, ein Ziel.\n*Misserfolg:* Verängstigt.");
	const { options, multi } = optionsOf(sheet);
	assert.deepEqual([options.map((o) => o.name), multi], [["Biss", "Atem (Aufladung 5–6)"], "Zwei Angriffe."]);
});
