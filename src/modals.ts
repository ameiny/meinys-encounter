import { App, Component, MarkdownRenderer, Modal, prepareFuzzySearch, SearchResult, SuggestModal, TextComponent, TFile } from "obsidian";
import { clean, cleanName, Fighter, isDown, signed, toNumber, totalXp, typeOf } from "./encounter";
import { CONDITIONS, number, t } from "./i18n";
import type { Note } from "./notes";

export class ConfirmModal extends Modal {
	constructor(app: App, private title: string, private text: string, private button: string, private confirm: () => void) { super(app); }

	onOpen() {
		this.titleEl.setText(this.title);
		this.contentEl.createEl("p", { text: this.text });
		const row = this.contentEl.createDiv("modal-button-container");
		row.createEl("button", { text: this.button, cls: "mod-warning" }).addEventListener("click", () => {
			this.close();
			this.confirm();
		});
		row.createEl("button", { text: t.cancel }).addEventListener("click", () => this.close());
	}
}

/** Shows the new stat block before the old one is replaced */
export class ConvertModal extends Modal {
	private component = new Component();

	constructor(app: App, private markdown: string, private path: string, private missing: string[], private confirm: () => void) { super(app); }

	onOpen() {
		this.component.load();
		this.titleEl.setText(t.convertTitle);
		this.contentEl.createEl("p", { cls: "me-muted", text: t.convertHint });
		if (this.missing.length) this.contentEl.createEl("p", { cls: "me-error", text: t.convertLost(this.missing.join(", ")) });
		void MarkdownRenderer.render(this.app, this.markdown, this.contentEl.createDiv("me-preview markdown-rendered"), this.path, this.component);
		const row = this.contentEl.createDiv("modal-button-container");
		row.createEl("button", { text: t.convertButton, cls: "mod-cta" }).addEventListener("click", () => {
			this.close();
			this.confirm();
		});
		row.createEl("button", { text: t.cancel }).addEventListener("click", () => this.close());
	}

	onClose() { this.component.unload(); }
}

/** Asks for a single line of text. `submit` returns false if it can't be used. */
export class TextModal extends Modal {
	constructor(app: App, private options: { title: string; value?: string; error: string; submit: (value: string) => boolean }) { super(app); }

	onOpen() {
		const { title, value, error, submit } = this.options;
		this.modalEl.addClass("me-small-modal");
		this.titleEl.setText(title);
		const text = new TextComponent(this.contentEl).setValue(value ?? "");
		const message = this.contentEl.createDiv({ cls: "me-error", attr: { role: "alert" } });
		const done = () => {
			if (submit(text.getValue().trim())) this.close();
			else message.setText(error);
		};
		text.onChange(() => message.empty());
		text.inputEl.setAttribute("aria-label", title);
		onEnter(text.inputEl, done);
		window.setTimeout(() => text.inputEl.select());
		this.contentEl.createDiv("modal-button-container").createEl("button", { text: t.ok, cls: "mod-cta" }).addEventListener("click", done);
	}
}

function onEnter(el: HTMLElement, done: () => void) {
	el.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		done();
	});
}

const numberInput = (parent: HTMLElement, label: string, value = "") =>
	parent.createEl("input", { type: "text", cls: "me-number", value, attr: { inputmode: "numeric", "aria-label": label } });

/** Asks for the dice: once per type of enemy, and the result of everyone else */
export class InitiativeModal extends Modal {
	constructor(app: App, private fighters: Fighter[], private button: string, private submit: (init: Map<string, number>) => void) { super(app); }

	onOpen() {
		this.modalEl.addClass("me-initiative");
		this.titleEl.setText(t.initiative);
		this.contentEl.createEl("p", { cls: "me-muted", text: t.rollHint });
		const rows: { names: string[]; value: () => number | null | undefined }[] = [];
		const table = this.contentEl.createDiv("me-rolls");

		const types = new Map<string, Fighter[]>();
		for (const f of this.fighters) if (f.kind === "enemy") types.set(typeOf(f), [...(types.get(typeOf(f)) ?? []), f]);
		for (const f of this.fighters) {
			if (f.kind === "enemy") continue;
			const row = table.createDiv("me-roll");
			row.createDiv({ cls: "me-roll-name", text: f.name });
			const input = numberInput(row, `${f.name}: ${t.total}`);
			input.placeholder = t.total;
			rows.push({ names: [f.name], value: () => (input.value.trim() ? toNumber(input.value) ?? undefined : null) });
		}
		for (const [type, same] of types) {
			const row = table.createDiv("me-roll");
			row.createDiv({ cls: "me-roll-name", text: same.length > 1 ? `${type} (${same.length}×)` : same[0].name });
			const die = numberInput(row, `${type}: ${t.d20}`);
			die.placeholder = t.d20;
			const mod = numberInput(row, `${type}: ${t.modifier}`, signed(same[0].mod ?? 0));
			mod.addClass("me-mod");
			const total = row.createDiv("me-roll-total");
			const value = () => {
				if (!die.value.trim()) return null;
				const d = toNumber(die.value);
				const m = mod.value.trim() ? toNumber(mod.value) : 0;
				return d === null || m === null || d < 1 || d > 20 ? undefined : d + m;
			};
			const show = () => total.setText(`= ${value() ?? "–"}`);
			die.addEventListener("input", show);
			mod.addEventListener("input", show);
			show();
			rows.push({ names: same.map((f) => f.name), value });
		}

		const message = this.contentEl.createDiv({ cls: "me-error", attr: { role: "alert" } });
		const done = () => {
			const init = new Map<string, number>();
			for (const { names, value } of rows) {
				const n = value();
				if (n === undefined) return void message.setText(t.rollError);
				if (n !== null) for (const name of names) init.set(name, n);
			}
			this.close();
			this.submit(init);
		};
		// Enter goes to the next field, and starts from the last one
		const inputs = Array.from(table.querySelectorAll<HTMLInputElement>("input:not(.me-mod)"));
		inputs.forEach((input, i) => onEnter(input, () => (inputs[i + 1] ? inputs[i + 1].focus() : done())));
		table.addEventListener("input", () => message.empty());
		window.setTimeout(() => inputs[0]?.focus());
		this.contentEl.createDiv("modal-button-container").createEl("button", { text: this.button, cls: "mod-cta" }).addEventListener("click", done);
	}
}

export interface Outcome { total: number; share: number; receivers: string[] }

export class FinishModal extends Modal {
	constructor(app: App, private fighters: Fighter[], private party: string | null, private submit: (outcome: Outcome) => void) { super(app); }

	onOpen() {
		this.titleEl.setText(t.endFight);
		const choice = (title: string, list: Fighter[], checked: (f: Fighter) => boolean, extra: (f: Fighter) => string) => {
			const picked = new Set(list.filter(checked));
			if (!list.length) return picked;
			this.contentEl.createDiv({ cls: "me-choice-title", text: title });
			const box = this.contentEl.createDiv("me-choice");
			for (const f of list) {
				const label = box.createEl("label");
				const input = label.createEl("input", { type: "checkbox" });
				input.checked = picked.has(f);
				input.addEventListener("change", () => {
					if (input.checked) picked.add(f);
					else picked.delete(f);
					show();
				});
				label.createSpan({ text: f.name });
				label.createSpan({ cls: "me-muted", text: extra(f) });
			}
			return picked;
		};
		const defeated = choice(t.defeated, this.fighters.filter((f) => f.kind === "enemy"), isDown, (f) => `${number(f.xp ?? 0)} ${t.xp}`);
		const receivers = choice(t.receivers, this.fighters.filter((f) => f.kind !== "enemy"), (f) => f.kind === "player", (f) => (f.kind === "ally" ? t.ally : ""));
		const row = this.contentEl.createEl("label", { cls: "me-bonus" });
		row.createSpan({ text: t.bonus });
		const bonus = numberInput(row, t.bonus);
		bonus.placeholder = "0";
		const sum = this.contentEl.createDiv("me-sum");
		this.contentEl.createEl("p", { cls: "me-muted", text: this.party ? t.partyUpdate(this.party) : t.partyNoUpdate });
		const outcome = (): Outcome | null => {
			const extra = bonus.value.trim() ? toNumber(bonus.value) : 0;
			if (extra === null) return null;
			const total = Math.max(0, totalXp([...defeated]) + extra);
			return { total, share: receivers.size ? Math.floor(total / receivers.size) : 0, receivers: [...receivers].map((f) => f.name) };
		};
		const buttons = this.contentEl.createDiv("modal-button-container");
		const end = buttons.createEl("button", { text: t.endFight, cls: "mod-cta" });
		const show = () => {
			const o = outcome();
			end.disabled = !o;
			sum.setText(!o ? t.invalid(bonus.value) : o.receivers.length ? t.share(number(o.total), number(o.share)) : t.resultNobody(number(o.total)));
		};
		bonus.addEventListener("input", show);
		show();
		end.addEventListener("click", () => {
			const o = outcome();
			if (!o) return;
			this.close();
			this.submit(o);
		});
		buttons.createEl("button", { text: t.cancel }).addEventListener("click", () => this.close());
	}
}

function search<T>(query: string, items: T[], text: (item: T) => string): T[] {
	if (!query) return items;
	const match = prepareFuzzySearch(query);
	return items
		.map((item) => ({ item, result: match(text(item)) }))
		.filter((x): x is { item: T; result: SearchResult } => x.result !== null)
		.sort((a, b) => b.result.score - a.result.score)
		.map((x) => x.item);
}

export interface EnemyChoice { note: Note | null; name: string; count: number }

export class EnemyModal extends SuggestModal<EnemyChoice> {
	constructor(app: App, private notes: Note[], private choose: (choice: EnemyChoice) => void) {
		super(app);
		this.notes.sort((a, b) => a.file.basename.localeCompare(b.file.basename));
		this.limit = 200;
		this.setPlaceholder(t.searchEnemy);
	}

	getSuggestions(query: string): EnemyChoice[] {
		const [, before, middle, after] = /^\s*(?:(\d+)\s*x?\s+)?(.*?)(?:\s+x?(\d+)\s*)?$/i.exec(query) ?? [];
		const count = Math.min(50, Math.max(1, Number(before ?? after ?? 1)));
		const found: EnemyChoice[] = search(middle, this.notes, (n) => n.file.basename).map((note) => ({ note, name: note.file.basename, count }));
		const name = cleanName(middle);
		if (name) found.push({ note: null, name, count });
		return found;
	}

	renderSuggestion({ note, name, count }: EnemyChoice, el: HTMLElement) {
		const times = count > 1 ? `${count}× ` : "";
		el.createDiv({ text: times + (note ? name : t.withoutNote(name)) });
		if (!note) return;
		const { cr, hp, ac, xp } = note.stats;
		const values = [cr && `${t.cr} ${cr}`, `${t.hp} ${hp ?? "–"}`, `${t.ac} ${ac ?? "–"}`, xp !== null && `${number(xp)} ${t.xp}`, note.file.parent?.name];
		el.createEl("small", { cls: "me-muted", text: values.filter(Boolean).join(" · ") });
	}

	onChooseSuggestion(choice: EnemyChoice) { this.choose(choice); }
}

/** null stands for a new party */
export class PartyModal extends SuggestModal<TFile | null> {
	constructor(app: App, private files: TFile[], private choose: (file: TFile | null) => void) {
		super(app);
		this.setPlaceholder(t.chooseParty);
	}

	getSuggestions(query: string) { return [...search(query, this.files, (f) => f.basename), null]; }

	renderSuggestion(file: TFile | null, el: HTMLElement) {
		el.createDiv({ text: file ? file.basename : t.createParty });
		if (file) el.createEl("small", { cls: "me-muted", text: file.parent?.path ?? "" });
	}

	onChooseSuggestion(file: TFile | null) { this.choose(file); }
}

export class StatusModal extends SuggestModal<string> {
	constructor(app: App, private choose: (status: string) => void) {
		super(app);
		this.setPlaceholder(t.statusHint);
	}

	getSuggestions(query: string) {
		const found = search(query.trim(), CONDITIONS, (c) => c);
		const own = clean(query);
		if (own && !found.some((c) => c.toLowerCase() === own.toLowerCase())) found.push(own);
		return found;
	}

	renderSuggestion(status: string, el: HTMLElement) { el.setText(status); }

	onChooseSuggestion(status: string) { this.choose(status); }
}
