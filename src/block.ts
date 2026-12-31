import { App, Component, MarkdownPostProcessorContext, MarkdownRenderChild, Menu, Notice, setIcon } from "obsidian";
import { t } from "./i18n";
import { writeBlock } from "./notes";
import type MeinysEncounter from "./main";

/** What has to survive when Obsidian draws the block again, which it does after every change */
class Session {
	undo: string[] = [];
	redo: string[] = [];
	edit: { key: string; value: string } | null = null;
	selected = new Set<string>();
	/** Whose stat block is shown; undefined: whoever's turn it is, null: none */
	shown: string | null | undefined = undefined;
	/** Undefined: as the note says */
	folded: boolean | undefined = undefined;
	stats: { key: string; el: HTMLElement; component: Component; ready: Promise<void> } | null = null;
	/** Whom everyone has attacked last */
	targets = new Map<string, string[]>();
}

/** For unique ids */
let labels = 0;

const sessions = new Map<string, Session>();
const sessionKey = (path: string, source: string) => `${path}\n${source.trimEnd()}`;

interface ValueOptions {
	text?: string;
	/** Shown instead of a dash if there is no value */
	empty?: string;
	/** What could be entered, shown in the empty input */
	example?: string;
	hint?: string;
	wide?: boolean;
	/** Several lines */
	long?: boolean;
	/** Draws the value, for more than plain text */
	fill?: (el: HTMLElement) => void;
	/** Instead of an input */
	open?: () => void;
}

/** A code block whose values can be edited in place and are written back into the note */
export abstract class Block<Data> extends MarkdownRenderChild {
	protected data: Data;
	protected session: Session;
	/** What the note contains, or will contain once everything is written */
	private source: string;
	private queue: Promise<void> = Promise.resolve();

	constructor(protected plugin: MeinysEncounter, el: HTMLElement, source: string, protected ctx: MarkdownPostProcessorContext, private language: string) {
		super(el);
		this.source = source;
		this.data = this.read(source);
		this.session = sessions.get(sessionKey(ctx.sourcePath, source)) ?? new Session();
		el.addClass("meinys-encounter");
	}

	protected get app(): App { return this.plugin.app; }
	get path() { return this.ctx.sourcePath; }

	onload() { this.render(); }

	protected abstract draw(root: HTMLElement): void;
	/** Also called by the constructor, so these two must not need anything but the arguments */
	protected abstract read(source: string): Data;
	protected abstract write(data: Data): string;
	/** Returns a message if the value can't be used */
	protected abstract enterValue(key: string, value: string): string | null;
	/** What the input starts with; null if there is no such value anymore */
	protected abstract initialValue(key: string): string | null;
	/** Whether names are next to the values anyway, so that tooltips are only needed for hints */
	protected get labelled() { return false; }
	/** Changing one value may change the keys of others */
	protected follow(key: string): () => string { return () => key; }

	protected render() {
		this.containerEl.empty();
		this.draw(this.containerEl);
		this.containerEl.toggleClass("me-with-foot", this.containerEl.lastElementChild?.hasClass("me-foot") ?? false);
	}

	// ---------- Changing ----------

	/** All changes go through here; an input that is still open is applied first */
	protected change(edit?: (data: Data) => void) {
		this.applyInput();
		edit?.(this.data);
		const next = this.write(this.data);
		if (next !== this.source.trimEnd()) {
			this.session.undo.push(this.source);
			if (this.session.undo.length > 100) this.session.undo.shift();
			this.session.redo = [];
			this.save(next);
		}
		this.render();
	}

	/** Keeps the session without a change of the note, for when Obsidian draws the block again */
	protected keepSession() { sessions.set(sessionKey(this.path, this.source), this.session); }

	/** Resolves when all changes are in the note */
	protected written() { return this.queue; }

	/** Undo and redo are the same step in opposite directions */
	private jump(from: string[], to: string[]) {
		this.session.edit = null;
		const target = from.pop();
		if (target === undefined) return;
		to.push(this.source);
		this.data = this.read(target);
		this.save(target);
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
			this.data = this.read(before);
			this.render();
		});
	}

	// ---------- Editing values in place ----------

	private applyInput() {
		const { edit } = this.session;
		if (!edit) return;
		this.session.edit = null;
		const before = this.initialValue(edit.key);
		if (before === null || edit.value === before) return;
		const problem = this.enterValue(edit.key, edit.value.trim());
		if (problem) new Notice(problem);
	}

	protected editValue(key: string) {
		this.change();
		const value = this.initialValue(key);
		if (value === null) return;
		this.session.edit = { key, value };
		this.render();
	}

	/** A value that turns into an input when clicked */
	protected value(parent: HTMLElement, key: string, label: string, options: ValueOptions = {}): HTMLElement {
		const { text = "", empty, hint, fill, open = () => this.editValue(key) } = options;
		const { edit } = this.session;
		if (edit?.key === key) return this.input(parent, edit, label, options);
		// Rendered text may contain links, which a button can't
		const el: HTMLElement = fill ? parent.createDiv({ cls: "me-cell me-rich", attr: { role: "button", tabindex: "0" } }) : parent.createEl("button", { cls: "me-cell", text: text || empty || "–" });
		if (hint || !this.labelled) el.setAttribute("aria-label", hint ? `${label}: ${hint}` : label);
		if (!fill && !text) el.addClass("me-empty");
		el.dataset.key = key;
		el.addEventListener("click", (e) => {
			if (!(e.target as HTMLElement).closest("a")) open();
		});
		if (fill) {
			fill(el);
			el.addEventListener("keydown", (e) => {
				if (e.target !== el || e.key !== "Enter") return;
				e.preventDefault();
				open();
			});
		}
		return el;
	}

	private input(parent: HTMLElement, edit: NonNullable<Session["edit"]>, label: string, { empty, example, wide, long }: ValueOptions) {
		// An aria-label would open a tooltip on top of the next line
		const id = `me-label-${++labels}`;
		parent.addClass("me-editing");
		parent.createSpan({ cls: "me-hidden", text: label, attr: { id } });
		const attr = { "aria-labelledby": id, placeholder: example ?? empty ?? "" };
		// Both work the same here, but the types of their events can't be combined
		const input = (long ? parent.createEl("textarea", { cls: "me-input me-long", attr }) : parent.createEl("input", { type: "text", cls: "me-input", attr })) as HTMLInputElement;
		input.value = edit.value;
		if (wide) input.addClass("me-wide");
		const fit = () => {
			if (long) input.setCssProps({ "--me-lines": String(Math.max(2, input.value.split("\n").length)) });
			if (long && input.isConnected) input.setCssProps({ "--me-height": "auto" });
			if (long && input.isConnected) input.setCssProps({ "--me-height": `${input.scrollHeight}px` });
		};
		input.addEventListener("input", () => {
			edit.value = input.value;
			fit();
		});
		input.addEventListener("keydown", (e) => {
			e.stopPropagation(); // the editor has its own idea of these keys
			if (e.isComposing) return;
			if (e.key === "Enter" && (!long || e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				this.change();
			} else if (e.key === "Escape") {
				e.preventDefault();
				this.session.edit = null;
				this.render();
			} else if (e.key === "Tab") {
				const cells = Array.from(this.containerEl.querySelectorAll<HTMLElement>("[data-key], .me-input"));
				const next = cells[cells.indexOf(input) + (e.shiftKey ? -1 : 1)];
				if (!next?.dataset.key) return;
				e.preventDefault();
				const key = this.follow(next.dataset.key);
				this.change();
				this.editValue(key());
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
			fit();
			input.focus({ preventScroll: true });
			if (!long) input.select();
			else if (input.selectionStart === 0) input.setSelectionRange(input.value.length, input.value.length);
		};
		focus();
		if (input.ownerDocument.activeElement !== input) window.requestAnimationFrame(focus); // the block is attached only now
		return input;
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

	protected undoButtons(parent: HTMLElement) {
		const { undo, redo } = this.session;
		if (!undo.length && !redo.length) return;
		this.icon(parent, "undo-2", t.undo, () => this.jump(undo, redo)).disabled = !undo.length;
		this.icon(parent, "redo-2", t.redo, () => this.jump(redo, undo)).disabled = !redo.length;
	}

	protected showMenu(e: MouseEvent, fill: (menu: Menu) => void) {
		const menu = new Menu();
		fill(menu);
		// Opened with the keyboard there is no mouse position
		const at = ((e.currentTarget ?? e.target) as Element).getBoundingClientRect();
		if (e.detail) menu.showAtMouseEvent(e);
		else menu.showAtPosition({ x: at.left, y: at.bottom });
	}
}
