import test from "node:test";
import assert from "node:assert/strict";
import {
	addPlace, freeColor, placeColor, addStatus, assign, budget, concentrationDc, damage, difficulty, Encounter, enterHp, Fighter, firstBlock, freeName, heal, isEnemy, move, newEncounter, newFighter, parse, parseStats,
	canMove, changeHp, changePlace, isRemark, withRemarks, PARTY, place, remove, rename, replaceBlock, reset, serialize, setKind, start, statblock, step, toNumber, totalXp, updateParty, withStats,
} from "./encounter";

const BOSS = `# Goblin-Boss
*(Gegnertyp des [[Goblin]])*

**Gegner:** 1 [[Goblin-Boss]] mit 99 HP (1000 EP)

> [!statblock]- Goblin-Boss
> *Kleines Feenwesen (Goblinoide), chaotisch neutral*
> 
> **[[HG]]:** 1 (200 [[EP]]; +2 [[ÜB]])
> **[[RK]]:** 17 (Kettenhemd, Schild)
> **[[TP]]:** 21 (6W6)
> **[[Bewegung]]:** 9 m
> **[[Initiative]]**: +2 (12)
> 
> ^statblock

---
Text danach
`;

const names = (e: Encounter) => e.fighters.map((f) => f.name);
const fight = (...fighters: Fighter[]) => {
	const e = newEncounter();
	start(e, fighters);
	return e;
};
const enemy = (name: string, init: number, hp = 10) => newFighter(name, "enemy", { init, hp, maxHp: hp });
const player = (name: string, init: number, hp = 10) => newFighter(name, "player", { init, hp, maxHp: hp });

void test("reads a German stat block", () => {
	assert.deepEqual(parseStats(BOSS), { hp: 21, ac: 17, xp: 200, mod: 2, cr: "1" });
});
void test("reads values with other formats", () => {
	assert.deepEqual(parseStats("> [!statblock]\n> **[[HG]]:** 4 (1.100 [[EP]]; +2 [[ÜB]])\n> **[[RK]]:** 16\n> **[[TP]]:** 82 (11W8+33)\n> **[[Initiative]]**: -1 (9)"),
		{ hp: 82, ac: 16, xp: 1100, mod: -1, cr: "4" });
	assert.deepEqual(parseStats("**AC** 15 **Initiative** +2 (12)\n**HP** 10 (3d6)\n**CR** 1/4 (XP 50; PB +2)"), { hp: 10, ac: 15, xp: 50, mod: 2, cr: "1/4" });
	assert.deepEqual(parseStats("---\nrk: 12\ntp: 30\nhg: 1/2\ninitiative: 3\n---\nText"), { hp: 30, ac: 12, xp: 100, mod: 3, cr: "1/2" });
});
void test("overview notes are not enemies", () => {
	assert.equal(isEnemy("| Name | [[HG]] | [[RK]] | [[TP]] |\n|---|---|---|---|\n| [[Goblin-Boss]] | 1 | 17 | 21 |"), false);
});
void test("the callout alone marks an enemy", () => {
	assert.ok(isEnemy("> [!statblock] X\n> **TP:** –"));
	assert.ok(isEnemy(BOSS));
	assert.equal(parseStats("**TP:**\n21 Goblins").hp, null);
});
void test("stat block is cut out and unfolded", () => {
	const s = statblock(BOSS);
	assert.ok(s.startsWith("> [!statblock] Goblin-Boss\n"));
	assert.ok(!s.includes("^statblock") && !s.includes("Text danach"));
});

const RUNNING = `Gruppe: [[Gruppe Phandalver]]
Spalten: Raum
Runde: 2
- ⭐ Varis (Spieler) | Init 22 | TP 30/34+5 | RK 15 | Status: Liegend, Waffe gestohlen | Raum: B11
- Wolf (Begleiter) | Init 12 | TP 16/16 | RK 15
- GK1 [[Goblin-Krieger]] | Init 5 | TP 0/10 | RK 15 | EP 50 | Mod +2 | Raum: B12`;

void test("round trip", () => {
	assert.equal(serialize(parse(RUNNING), "de"), RUNNING);
	const english = serialize(parse(RUNNING), "en");
	assert.ok(english.includes("HP 30/34+5 | AC 15"));
	assert.equal(serialize(parse(english), "de"), RUNNING);
});
void test("reads what the lines say", () => {
	const e = parse(RUNNING);
	assert.equal(e.active, "Varis");
	assert.deepEqual(e.fighters.map((f) => f.kind), ["player", "ally", "enemy"]);
	assert.deepEqual(e.fighters[0].status, ["Liegend", "Waffe gestohlen"]);
	assert.equal(e.fighters[0].tempHp, 5);
	assert.equal(e.fighters[2].link, "Goblin-Krieger");
});
void test("unknown lines and values are kept", () => {
	const source = "Wetter: Regen\n- Oger [[Oger]] | TP 68/68 | Taktik: brüllt";
	assert.equal(serialize(parse(source), "de"), "Spalten: Taktik\n" + source);
	assert.equal(serialize(parse("- A | TP viele"), "de"), "- A | TP viele");
});
void test("links with alias and damage below zero", () => {
	const [f] = parse("- [[Harpyie|Rote Harpyie]] | TP -3/38").fighters;
	assert.deepEqual([f.name, f.link, f.hp], ["Rote Harpyie", "Harpyie|Rote Harpyie", 0]);
});
void test("written by hand: counts become single enemies", () => {
	assert.deepEqual(names(parse("- 1x [[Goblin-Boss]]\n- 3x [[Goblin-Krieger]]\n- 2x [[Harpyie]] | TP 40")), ["Goblin-Boss", "GK1", "GK2", "GK3", "Harpyie 1", "Harpyie 2"]);
	assert.deepEqual(names(parse("- 2x [[Goblin-Krieger]]\n- GK1 [[Goblin-Krieger]]")), ["GK2", "GK3", "GK1"]);
	assert.deepEqual(names(parse("- A\n- A\n- a")).length, new Set(names(parse("- A\n- A\n- a")).map((n) => n.toLowerCase())).size);
});
void test("names", () => {
	const some = [newFighter("GK1", "enemy")];
	assert.equal(freeName(some, "Goblin-Krieger", true), "GK2");
	assert.equal(freeName(some, "Eulenbär", false), "Eulenbär");
	const e = parse(RUNNING);
	assert.equal(rename(e, e.fighters[0], "wolf"), false);
	assert.equal(rename(e, e.fighters[0], "Varis | [[x]]"), true);
	assert.equal(e.active, "Varis x");
});
void test("values of the encounter win over the stat block", () => {
	const stats = parseStats(BOSS);
	const f = withStats(parse("- [[Goblin-Boss]] | TP 30").fighters[0], stats);
	assert.deepEqual([f.hp, f.maxHp, f.ac, f.xp, f.mod], [30, 30, 17, 200, 2]);
});

void test("order: initiative, players first on ties, missing values last", () => {
	const e = fight(enemy("a", 10), newFighter("late", "player"), player("b", 10), enemy("c", 20));
	assert.deepEqual(names(e), ["c", "b", "a", "late"]);
	assert.equal(e.active, "c");
});
void test("turns skip dead enemies, but not players at 0", () => {
	const e = fight(enemy("a", 20), enemy("b", 15), player("c", 10));
	damage(e.fighters[1], 99);
	damage(e.fighters[2], 99);
	step(e, 1);
	assert.equal(e.active, "c");
	step(e, 1);
	assert.deepEqual([e.active, e.round], ["a", 2]);
	step(e, -1);
	assert.deepEqual([e.active, e.round], ["c", 1]);
	step(e, -1);
	step(e, -1);
	assert.deepEqual([e.active, e.round], ["a", 1]);
});
void test("nobody left standing", () => {
	const e = fight(enemy("a", 20, 1));
	damage(e.fighters[0], 5);
	step(e, 1);
	assert.deepEqual([e.active, e.round], ["a", 1]);
	remove(e, e.fighters[0]);
	assert.equal(e.active, null);
});
void test("removing the active fighter passes the turn on", () => {
	const e = fight(enemy("a", 20), enemy("b", 15));
	step(e, 1);
	remove(e, e.fighters[1]);
	assert.deepEqual([names(e), e.active, e.round], [["a"], "a", 2]);
});
void test("reinforcements are sorted in, order by hand stays", () => {
	const e = fight(enemy("a", 10), enemy("b", 10), enemy("c", 5));
	move(e, e.fighters[1], -1);
	assert.deepEqual(names(e), ["b", "a", "c"]);
	place(e, enemy("d", 7));
	assert.deepEqual(names(e), ["b", "a", "d", "c"]);
});

void test("hit points", () => {
	const f = newFighter("x", "player", { hp: 20, maxHp: 30, tempHp: 5 });
	assert.equal(enterHp(f, "-7"), 7);
	assert.deepEqual([f.hp, f.tempHp], [18, 0]);
	enterHp(f, "+99");
	assert.equal(f.hp, 30);
	enterHp(f, "12");
	enterHp(f, "t8");
	assert.deepEqual([f.hp, f.tempHp], [12, 8]);
	enterHp(f, "10/40");
	assert.deepEqual([f.hp, f.maxHp], [10, 40]);
	assert.equal(enterHp(f, "abc"), null);
	damage(f, 999);
	assert.equal(f.hp, 0);
	heal(f, 1);
	assert.equal(f.hp, 1);
	assert.equal(enterHp(newFighter("y", "player"), "-5"), null);
});
void test("concentration", () => assert.deepEqual([5, 21, 24, 90].map(concentrationDc), [10, 10, 12, 30]));
void test("status without duplicates", () => {
	const f = newFighter("x", "player");
	addStatus(f, "Liegend, Waffe | gestohlen");
	addStatus(f, "liegend");
	assert.deepEqual(f.status, ["Liegend", "Waffe gestohlen"]);
});
void test("reset", () => {
	const e = parse(RUNNING);
	reset(e, ["Varis", "Wolf"]);
	assert.equal(serialize(e, "de"), "Gruppe: [[Gruppe Phandalver]]\nSpalten: Raum\n- Varis (Spieler) | Raum: B11\n- GK1 [[Goblin-Krieger]] | TP 10/10 | RK 15 | EP 50 | Mod +2 | Raum: B12");
});

void test("numbers", () => assert.deepEqual(["1.100", "1,100", "1.1", "", "−2", "12.500.000"].map(toNumber), [1100, 1100, null, null, -2, 12500000]));
void test("difficulty", () => {
	const party = [4, 4, 4, 4].map((level, i) => newFighter(`p${i}`, "player", { level }));
	const b = budget([...party, newFighter("Wolf", "ally")]);
	assert.deepEqual(b, [1000, 1500, 2000]);
	assert.deepEqual([400, 1000, 1200, 2000, 2001].map((xp) => difficulty(xp, b)), ["low", "low", "moderate", "high", "extreme"]);
	assert.equal(budget([...party, newFighter("x", "player")]), null);
	assert.equal(totalXp([newFighter("a", "enemy", { xp: 50 }), newFighter("b", "player", { xp: 2700 })]), 50);
});
void test("the party gets hit points and XP", () => {
	const party = parse("- Varis | Stufe 4 | TP 34/34 | EP 2700\n- Wolf (Begleiter) | TP 16/16", "player");
	const missing = updateParty(party, parse("- Varis (Spieler) | TP 12/34\n- Wolf (Begleiter) | TP 0/16\n- Gast (Spieler) | TP 5/5\n- G1 | TP 0/7").fighters, 100, new Set(["Varis"]));
	assert.deepEqual(missing, ["Gast"]);
	assert.equal(serialize(party, "de", "player"), "- Varis | Stufe 4 | TP 12/34 | EP 2800\n- Wolf (Begleiter) | TP 0/16");
});

void test("blocks", () => {
	const note = "# A\r\n```encounter-party\r\n- Varis\r\n```\r\n> ```encounter\r\n> - a\r\n> ```\r\n```encounter\r\n- a\r\n```\r\n";
	assert.equal(firstBlock(note, PARTY), "- Varis");
	assert.equal(firstBlock("nichts", PARTY), null);
	assert.equal(replaceBlock(note, "encounter", null, "- a", "- b"), null); // two candidates
	assert.equal(replaceBlock(note, "encounter", 4, "- a", "- b\n- c"), note.replace("> - a", "> - b\r\n> - c"));
	assert.equal(replaceBlock("```encounter\n```", "encounter", 0, "", "- b"), "```encounter\n- b\n```");
	assert.equal(replaceBlock("```encounter\n- x\n```", "encounter", 0, "- a", "- b"), null);
});

void test("damage, healing and temporary hit points from the dialog", () => {
	const f = parse("- A | TP 10/12+3").fighters[0];
	assert.deepEqual([changeHp(f, "damage", 5), f.hp, f.tempHp], [5, 8, 0]);
	assert.deepEqual([changeHp(f, "heal", 9), f.hp], [0, 12]);
	assert.deepEqual([changeHp(f, "temp", 4), f.hp, f.tempHp], [0, 12, 4]);
	changeHp(f, "damage", 99);
	assert.deepEqual([f.hp, f.tempHp], [0, 0]);
});

void test("companions belong to a player", () => {
	const source = "- Varis | TP 34/34\n- Wolf (Begleiter von Varis) | TP 16/16\n- Mosk (Begleiter)";
	const party = parse(source, "player");
	assert.deepEqual(party.fighters.map((f) => [f.name, f.owner]), [["Varis", null], ["Wolf", "Varis"], ["Mosk", null]]);
	assert.equal(serialize(party, "de", "player"), source);
	assert.equal(serialize(parse(serialize(party, "en", "player"), "player"), "de", "player"), source);
	assert.equal(parse("- Wolf (Ally of Sir (Bob))").fighters[0].owner, "Sir (Bob)");
	assert.equal(serialize(parse("- Wolf (Begleiter von Mira)"), "en"), "- Wolf (Companion of Mira)");

	rename(party, party.fighters[0], "Vara");
	assert.equal(party.fighters[1].owner, "Vara");
	assign(party, party.fighters[2], party.fighters[0]);
	assert.deepEqual(party.fighters.map((f) => f.owner), [null, "Vara", "Vara"]);
	setKind(party, party.fighters[2], "player");
	assign(party, party.fighters[1], party.fighters[2]);
	assert.deepEqual(names(party), ["Vara", "Mosk", "Wolf"]);
	remove(party, party.fighters[1]);
	assert.equal(party.fighters[1].owner, null);
});
void test("companions share the initiative of their player", () => {
	const wolf = newFighter("Wolf", "ally", { owner: "varis", init: 3 });
	const e = fight(wolf, player("Ghesh", 15), enemy("G", 15), player("Varis", 15), enemy("H", 9));
	assert.deepEqual(e.fighters.map((f) => [f.name, f.init]), [["Ghesh", 15], ["Varis", 15], ["Wolf", 15], ["G", 15], ["H", 9]]);

	const get = (name: string) => e.fighters.find((f) => f.name === name) as Fighter;
	get("Wolf").init = 8; // changing one changes both
	place(e, get("Wolf"));
	assert.deepEqual([names(e), get("Varis").init], [["Ghesh", "G", "H", "Varis", "Wolf"], 8]);
	assert.equal(canMove(e, get("Varis"), 1), false);
	move(e, get("Varis"), -1);
	assert.deepEqual(names(e), ["Ghesh", "G", "Varis", "Wolf", "H"]);
	move(e, get("Wolf"), -1); // the companion may go first
	assert.deepEqual(names(e), ["Ghesh", "G", "Wolf", "Varis", "H"]);
	assign(e, get("Wolf"), get("Ghesh"));
	assert.deepEqual([names(e), get("Wolf").init], [["Ghesh", "Wolf", "G", "Varis", "H"], 15]);
	e.active = "Ghesh";
	step(e, 1);
	assert.equal(e.active, "Wolf"); // still a turn of its own
});

void test("places", () => {
	const source = "Orte: An Deck, Unter Deck (türkis)\nRunde: 1\n- ⭐ A (Spieler) | Init 5 | Ort: An Deck\n- B | Init 3 | Ort: Unter Deck\n- C";
	const e = parse(source);
	const places = (of: Encounter) => of.places.map((p) => p.name);
	assert.deepEqual([places(e), e.fighters.map((f) => f.place)], [["An Deck", "Unter Deck"], ["An Deck", "Unter Deck", null]]);
	assert.equal(serialize(e, "de"), source);
	assert.equal(serialize(parse(serialize(e, "en")), "de"), source);
	assert.deepEqual(places(parse("Orte: Hof\n- A | Ort: hof\n- B | Ort: Turm: oben")), ["Hof", "Turm: oben"]);
	assert.equal(serialize(parse("- A | Ort: x, y"), "de"), "- A | Ort: x, y"); // can't be used, but isn't lost

	assert.deepEqual([addPlace(e, "an deck"), addPlace(e, " "), addPlace(e, "a, b"), addPlace(e, " Mast ")], [null, null, null, "Mast"]);
	assert.equal(changePlace(e, "An Deck", { name: "Mast", color: null }), false);
	assert.equal(changePlace(e, "An Deck", { name: "an Deck", color: "#a0522d" }), true);
	changePlace(e, "Unter Deck", null);
	assert.deepEqual([places(e), e.fighters.map((f) => f.place)], [["an Deck", "Mast"], ["an Deck", null, null]]);
	assert.ok(serialize(e, "de").startsWith("Orte: an Deck (#a0522d), Mast (grün)\n"));
});
void test("colors of places", () => {
	const e = parse("Places: Hall (upper), Yard (ROT), Hut (#A0522D), Roof (green)");
	assert.deepEqual(e.places, [{ name: "Hall (upper)", color: null }, { name: "Yard", color: "red" }, { name: "Hut", color: "#a0522d" }, { name: "Roof", color: "green" }]);
	assert.equal(serialize(e, "de"), "Orte: Hall (upper), Yard (rot), Hut (#a0522d), Roof (grün)");
	assert.deepEqual([placeColor(e, "Hall (upper)"), freeColor(e)], ["orange", "pink"]);
});
void test("places of the party while planning", () => {
	const party = parse("- Varis | Stufe 4 | TP 30/34\n- Wolf (Begleiter von Varis) | TP 16/16", "player").fighters;
	const e = parse("Orte: Hof\n- varis (Spieler) | Ort: Hof\n- Wolf (Begleiter) | TP 5/5\n- G [[Goblin]]");
	assert.deepEqual(e.fighters.map((f) => isRemark(f, party)), [true, false, false]); // one with values of its own is somebody else
	const [varis, wolf] = withRemarks(e, party);
	assert.deepEqual([varis.name, varis.hp, varis.level, varis.place, wolf.place, wolf.owner], ["Varis", 30, 4, "Hof", null, "Varis"]);

	const running = parse("Orte: Hof\nRunde: 2\n- Varis (Spieler) | TP 3/34 | Ort: Hof\n- G | TP 1/7 | Ort: Hof");
	reset(running, ["Varis"]);
	assert.equal(serialize(running, "de"), "Orte: Hof\n- Varis (Spieler) | Ort: Hof\n- G | TP 7/7 | Ort: Hof");
});

void test("players and companions keep the link to their note", () => {
	const source = "- Balaria [[Balaria]] | Stufe 4 | TP 30/30\n- Fenrir (Begleiter von Balaria) [[Wolf]] | TP 11/11";
	const party = parse(source, "player");
	assert.deepEqual(party.fighters.map((f) => [f.name, f.kind, f.link]), [["Balaria", "player", "Balaria"], ["Fenrir", "ally", "Wolf"]]);
	assert.equal(serialize(party, "de", "player"), source);
	const fight = parse(serialize(party, "de"));
	assert.deepEqual(fight.fighters.map((f) => [f.name, f.kind, f.link]), [["Balaria", "player", "Balaria"], ["Fenrir", "ally", "Wolf"]]);
	updateParty(party, fight.fighters, 50, new Set(["Balaria"]));
	assert.equal(party.fighters[0].link, "Balaria");
});
