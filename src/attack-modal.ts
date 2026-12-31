import { App, Component, MarkdownRenderer, Modal, setIcon } from "obsidian";
import { Attack, averageRoll, Damage, diceOf, failureOf, hitOf, Option, rollDice, Strike, strike } from "./actions";
import { changeHp, copy, Fighter, hpText, isDown, Kind, signed, toNumber } from "./encounter";
import { lang, t } from "./i18n";
import { explainTerm } from "./markdown";
import { choice, dieInput, drawBar, KIND_ICONS, onEnter } from "./modals";
import { ABILITIES } from "./sheet";

export interface Assault {
	/** What the attacker can do, and which of it comes first */
	options: Option[]; at: number;
	/** What the stat block says about attacking several times */
	multi: string;
	attacker: string;
	/** Everyone in the fight, as they are right now */
	fighters: () => Fighter[];
	/** Who is chosen when the dialog opens */
	targets: string[];
	/** Chosen on purpose for this, not just the last ones */
	picked: boolean;
	path: string;
}

/** A row for one kind of damage */
interface Row { damage: Damage; on: boolean; roll: HTMLInputElement | null; name: HTMLElement; total: HTMLElement }

const KINDS: Kind[] = ["player", "ally", "enemy"];
const STRIKES: Strike[] = ["miss", "hit", "crit"];

/** Uses an attack or a saving throw of a stat block: who, does it hit, and how much damage */
export class AttackModal extends Modal {
	private component = new Component();
	private targets: Set<string>;
	private outcome: Strike | null = null;
	private rows: Row[] = [];
	/** Resistance and vulnerability, and who has made the saving throw */
	private shares = new Map<string, number>();
	private saved = new Set<string>();
	private showAll = false;
	private at: number;
	/** How many attacks there have been, this one included */
	private round = 1;
	private die: HTMLInputElement | null = null;
	private inputs: HTMLInputElement[] = [];
	private choosing!: HTMLElement;
	private rolling!: HTMLElement;
	private target!: HTMLElement;
	private sum: HTMLElement | null = null;
	private verdict: HTMLElement | null = null;
	private outcomes: HTMLElement | null = null;
	private effects!: HTMLElement;
	private preview!: HTMLElement;
	private message!: HTMLElement;
	private success = 0;

	constructor(app: App, private assault: Assault, private submit: (targets: string[], amounts: number[]) => void) {
		super(app);
		this.at = assault.at;
		const foes = this.candidates().map((f) => f.name);
		const known = assault.targets.filter((name) => assault.fighters().some((f) => f.name === name && name !== assault.attacker));
		this.targets = new Set(this.several ? known : known.length === 1 ? known : foes.length === 1 ? foes : []);
	}

	private get action() { return this.assault.options[this.at].action; }
	private get several() { return this.action.kind === "save"; }
	private get chosen() { return this.assault.fighters().filter((f) => this.targets.has(f.name)); }

	/** The other side first; the rest only on request */
	private candidates() {
		const { attacker } = this.assault;
		const fighters = this.assault.fighters();
		const enemy = fighters.find((f) => f.name === attacker)?.kind === "enemy";
		const foe = (f: Fighter) => (enemy ? f.kind !== "enemy" : f.kind === "enemy" && !isDown(f));
		return fighters.filter((f) => f.name !== attacker && (this.showAll || foe(f) || this.targets?.has(f.name)));
	}

	onOpen() {
		this.component.load();
		this.modalEl.addClass("me-attack-modal");
		this.build();
		// Whoever is attacked again and again is chosen already
		this.go(this.chosen.length > 0 && (!this.several || this.assault.picked));
	}

	/** Everything from the start, for the current option */
	private build() {
		const { attacker, options, multi, path } = this.assault;
		this.titleEl.setText(`${attacker}: ${this.round > 1 ? t.nthAttack(this.round) : options[this.at].name}`);
		this.contentEl.empty();
		this.outcome = null;
		this.rows = [];
		this.shares.clear();
		this.saved.clear();
		this.die = this.verdict = this.outcomes = this.sum = null;
		if (options.length > 1) {
			choice<number>(this.contentEl, options.map(({ name }, i): [number, string] => [i, name]), this.at, (at) => {
				const several = this.several;
				this.at = at;
				if (several && !this.several && this.targets.size > 1) this.targets.clear();
				this.build();
				this.go(this.targets.size > 0 && !this.several);
			}).addClass("me-options");
		}
		if (multi && this.action.kind === "attack") void MarkdownRenderer.render(this.app, multi, this.contentEl.createDiv("me-muted me-attack-hint me-attack-words"), path, this.component);
		this.choosing = this.contentEl.createDiv("me-attack-step");
		this.rolling = this.contentEl.createDiv("me-attack-step");
		this.drawRolling();
	}

	onClose() { this.component.unload(); }

	/** Either choosing the targets, or rolling */
	private go(rolling: boolean) {
		this.choosing.toggle(!rolling);
		this.rolling.toggle(rolling);
		if (!rolling) {
			this.drawPeople();
			window.setTimeout(() => (this.choosing.querySelector<HTMLElement>("[aria-pressed='true']") ?? this.choosing.querySelector("button"))?.focus({ preventScroll: true }));
			return;
		}
		if (!this.several) {
			this.target.empty();
			this.drawCard(this.target.createDiv("me-target"), this.chosen[0]);
		}
		this.judge();
		this.update();
		window.setTimeout(() => this.inputs[0]?.focus());
	}

	// ---------- Who ----------

	private drawPeople() {
		const el = this.choosing;
		el.empty();
		this.saveText(el);
		el.createDiv({ text: this.several ? t.chooseTargets : t.chooseTarget });
		const list = el.createDiv("me-targets");
		const candidates = this.candidates();
		// Within a group they are in the order of their turns
		const add = (group: HTMLElement, f: Fighter) => {
			const button = group.createEl("button", { cls: "me-target", attr: { "aria-pressed": String(this.targets.has(f.name)) } });
			this.drawCard(button, f);
			button.addEventListener("click", () => {
				if (!this.several) {
					this.targets = new Set([f.name]);
					this.go(true);
					return;
				}
				if (!this.targets.delete(f.name)) this.targets.add(f.name);
				button.setAttribute("aria-pressed", String(this.targets.has(f.name)));
				next.disabled = !this.targets.size;
			});
		};
		for (const kind of KINDS) {
			const same = candidates.filter((f) => f.kind === kind);
			if (!same.length) continue;
			const group = list.createDiv("me-target-group");
			for (const f of same) add(group, f);
		}
		const foot = el.createDiv("modal-button-container");
		const next = createEl("button", { text: t.goOn, cls: "mod-cta" });
		if (this.several) {
			next.disabled = !this.targets.size;
			next.addEventListener("click", () => this.go(true));
			foot.append(next);
		}
		if (candidates.length < this.assault.fighters().filter((f) => f.name !== this.assault.attacker).length) {
			foot.createEl("button", { text: t.others, cls: "me-foot-left" }).addEventListener("click", () => {
				this.showAll = true;
				this.drawPeople();
				this.choosing.querySelector<HTMLElement>(".me-target")?.focus();
			});
		}
	}

	/** Looks like the line in the table */
	private drawCard(card: HTMLElement, f: Fighter) {
		card.dataset.kind = f.kind;
		card.toggleClass("is-down", isDown(f));
		const top = card.createDiv("me-target-top");
		setIcon(top.createSpan("me-target-icon"), KIND_ICONS[f.kind]);
		top.createSpan({ cls: "me-target-name", text: f.name });
		if (f.ac !== null) top.createSpan({ cls: "me-muted", text: `${t.ac} ${f.ac}` });
		if (!f.maxHp) return;
		const hp = card.createDiv("me-target-hp");
		drawBar(hp, f);
		hp.createSpan({ cls: "me-muted", text: hpText(f) });
	}

	private saveText(parent: HTMLElement) {
		const { action } = this;
		if (action.kind === "save") parent.createDiv({ cls: "me-muted", text: `${t.savingThrow}: ${ABILITIES[lang][action.ability]}, ${t.dc} ${action.dc}${action.target ? `, ${action.target}` : ""}` });
	}

	// ---------- Does it hit ----------

	private drawRolling() {
		const { action } = this;
		const { path } = this.assault;
		const el = this.rolling;
		this.saveText(el);
		this.target = el.createDiv("me-attack-target");
		if (action.kind === "attack") this.drawStrike(el.createDiv("me-attack-box"), action);

		const { damage, effect } = action.kind === "attack" ? hitOf(action) : { damage: failureOf(action).damage, effect: "" };
		if (action.kind === "save") this.success = failureOf(action).success;
		this.effects = el.createDiv("me-attack-box");
		if (damage.length) {
			const table = this.effects.createDiv("me-rolls");
			this.head(table, t.damage, t.rolled, t.total);
			for (const d of damage) this.drawDamage(table, d);
			if (damage.length > 1) {
				const row = table.createDiv("me-roll me-roll-sum");
				row.createDiv({ cls: "me-roll-name", text: t.sum });
				this.sum = row.createDiv("me-roll-value");
			}
			if (this.rows.some((r) => r.roll)) this.effects.createDiv({ cls: "me-muted me-attack-hint", text: t.averageHint });
		}
		const words = action.kind === "attack" ? effect : [action.fail && `*${t.fail}:* ${action.fail}`, action.success && `*${t.success}:* ${action.success}`].filter(Boolean).join("\n");
		if (words) void MarkdownRenderer.render(this.app, words, this.effects.createDiv("me-attack-words"), path, this.component);
		if (!damage.length && !words) this.effects.hide();
		if (!this.several && damage.length) {
			choice<number>(this.effects, [[1, t.normal], [0.5, t.half], [2, t.double]], 1, (value) => {
				for (const f of this.assault.fighters()) this.shares.set(f.name, value);
				this.update();
			});
		}
		this.preview = el.createDiv("me-hp-preview");
		this.preview.toggleClass("me-several", this.several);
		this.message = el.createDiv({ cls: "me-error", attr: { role: "alert" } });
		const foot = el.createDiv("modal-button-container");
		foot.createEl("button", { text: t.apply, cls: "mod-cta" }).addEventListener("click", () => this.done());
		if (this.assault.multi && !this.several) foot.createEl("button", { text: t.applyAgain }).addEventListener("click", () => this.done(true));
		foot.createEl("button", { text: this.several ? t.changeTargets : t.changeTarget, cls: "me-foot-left" }).addEventListener("click", () => this.go(false));

		this.inputs = [this.die, ...this.rows.map((r) => r.roll)].filter((i): i is HTMLInputElement => i !== null);
		this.inputs.forEach((input, i) => {
			input.addEventListener("input", () => this.update());
			onEnter(input, () => {
				// After the d20 it only goes on to the damage if there is any
				const next = this.inputs.slice(i + 1).find((other) => !other.disabled);
				if (next && (this.several || (this.outcome && this.outcome !== "miss"))) next.focus();
				else this.done();
			});
		});
	}

	private head(table: HTMLElement, title: string, roll: string, result: string) {
		const head = table.createDiv("me-roll me-roll-head");
		for (const text of [title, roll, t.bonusShort, result]) head.createDiv({ text });
	}

	private drawStrike(box: HTMLElement, action: Attack) {
		const table = box.createDiv("me-rolls");
		this.head(table, t.attack, t.d20, t.total);
		const row = table.createDiv("me-roll");
		this.verdict = row.createDiv("me-roll-name");
		this.die = dieInput(row, `${t.attack}: ${t.d20}`);
		row.createDiv({ cls: "me-roll-value", text: signed(action.bonus ?? 0) });
		const total = row.createDiv({ cls: "me-roll-value", text: "–" });
		this.die.addEventListener("input", () => {
			const n = this.rolled(this.die);
			total.setText(n ? String(n + (action.bonus ?? 0)) : "–");
			this.judge();
		});
		this.outcomes = choice<Strike>(box, [["miss", t.miss], ["hit", t.hit], ["crit", t.crit]], "" as Strike, (value) => {
			this.outcome = value;
			this.update();
		});
	}

	/** undefined: something else than a roll */
	private rolled(input: HTMLInputElement | null): number | null | undefined {
		if (!input?.value.trim()) return null;
		const n = toNumber(input.value);
		return n === null || n < 0 || (input === this.die && (n < 1 || n > 20)) ? undefined : n;
	}

	/** What the d20 says about the target. Can be overruled with the buttons. */
	private judge() {
		const { action } = this;
		const n = this.rolled(this.die);
		if (action.kind !== "attack" || !n) return;
		this.outcome = strike(n, action.bonus ?? 0, this.chosen[0]?.ac ?? null);
	}

	// ---------- How much ----------

	private drawDamage(table: HTMLElement, damage: Damage) {
		const line = table.createDiv("me-roll");
		const row: Row = { damage, on: !damage.condition, roll: null, name: createSpan(), total: createDiv() };
		if (damage.condition) {
			const label = line.createEl("label", "me-roll-name me-roll-option");
			const box = label.createEl("input", { type: "checkbox" });
			box.addEventListener("change", () => {
				row.on = box.checked;
				this.update();
				if (row.on) row.roll?.focus();
			});
			label.append(row.name);
		} else {
			line.createDiv("me-roll-name").append(row.name);
		}
		if (damage.dice) row.roll = dieInput(line, damage.type, () => rollDice(diceOf(damage, this.outcome === "crit")));
		else line.createDiv();
		line.createDiv({ cls: "me-roll-value", text: damage.bonus ? signed(damage.bonus) : "" });
		row.total = line.createDiv("me-roll-value");
		this.rows.push(row);
	}

	private amount({ damage, roll }: Row): number | undefined {
		const n = this.rolled(roll);
		return n === undefined ? undefined : Math.max(0, (n ?? averageRoll(diceOf(damage, this.outcome === "crit"))) + damage.bonus);
	}

	/** undefined if there is something else than numbers */
	private amounts(): number[] | undefined {
		let sum = 0;
		for (const row of this.rows) {
			const n = row.on ? this.amount(row) : 0;
			if (n === undefined) return undefined;
			sum += n;
		}
		// Halved after everything else, first by the saving throw
		return this.chosen.map(({ name }) => Math.floor(Math.floor(sum * (this.saved.has(name) ? this.success : 1)) * (this.shares.get(name) ?? 1)));
	}

	private update() {
		this.message.empty();
		const hits = this.several || this.outcome === "hit" || this.outcome === "crit";
		this.effects.toggleClass("is-off", !hits);
		if (this.outcomes) Array.from(this.outcomes.children).forEach((button, i) => button.setAttribute("aria-pressed", String(STRIKES[i] === this.outcome)));
		if (this.verdict) {
			const ac = this.chosen[0]?.ac ?? null;
			this.verdict.setText(ac === null ? t.noAc : t.against(ac));
		}
		for (const row of this.rows) {
			const { damage, roll } = row;
			const dice = diceOf(damage, this.outcome === "crit");
			row.name.setText(`${damage.type}${dice ? ` (${dice})` : ""}${damage.condition ? ` ${damage.condition}` : ""}`);
			if (roll) {
				roll.placeholder = String(averageRoll(dice));
				roll.disabled = !row.on;
			}
			row.total.setText(row.on ? String(this.amount(row) ?? "–") : "–");
		}
		const all = this.rows.map((row) => (row.on ? this.amount(row) : 0));
		this.sum?.setText(all.includes(undefined) ? "–" : String(all.reduce<number>((sum, n) => sum + (n ?? 0), 0)));
		this.drawPreview(hits);
	}

	private drawPreview(hits: boolean) {
		this.preview.empty();
		if (!this.rows.length) return;
		const all = this.amounts();
		this.chosen.forEach((fighter, i) => {
			if (fighter.hp === null && !this.several) return;
			const after = copy(fighter);
			if (all && hits) changeHp(after, "damage", all[i]);
			const label = this.preview.createSpan({ cls: "me-target-top", attr: { "data-kind": fighter.kind } });
			if (this.several) setIcon(label.createSpan("me-target-icon"), KIND_ICONS[fighter.kind]);
			const text = label.createSpan({ text: this.several ? fighter.name : t.hp });
			if (!this.several) explainTerm(text);
			this.preview.createSpan({ text: hpText(fighter) || "–" });
			setIcon(this.preview.createSpan(), "arrow-right");
			this.preview.createEl("strong", { text: hpText(after) || "–", cls: after.hp === 0 ? "me-error" : "" });
			if (this.several) this.drawShares(fighter.name);
		});
	}

	private drawShares(name: string) {
		const row = this.preview.createDiv("me-segments");
		const button = (text: string, on: boolean, click: () => void) => {
			row.createEl("button", { text, attr: { "aria-label": `${name}: ${text}`, "aria-pressed": String(on) } }).addEventListener("click", () => {
				click();
				this.update();
			});
		};
		const saved = this.saved.has(name);
		button(t.success, saved, () => (saved ? this.saved.delete(name) : this.saved.add(name)));
		for (const [value, text] of [[0.5, t.half], [2, t.double]] as const) {
			const on = this.shares.get(name) === value;
			button(text, on, () => this.shares.set(name, on ? 1 : value));
		}
	}

	/** `again`: straight on with the next attack */
	private done(again = false) {
		const names = this.chosen.map((f) => f.name);
		const all = this.amounts();
		const problem = !names.length ? t.chooseTarget : this.rolled(this.die) === undefined ? t.rollError : !this.several && !this.outcome ? t.outcomeMissing : !all && this.outcome !== "miss" ? t.amountError : "";
		if (problem) {
			this.message.setText(problem);
			return;
		}
		if (!again) this.close();
		this.submit(names, this.outcome === "miss" ? names.map(() => 0) : all ?? []);
		if (!again) return;
		this.round++;
		this.build();
		this.go(true);
	}
}
