import { App, Component, debounce, MarkdownRenderer, Modal } from "obsidian";
import {
	abilityOf, Action, ActionKind, actionText, Attack, DAMAGE_TYPES, dot, newAction, parseAction, Reach, SaveAction, suggestAttack, usualAbility, validDice,
} from "./actions";
import { signed, toNumber } from "./encounter";
import { lang, t } from "./i18n";
import { choice, onEnter } from "./modals";
import { ABILITIES, calculate, cleanLine, cleanText, Entry, Sheet } from "./sheet";

const REACHES: Reach[] = ["melee", "ranged", "both"];

/** Fills in an entry of a stat block. The result is ordinary text in the wording of the rules. */
export class EntryModal extends Modal {
	private component = new Component();
	private kind: ActionKind;
	/** What was entered for each kind, so that nothing is lost when switching between them */
	private actions = new Map<ActionKind, Action>();
	private name: string;
	private fields!: HTMLElement;
	private preview!: HTMLElement;
	private message!: HTMLElement;
	/** Fields that contain something unusable */
	private wrong = new Map<HTMLElement, string>();

	constructor(app: App, private sheet: Sheet, private path: string, private entry: Entry | null, kind: ActionKind, private submit: (entry: Entry) => void) {
		super(app);
		this.name = entry?.name ?? "";
		const action = entry?.text ? parseAction(entry.text) : newAction(kind, sheet, lang);
		this.kind = action.kind;
		this.actions.set(action.kind, action);
	}

	private get action(): Action { return this.actions.get(this.kind) ?? newAction(this.kind, this.sheet, lang); }

	onOpen() {
		this.component.load();
		this.modalEl.addClass("me-entry-modal");
		this.titleEl.setText(this.entry ? t.editEntry : t.newEntry);
		const name = this.text(this.contentEl, t.name, this.name, (value) => (this.name = value), t.entryExample);
		const kinds: [ActionKind, string][] = [["attack", t.attack], ["save", t.savingThrow], ["response", t.reaction], ["free", t.freeText]];
		choice(this.contentEl, kinds, this.kind, (kind) => this.switchTo(kind));
		this.fields = this.contentEl.createDiv("me-fields");
		this.contentEl.createDiv({ cls: "me-field-label", text: t.preview });
		this.preview = this.contentEl.createEl("blockquote", { cls: "me-entry-preview" });
		this.message = this.contentEl.createDiv({ cls: "me-error", attr: { role: "alert" } });
		const foot = this.contentEl.createDiv("modal-button-container");
		foot.createEl("button", { text: t.ok, cls: "mod-cta" }).addEventListener("click", () => this.done());
		foot.createEl("button", { text: t.cancel }).addEventListener("click", () => this.close());
		this.draw();
		window.setTimeout(() => {
			if (this.entry) this.fields.querySelector<HTMLElement>("input, textarea")?.focus();
			else name.focus();
		});
	}

	onClose() { this.component.unload(); }

	private switchTo(kind: ActionKind) {
		const old = this.action;
		const text = actionText(old, lang).trim();
		this.kind = kind;
		if (kind === "free") {
			// What was filled in goes on as text
			if (old.kind !== "free" && this.entry?.text) this.actions.set("free", { kind, text });
		} else if (!this.actions.has(kind)) {
			const next = newAction(kind, this.sheet, lang);
			const read = parseAction(text);
			if (read.kind === kind) this.actions.set(kind, read);
			else {
				if (old.kind === "free" && text) {
					if (next.kind === "attack") next.extra = text;
					else if (next.kind === "save") next.fail = text;
					else if (next.kind === "response") next.response = text;
				}
				this.actions.set(kind, next);
			}
		}
		this.draw();
	}

	private done() {
		const name = cleanLine(this.name).replace(/:$/, "");
		const problem = name ? [...this.wrong.values()][0] ?? this.missing() : t.entryNameError;
		if (problem) {
			this.message.setText(problem);
			return;
		}
		this.close();
		const text = actionText(this.action, lang);
		const before = this.entry?.text ?? "";
		// Without a change the original wording stays
		this.submit({ name, text: text === actionText(parseAction(before), lang) ? before : cleanText(text) });
	}

	private missing(): string | undefined {
		const { action: a } = this;
		if (a.kind === "attack") return !a.range ? t.missing(t.range) : a.dice || a.extra ? undefined : t.damageMissing;
		if (a.kind === "save") return a.fail ? undefined : t.missing(t.fail);
		if (a.kind === "response") return a.response ? undefined : t.missing(t.response);
		return undefined;
	}

	// ---------- Fields ----------

	private field(parent: HTMLElement, label: string) {
		const box = parent.createEl("label", "me-field");
		box.createSpan({ cls: "me-field-label", text: label });
		return box;
	}

	/** `change` returns what is wrong with the value */
	private text(parent: HTMLElement, label: string, value: string, change: (value: string) => unknown, placeholder = "") {
		const input = this.field(parent, label).createEl("input", { type: "text", value, attr: { placeholder } });
		input.addEventListener("input", () => {
			const problem = change(input.value.trim());
			if (typeof problem === "string" && problem.startsWith("!")) this.wrong.set(input, problem.slice(1));
			else this.wrong.delete(input);
			input.toggleClass("is-wrong", this.wrong.has(input));
			this.changed();
		});
		onEnter(input, () => this.done());
		return input;
	}

	private long(parent: HTMLElement, label: string, value: string, change: (value: string) => void, rows = 2, placeholder = "") {
		const area = this.field(parent, label).createEl("textarea", { attr: { rows: String(rows), placeholder } });
		area.value = value;
		area.addEventListener("input", () => {
			change(area.value.trim());
			this.changed();
		});
		area.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || e.isComposing || !(e.ctrlKey || e.metaKey)) return;
			e.preventDefault();
			this.done();
		});
	}

	private select(parent: HTMLElement, label: string, options: [string, string][], value: string, change: (value: string) => void) {
		const select = this.field(parent, label).createEl("select", "dropdown");
		for (const [key, text] of options) select.createEl("option", { value: key, text });
		select.value = value;
		select.addEventListener("change", () => {
			change(select.value);
			this.changed();
		});
		return select;
	}

	private draw() {
		this.fields.empty();
		// The name stays, everything else is new
		for (const el of [...this.wrong.keys()]) if (!el.isConnected) this.wrong.delete(el);
		const { action } = this;
		this.actions.set(this.kind, action);
		if (action.kind === "attack") this.drawAttack(action);
		else if (action.kind === "save") this.drawSave(action);
		else if (action.kind === "response") {
			this.long(this.fields, t.trigger, action.trigger, (v) => (action.trigger = v));
			this.long(this.fields, t.response, action.response, (v) => (action.response = v));
		} else {
			this.long(this.fields, t.entryText, action.text, (v) => (action.text = v), 6);
		}
		this.message.empty();
		// The text takes up its space at once, otherwise the dialog would grow after it has opened
		this.preview.setText(actionText(action, lang).replace(/[*_]/g, "") || "–");
		this.render();
	}

	private drawAttack(a: Attack) {
		const { sheet } = this;
		const { mods } = calculate(sheet);
		choice(this.fields, REACHES.map((reach, i): [Reach, string] => [reach, t.reaches[i]]), a.reach, (reach) => {
			// Goes along with the usual values, but leaves alone what somebody has chosen
			if (a.range === t.ranges[REACHES.indexOf(a.reach)]) a.range = t.ranges[REACHES.indexOf(reach)];
			if (!this.entry && abilityOf(sheet, a) === usualAbility(a.reach)) Object.assign(a, suggestAttack(sheet, usualAbility(reach)));
			a.reach = reach;
			this.draw();
		});
		const top = this.fields.createDiv("me-field-row");
		const bottom = this.fields.createDiv("me-field-row");
		const own = () => String(abilityOf(sheet, a) ?? "");
		const ability = this.select(top, t.ability, [["", t.ownValues], ...ABILITIES[lang].map((name, i): [string, string] => [String(i), `${name} (${signed(mods[i])})`])], own(), (value) => {
			if (!value) return;
			Object.assign(a, suggestAttack(sheet, Number(value)), { hit: null });
			bonus.value = signed(a.bonus ?? 0);
			damage.value = signed(a.damage);
			for (const input of [bonus, damage]) {
				this.wrong.delete(input);
				input.removeClass("is-wrong");
			}
		});
		const bonus = this.text(top, t.toHit, signed(a.bonus ?? 0), (value) => {
			const n = toNumber(value);
			if (n === null) return `!${t.bonusError}`;
			a.bonus = n;
			ability.value = own();
		});
		this.text(top, t.range, a.range, (value) => (a.range = value.replace(/^(Reichweite|reach|range)\s+/i, "")), t.ranges[REACHES.indexOf(a.reach)]);

		this.text(bottom, t.dice, a.dice, (value) => {
			const dice = value.replace(/\s/g, "").replace(/[wd]/i, lang === "de" ? "W" : "d");
			if (!validDice(dice)) return `!${t.diceError}`;
			a.dice = dice;
			a.hit = null;
			ability.value = own();
		}, t.diceExample);
		const damage = this.text(bottom, t.damageBonus, signed(a.damage), (value) => {
			const n = value ? toNumber(value) : 0;
			if (n === null) return `!${t.bonusError}`;
			a.damage = n;
			a.hit = null;
			ability.value = own();
		});
		const types = DAMAGE_TYPES[lang];
		if (!a.type) a.type = types[0];
		this.select(bottom, t.damageType, (types.includes(a.type) ? types : [a.type, ...types]).map((type) => [type, type]), a.type, (value) => (a.type = value));
		this.long(this.fields, t.extra, a.extra, (v) => (a.extra = dot(v)), 2, t.extraExample);
	}

	private drawSave(a: SaveAction) {
		const row = this.fields.createDiv("me-field-row me-save-row");
		this.select(row, t.ability, ABILITIES[lang].map((name, i) => [String(i), name]), String(a.ability), (value) => (a.ability = Number(value)));
		this.text(row, t.dc, String(a.dc ?? ""), (value) => {
			if (!/^\d+$/.test(value)) return `!${t.dcError}`;
			a.dc = Number(value);
		});
		this.text(row, t.target, a.target, (value) => (a.target = value), t.targetExample);
		this.long(this.fields, t.fail, a.fail, (v) => (a.fail = v));
		this.long(this.fields, t.success, a.success, (v) => (a.success = v), 2, t.successExample);
	}

	// ---------- Preview ----------

	private changed() {
		this.message.empty();
		this.later();
	}

	private later = debounce(() => this.render(), 60);

	private render() {
		const text = (this.wrong.size ? "" : actionText(this.action, lang)) || "–";
		const next = createDiv();
		void MarkdownRenderer.render(this.app, text, next, this.path, this.component).then(() => this.preview.replaceChildren(...Array.from(next.childNodes)));
	}
}
