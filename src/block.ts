import { App, Component, MarkdownPostProcessorContext, MarkdownRenderChild, Menu, Notice, setIcon } from "obsidian";
import { clean, cleanName, Encounter, Fighter, freeName, Kind, newFighter, parse, place, rename, serialize, toNumber } from "./encounter";
import { lang, t } from "./i18n";
import { TextModal } from "./modals";
import { writeBlock } from "./notes";
import type MeinysEncounter from "./main";

export type Field = "name" | "init" | "hp" | "ac" | "xp" | "mod" | "level" | `x:${string}`;

/** What has to survive when Obsidian draws the block again, which it does after every change */
class Session {
	undo: string[] = [];
	edit: { name: string; field: Field; value: string } | null = null;
	selected = new Set<string>();
	amount = "";
	/** Whose stat block is shown; undefined: whoever's turn it is, null: none */
	shown: string | null | undefined = undefined;
	stats: { key: string; el: HTMLElement; component: Component } | null = null;
}

const sessions = new Map<string, Session>();
const sessionKey = (path: string, source: string) => `${path}\n${source.trimEnd()}`;

/** A code block that shows a list of fighters and writes changes back into the note */
export abstract class Block extends MarkdownRenderChild {
	protected data: Encounter;
	protected session: Session;
	/** What the note contains, or will contain once everything is written */
	private source: string;
	private queue: Promise<void> = Promise.resolve();

	constructor(protected plugin: MeinysEncounter, el: HTMLElement, source: string, protected ctx: MarkdownPostProcessorContext, private language: string, private kind: Kind) {
		super(el);
		this.source = source;
		this.data = parse(source, kind);
		this.session = sessions.get(sessionKey(ctx.sourcePath, source)) ?? new Session();
		el.addClass("meinys-encounter");
	}

	protected get app(): App { return this.plugin.app; }
	get path() { return this.ctx.sourcePath; }

	onload() { this.render(); }

	protected abstract draw(root: HTMLElement): void;
	/** Returns false if the value can't be used */
	protected abstract enter(f: Fighter, field: Field, value: string): boolean;
	/** What the input starts with */
	protected abstract initial(f: Fighter, field: Field): string;

	protected render() {
		this.containerEl.empty();
		this.draw(this.containerEl);
	}

	protected find(name: string) { return this.data.fighters.find((f) => f.name === name); }

	// ---------- Changing ----------

	/** All changes go through here; an input that is still open is applied first */
	protected change(edit?: (e: Encounter) => void) {
		this.applyInput();
		edit?.(this.data);
		const next = serialize(this.data, lang, this.kind);
		if (next !== this.source.trimEnd()) {
			this.session.undo.push(this.source);
			if (this.session.undo.length > 100) this.session.undo.shift();
			this.save(next);
		}
		this.render();
	}

	protected undo() {
		this.session.edit = null;
		const before = this.session.undo.pop();
		if (before === undefined) return;
		this.data = parse(before, this.kind);
		this.save(before);
		this.render();
	}

	private save(next: string) {
		const before = this.source;
		this.source = next;
		sessions.delete(sessionKey(this.path, before));
		sessions.set(sessionKey(this.path, next), this.session);
		this.queue = this.queue.then(async () => {
			const line = this.ctx.getSectionInfo(this.containerEl)?.lineStart ?? null;
			await writeBlock(this.app, this.path, this.language, line, before, next, this.containerEl);
		}).catch((e) => {
			console.error(e);
			new Notice(t.saveFailed);
			// Show what is really in the note; later changes in the queue fail as well and end up here too
			this.source = before;
			this.data = parse(before, this.kind);
			this.render();
		});
	}

	// ---------- Editing values in place ----------

	private applyInput() {
		const { edit } = this.session;
		if (!edit) return;
		this.session.edit = null;
		const f = this.find(edit.name);
		if (!f || edit.value === this.initial(f, edit.field)) return;
		if (!this.enter(f, edit.field, edit.value.trim())) new Notice(edit.field === "name" ? t.nameError : t.invalid(edit.value));
	}

	protected edit(name: string, field: Field) {
		this.change();
		const f = this.find(name);
		if (!f) return;
		this.session.edit = { name, field, value: this.initial(f, field) };
		this.render();
	}

	/** A value that turns into an input when clicked */
	protected cell(parent: HTMLElement, f: Fighter, field: Field, text: string, label: string, hint = "") {
		const { edit } = this.session;
		if (edit?.name === f.name && edit.field === field) return this.input(parent, edit, label, hint);
		const button = parent.createEl("button", { cls: "me-cell", text: text || "–", attr: { "aria-label": hint ? `${label}: ${hint}` : label } });
		if (!text) button.addClass("me-empty");
		button.dataset.name = f.name;
		button.dataset.field = field;
		button.addEventListener("click", () => this.edit(f.name, field));
		return button;
	}

	private input(parent: HTMLElement, edit: NonNullable<Session["edit"]>, label: string, hint: string) {
		const input = parent.createEl("input", { type: "text", cls: "me-input", value: edit.value, attr: { "aria-label": label, title: hint } });
		if (edit.field === "name" || edit.field.startsWith("x:")) input.addClass("me-wide");
		input.addEventListener("input", () => (edit.value = input.value));
		input.addEventListener("keydown", (e) => {
			e.stopPropagation(); // the editor has its own idea of these keys
			if (e.isComposing) return;
			if (e.key === "Enter") {
				e.preventDefault();
				this.change();
			} else if (e.key === "Escape") {
				e.preventDefault();
				this.session.edit = null;
				this.render();
			} else if (e.key === "Tab") {
				const cells = Array.from(this.containerEl.querySelectorAll<HTMLElement>("button.me-cell[data-name], input.me-input"));
				const next = cells[cells.indexOf(input) + (e.shiftKey ? -1 : 1)];
				if (!next?.dataset.name) return;
				e.preventDefault();
				const { name, field } = next.dataset;
				// Renaming may have changed the name of the row we are going to
				const row = this.data.fighters.findIndex((f) => f.name === name);
				this.change();
				this.edit(this.data.fighters[row]?.name ?? name, field as Field);
			}
		});
		input.addEventListener("blur", () => {
			// Later: a click that caused this must still reach its button, and applies the input itself.
			// If Obsidian has replaced the block meanwhile, the new one goes on with the input.
			window.setTimeout(() => {
				if (input.isConnected && this.session.edit === edit && input.ownerDocument.activeElement !== input) this.change();
			}, 200);
		});
		const focus = () => {
			if (!input.isConnected) return;
			input.focus({ preventScroll: true });
			input.select();
		};
		focus();
		if (input.ownerDocument.activeElement !== input) window.requestAnimationFrame(focus); // the block is attached only now
		return input;
	}

	/** Fields that work the same everywhere */
	protected enterCommon(f: Fighter, field: Field, value: string): boolean {
		if (field === "name") return rename(this.data, f, value);
		if (field.startsWith("x:")) {
			const text = clean(value);
			if (text) f.extra[field.slice(2)] = text;
			else delete f.extra[field.slice(2)];
			return true;
		}
		const n = value ? toNumber(value) : null;
		if (value && n === null) return false;
		if (field === "level" && n !== null && (n < 1 || n > 20)) return false;
		if ((field === "ac" || field === "xp") && n !== null && n < 0) return false;
		f[field as "init" | "ac" | "xp" | "mod" | "level"] = n;
		if (field === "init" && this.data.round) place(this.data, f);
		return true;
	}

	protected initialCommon(f: Fighter, field: Field): string {
		if (field === "name") return f.name;
		if (field.startsWith("x:")) return f.extra[field.slice(2)] ?? "";
		return String(f[field as "init" | "ac" | "xp" | "mod" | "level"] ?? "");
	}

	// ---------- Pieces of the interface ----------

	protected icon(parent: HTMLElement, icon: string, label: string, click: (e: MouseEvent) => void) {
		const button = parent.createEl("button", { cls: "clickable-icon me-icon", attr: { "aria-label": label } });
		setIcon(button, icon);
		button.addEventListener("click", click);
		return button;
	}

	protected button(parent: HTMLElement, text: string, click: () => void, cls = "") {
		const button = parent.createEl("button", { text, cls });
		button.addEventListener("click", click);
		return button;
	}

	protected undoButton(parent: HTMLElement) {
		if (this.session.undo.length) this.icon(parent, "undo-2", t.undo, () => this.undo());
	}

	protected showMenu(e: MouseEvent, fill: (menu: Menu) => void) {
		const menu = new Menu();
		fill(menu);
		// Opened with the keyboard there is no mouse position
		const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
		if (e.detail) menu.showAtMouseEvent(e);
		else menu.showAtPosition({ x: at.left, y: at.bottom });
	}

	protected askName(kind: Kind) {
		new TextModal(this.app, {
			title: kind === "player" ? t.newPlayer : t.newAlly,
			error: t.nameError,
			submit: (value) => {
				const name = cleanName(value);
				if (!name || freeName(this.data.fighters, name, false) !== name) return false;
				const f = newFighter(name, kind);
				this.change((e) => { e.fighters.push(f); });
				this.edit(name, this.data.round ? "init" : this.kind === "enemy" ? "hp" : kind === "player" ? "level" : "ac");
				return true;
			},
		}).open();
	}
}
