import { App, Component, MarkdownRenderer, Modal, prepareFuzzySearch, SearchResult, setIcon, setTooltip, SuggestModal, TextComponent, TFile } from "obsidian";
import {
	changeHp, clean, cleanName, copy, Fighter, HpChange, hpText, isDown, ownerOf, Place, PLACE_COLORS, petsOf, signed, toNumber, totalXp, typeOf,
} from "./encounter";
import { CONDITIONS, number, t } from "./i18n";
import { explainTerm } from "./markdown";
import type { Note } from "./notes";

export class ConfirmModal extends Modal {
	constructor(app: App, private title: string, private text: string, private button: string, private confirm: () => void) { super(app); }

	onOpen() {
		this.modalEl.addClass("me-small-modal");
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

/** Obsidian has no variables for these */
const OWN_COLORS: Record<string, string> = { brown: "rgb(150, 98, 62)", gray: "rgb(142, 142, 142)", white: "rgb(245, 245, 245)" };
export const placeCss = (color: string) => (color.startsWith("#") ? color : OWN_COLORS[color] ?? `var(--color-${color})`);

/** Name and color of a place. `submit` returns false if the name can't be used. */
export class PlaceModal extends Modal {
	constructor(app: App, private title: string, private place: Place, private submit: (place: Place) => boolean, private remove?: () => void) { super(app); }

	onOpen() {
		this.modalEl.addClass("me-small-modal", "me-place-modal");
		this.titleEl.setText(this.title);
		const text = new TextComponent(this.contentEl).setValue(this.place.name).setPlaceholder(t.placeExample);
		text.inputEl.setAttribute("aria-label", t.name);
		const message = this.contentEl.createDiv({ cls: "me-error", attr: { role: "alert" } });
		let color = this.place.color ?? PLACE_COLORS[0];
		// Obsidian would show an aria-label as a tooltip between the colors
		this.contentEl.createSpan({ cls: "me-hidden", text: t.color, attr: { id: "me-place-color" } });
		const row = this.contentEl.createDiv({ cls: "me-colors", attr: { role: "group", "aria-labelledby": "me-place-color" } });
		const buttons = PLACE_COLORS.map((name, i) => {
			const button = row.createEl("button", { attr: { "aria-label": t.colors[i] } });
			button.setCssProps({ "--me-place": placeCss(name) });
			button.addEventListener("click", () => {
				choose(name);
				text.inputEl.focus(); // so that Enter is all that is left to do
			});
			return button;
		});
		// Any other color, with the picker of the system
		const own = row.createEl("label", { cls: "me-own-color", attr: { "aria-label": t.ownColor } });
		setIcon(own.createSpan(), "pipette");
		const picker = own.createEl("input", { type: "color" });
		picker.addEventListener("input", () => choose(picker.value));
		const choose = (value: string) => {
			color = value;
			buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(PLACE_COLORS[i] === color)));
			const custom = color.startsWith("#");
			own.toggleClass("is-chosen", custom);
			if (custom) {
				picker.value = color;
				own.setCssProps({ "--me-place": color });
			}
		};
		choose(color);
		const done = () => {
			if (this.submit({ name: text.getValue().trim(), color })) this.close();
			else message.setText(t.placeError);
		};
		text.onChange(() => message.empty());
		onEnter(text.inputEl, done);
		window.setTimeout(() => text.inputEl.select());
		const foot = this.contentEl.createDiv("modal-button-container");
		if (this.remove) {
			foot.createEl("button", { text: t.remove, cls: "me-remove" }).addEventListener("click", () => {
				this.close();
				this.remove?.();
			});
		}
		foot.createEl("button", { text: t.ok, cls: "mod-cta" }).addEventListener("click", done);
	}
}

export function onEnter(el: HTMLElement, done: () => void) {
	el.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		done();
	});
}

export const KIND_ICONS = { player: "user", ally: "paw-print", enemy: "ghost" };

/** How many hit points are left */
export function drawBar(parent: HTMLElement, { hp, maxHp }: Fighter) {
	if (!maxHp) return;
	const share = (hp ?? maxHp) / maxHp;
	parent.createDiv({ cls: "me-bar", attr: { "data-state": share <= 0.25 ? "low" : share <= 0.5 ? "half" : "good" } })
		.createDiv().setCssProps({ "--me-share": `${share * 100}%` });
}

export const numberInput = (parent: HTMLElement, label: string, value = "") =>
	parent.createEl("input", { type: "text", cls: "me-number", value, attr: { inputmode: "numeric", "aria-label": label } });

/** A field with a die in it, for when there is no time to roll by hand */
export function dieInput(row: HTMLElement, label: string, roll = () => 1 + Math.floor(Math.random() * 20)) {
	const box = row.createDiv("me-die");
	const input = numberInput(box, label);
	const button = box.createEl("button", { cls: "clickable-icon", attr: { tabindex: "-1" } });
	setIcon(button, "dices");
	setTooltip(button, t.roll, { delay: 300 });
	button.addEventListener("pointerdown", (e) => e.preventDefault()); // the focus stays where it is
	button.addEventListener("click", () => {
		input.value = String(roll());
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
	return input;
}

/** Asks for the dice: once per type of enemy, and the result of everyone else */
export class InitiativeModal extends Modal {
	constructor(app: App, private fighters: Fighter[], private button: string, private submit: (init: Map<string, number>) => void) { super(app); }

	onOpen() {
		this.modalEl.addClass("me-initiative");
		this.titleEl.setText(t.initiative);
		this.contentEl.createEl("p", { cls: "me-muted", text: t.rollHint });
		const rows: { names: string[]; value: () => number | null | undefined }[] = [];
		const table = this.contentEl.createDiv("me-rolls");
		const inputs: HTMLInputElement[] = [];
		const head = table.createDiv("me-roll me-roll-head");
		for (const text of ["", t.d20, t.modifierShort, t.total]) explainTerm(head.createDiv().createSpan({ text }));

		const add = (name: string, same: Fighter[]) => {
			const enemy = same[0].kind === "enemy";
			const row = table.createDiv("me-roll");
			row.createDiv({ cls: "me-roll-name", text: enemy && same.length > 1 ? `${name} (${same.length}×)` : same.map((f) => enemy ? name : f.name).join(", ") });
			const die = dieInput(row, `${name}: ${t.d20}`);
			const known = same[0].mod;
			const mod = numberInput(row, `${name}: ${t.modifier}`, known === null ? "" : signed(known));
			mod.placeholder = "+0";
			const total = numberInput(row, `${name}: ${t.total}`);
			const sum = () => {
				if (!die.value.trim()) return null;
				const d = toNumber(die.value);
				const m = mod.value.trim() ? toNumber(mod.value) : 0;
				return d === null || m === null || d < 1 || d > 20 ? undefined : d + m;
			};
			// Players name their result, the die is only a shortcut: whichever is filled in locks the other.
			// Tab goes from result to result, or to the die that was rolled.
			const lock = () => {
				const rolled = enemy || die.value.trim() !== "";
				total.readOnly = rolled;
				total.tabIndex = rolled ? -1 : 0;
				die.readOnly = mod.readOnly = !rolled && total.value.trim() !== "";
				die.tabIndex = mod.tabIndex = rolled ? 0 : -1;
			};
			if (enemy) total.placeholder = "–";
			die.addEventListener("input", () => {
				total.value = String(sum() ?? "");
				lock();
			});
			mod.addEventListener("input", () => { if (die.value.trim()) total.value = String(sum() ?? ""); });
			total.addEventListener("input", lock);
			lock();
			inputs.push(enemy ? die : total);
			rows.push({
				names: same.map((f) => f.name),
				value: () => (die.value.trim() ? sum() : total.value.trim() ? toNumber(total.value) ?? undefined : null),
			});
		};
		const types = new Map<string, Fighter[]>();
		for (const f of this.fighters) {
			if (f.kind === "enemy") types.set(typeOf(f), [...(types.get(typeOf(f)) ?? []), f]);
			// Companions of a player share the player's initiative
			else if (!ownerOf(this.fighters, f)) add(f.name, [f, ...petsOf(this.fighters, f)]);
		}
		types.forEach((same, type) => add(type, same));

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
		inputs.forEach((input, i) => onEnter(input, () => {
			const next = inputs.slice(i + 1).find((other) => !other.readOnly);
			if (next) next.focus();
			else done();
		}));
		table.addEventListener("input", () => message.empty());
		window.setTimeout(() => inputs[0]?.focus());
		this.contentEl.createDiv("modal-button-container").createEl("button", { text: this.button, cls: "mod-cta" }).addEventListener("click", done);
	}
}

/** A row of buttons of which exactly one is chosen */
export function choice<T>(parent: HTMLElement, options: [T, string, string?][], start: T, changed: (value: T) => void) {
	const row = parent.createDiv("me-segments");
	const buttons = options.map(([value, text, icon]) => {
		const button = row.createEl("button", { attr: { "aria-pressed": String(value === start) } });
		if (icon) setIcon(button.createSpan(), icon);
		button.createSpan({ text });
		button.addEventListener("click", () => {
			for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
			changed(value);
		});
		return button;
	});
	return row;
}

/** Damage, healing or temporary hit points for one or several fighters, with a preview of the result */
export class HpModal extends Modal {
	constructor(app: App, private fighters: Fighter[], private submit: (change: HpChange, amounts: number[]) => void) { super(app); }

	onOpen() {
		const { fighters } = this;
		const single = fighters.length === 1;
		this.modalEl.addClass("me-small-modal", "me-hp-modal");
		this.titleEl.setText(single ? fighters[0].name : t.selected(fighters.length));
		let change: HpChange = fighters.every((f) => f.hp === 0 && f.kind !== "enemy") ? "heal" : "damage";
		// Saving throws, resistance and vulnerability differ, so everyone has their own factor
		const shares = fighters.map(() => 1);
		const amounts = () => {
			const n = toNumber(input.value);
			return n === null || n < 0 ? null : shares.map((share) => Math.floor(n * (change === "damage" ? share : 1)));
		};
		const show = () => {
			for (const row of factors) row.toggleVisibility(change === "damage");
			message.empty();
			const all = amounts();
			fighters.forEach((fighter, i) => {
				const after = copy(fighter);
				if (all) changeHp(after, change, all[i]);
				results[i].setText(hpText(after));
				results[i].toggleClass("me-error", after.hp === 0);
			});
		};
		const update = () => {
			show();
			input.focus();
		};
		choice<HpChange>(this.contentEl, [["damage", t.damage, "swords"], ["heal", t.healing, "heart"], ["temp", t.temporary, "shield"]], change, (value) => {
			change = value;
			update();
		});
		const input = numberInput(this.contentEl, t.amount);
		input.placeholder = "0";
		input.addEventListener("input", show);
		const factors: HTMLElement[] = [];
		if (single) {
			factors.push(choice(this.contentEl, [[1, t.normal], [0.5, t.half], [2, t.double]], 1, (value) => {
				shares[0] = value;
				update();
			}));
		}
		const preview = this.contentEl.createDiv("me-hp-preview");
		preview.toggleClass("me-several", !single);
		this.modalEl.toggleClass("me-wide-modal", !single);
		const results = fighters.map((fighter, i) => {
			const label = preview.createSpan({ cls: "me-muted" }).createSpan({ text: single ? t.hp : fighter.name });
			if (single) explainTerm(label);
			preview.createSpan({ text: hpText(fighter) });
			setIcon(preview.createSpan(), "arrow-right");
			const result = preview.createEl("strong");
			if (!single) {
				// Neither of them pressed is normal damage
				const row = preview.createDiv("me-segments");
				const buttons = ([[0.5, t.half], [2, t.double]] as const).map(([value, text]) => {
					const button = row.createEl("button", { text, attr: { "aria-label": `${fighter.name}: ${text}`, "aria-pressed": "false" } });
					button.addEventListener("click", () => {
						const on = shares[i] !== value;
						shares[i] = on ? value : 1;
						for (const other of buttons) other.setAttribute("aria-pressed", String(on && other === button));
						update();
					});
					return button;
				});
				factors.push(row);
			}
			return result;
		});
		const message = this.contentEl.createDiv({ cls: "me-error", attr: { role: "alert" } });
		const done = () => {
			const all = amounts();
			if (!all) {
				message.setText(t.amountError);
				input.focus();
				return;
			}
			this.close();
			this.submit(change, all);
		};
		onEnter(input, done);
		show();
		window.setTimeout(() => input.focus());
		this.contentEl.createDiv("modal-button-container").createEl("button", { text: t.apply, cls: "mod-cta" }).addEventListener("click", done);
	}
}

export interface Outcome { total: number; share: number; receivers: string[] }

export class FinishModal extends Modal {
	constructor(app: App, private fighters: Fighter[], private party: string | null, private submit: (outcome: Outcome) => void) { super(app); }

	onOpen() {
		this.modalEl.addClass("me-finish-modal");
		this.titleEl.setText(t.endFight);
		const lists = this.contentEl.createDiv("me-choices");
		const choice = (title: string, list: Fighter[], checked: (f: Fighter) => boolean, extra: (f: Fighter) => string) => {
			const picked = new Set(list.filter(checked));
			if (!list.length) return picked;
			const box = lists.createDiv("me-choice");
			box.createDiv({ cls: "me-choice-title", text: title });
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

/** Somebody new, or the note about somebody who is there already */
export interface PersonChoice { file: TFile | null; name: string }

/** A name for a player or companion, with the notes that could belong to it */
export class PersonModal extends SuggestModal<PersonChoice> {
	/**
	 * `near`: the folder whose notes are offered first
	 * `free`: whether a name can still be used; without it only notes can be chosen
	 */
	constructor(app: App, private options: { hint: string; query?: string; near: string | null; not: string; free?: (name: string) => boolean; choose: (choice: PersonChoice) => void }) {
		super(app);
		this.limit = 100;
		this.setPlaceholder(options.hint);
	}

	onOpen() {
		void super.onOpen();
		const { query } = this.options;
		if (!query) return;
		this.inputEl.value = query;
		this.inputEl.dispatchEvent(new Event("input"));
		this.inputEl.select();
	}

	getSuggestions(query: string): PersonChoice[] {
		const { near, not, free } = this.options;
		const wanted = query.trim().toLowerCase();
		const isNear = (file: TFile) => near !== null && file.parent?.path === near;
		// Without a name only the notes next to this one, as the whole vault would be too much
		const found = this.app.vault.getMarkdownFiles()
			.filter((f) => f.path !== not && (wanted ? f.basename.toLowerCase().includes(wanted) : isNear(f)) && (!free || free(f.basename)))
			.sort((a, b) => Number(b.basename.toLowerCase() === wanted) - Number(a.basename.toLowerCase() === wanted) || Number(isNear(b)) - Number(isNear(a)) || a.basename.localeCompare(b.basename))
			.map((file): PersonChoice => ({ file, name: file.basename }));
		const name = cleanName(query);
		this.emptyStateText = name && free && !free(name) ? t.nameTaken(name) : wanted ? t.noNote : "";
		if (name && free?.(name)) found.splice(found[0]?.name.toLowerCase().startsWith(wanted) ? 1 : 0, 0, { file: null, name });
		return found;
	}

	renderSuggestion({ file, name }: PersonChoice, el: HTMLElement) {
		el.createDiv({ text: file ? name : t.withoutLink(name) });
		if (file) el.createEl("small", { cls: "me-muted", text: file.parent?.path ?? "" });
	}

	onChooseSuggestion(choice: PersonChoice) { this.options.choose(choice); }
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
		this.modalEl.addClass("me-status-modal");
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
