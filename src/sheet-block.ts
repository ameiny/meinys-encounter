import { Keymap, MarkdownPostProcessorContext, Notice, setIcon } from "obsidian";
import { Block } from "./block";
import { replaceBlock, signed, toNumber } from "./encounter";
import { lang, number, t } from "./i18n";
import { ActionKind, parseAction, usualKind } from "./actions";
import { EntryModal } from "./entry-modal";
import { explainTerm, markdown } from "./markdown";
import { TextModal } from "./modals";
import { hasBlockId } from "./block-id";
import { changeNote, resolve, term } from "./notes";
import {
	ABILITIES, ALWAYS, BLOCK_ID, calculate, cleanLine, cleanText, completeHp, ENEMY, hasPassive, hitPoints, Info, infoIndex, infoLabel, INFOS, initText, isCr, modifier, parseSheet,
	Section, sectionIndex, SECTIONS, sectionTitle, SENSES, serializeSheet, Sheet, toCallout, toSave,
} from "./sheet";
import type MeinysEncounter from "./main";

/** Opens or closes like Obsidian does with callouts */
function slide(el: HTMLElement, open: boolean): Promise<unknown> {
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
	const { paddingTop, paddingBottom } = getComputedStyle(el);
	// What is below the window doesn't have to move, otherwise long stat blocks would rush past
	const full = { height: `${Math.min(el.offsetHeight, window.innerHeight)}px`, paddingTop, paddingBottom, overflow: "clip" };
	const none = { height: "0px", paddingTop: "0px", paddingBottom: "0px", overflow: "clip" };
	const animation = el.animate(open ? [none, full] : [full, none], { duration: 100, easing: "cubic-bezier(0.02, 0.01, 0.47, 1)", fill: open ? "none" : "forwards" });
	return animation.finished.catch(() => undefined); // cancelled when the element is gone
}

/*
 * Keys of the values: the name of a field, "a:0" ability, "s:0" saving throw, "i:Label" information,
 * "h:0" title and "b:0" introduction of a section, "n:0:1" name and "e:0:1" text of an entry
 */
export class SheetBlock extends Block<Sheet> {
	constructor(plugin: MeinysEncounter, el: HTMLElement, source: string, ctx: MarkdownPostProcessorContext) {
		super(plugin, el, source, ctx, ENEMY);
		el.addClass("me-sheet");
		el.addEventListener("click", (e) => {
			const a = (e.target as HTMLElement).closest("a.internal-link");
			if (!a) return;
			e.preventDefault();
			e.stopPropagation();
			void this.app.workspace.openLinkText(a.getAttribute("data-href") ?? a.getAttribute("href") ?? "", this.path, Keymap.isModEvent(e));
		});
	}

	protected read(source: string) { return parseSheet(source); }
	protected write(data: Sheet) { return serializeSheet(data, lang); }

	protected get labelled() { return true; }

	private get noteName() { return this.path.split("/").pop()?.replace(/\.md$/, "") ?? ""; }

	private info(label: string): Info | undefined {
		const at = infoIndex(label);
		return this.data.infos.find((i) => (at >= 0 ? infoIndex(i.label) === at : i.label === label));
	}

	private place(key: string) {
		const [kind, a, b] = key.split(":");
		const section = this.data.sections[Number(a)] as Section | undefined;
		return { kind, index: Number(a), section, entry: b === undefined ? undefined : section?.entries[Number(b)] };
	}

	// ---------- Values ----------

	protected initialValue(key: string): string | null {
		const s = this.data;
		const v = calculate(s);
		switch (key) {
			case "name": return s.name ?? this.noteName;
			case "type": case "cr": case "ac": case "hp": case "speed": return s[key];
			case "xp": return String(v.xp ?? "");
			case "pb": return signed(v.pb);
			case "init": return s.init ?? signed(v.init);
		}
		if (key.startsWith("i:")) return this.info(key.slice(2))?.text ?? "";
		const { kind, index, section, entry } = this.place(key);
		if (kind === "a") return String(s.abilities[index]);
		if (kind === "s") return signed(v.saves[index]);
		if (kind === "h") return section?.title ?? null;
		if (kind === "b") return section?.intro ?? null;
		return (kind === "n" ? entry?.name : entry?.text) ?? null;
	}

	protected enterValue(key: string, value: string): string | null {
		const s = this.data;
		const line = cleanLine(value);
		const wrong = t.invalid(value);
		if (key === "name") s.name = line && line !== this.noteName ? line : null;
		else if (key === "type" || key === "ac" || key === "speed") s[key] = line;
		else if (key === "cr") {
			if (!isCr(line)) return wrong;
			s.cr = line;
		} else if (key === "hp") {
			if (line && hitPoints(line) === null) return wrong;
			s.hp = completeHp(line);
		} else if (key === "init") {
			if (line && !/[+\-−–]?\d/.test(line)) return wrong;
			s.init = line && line !== signed(modifier(s.abilities[1])) ? line : null;
		} else if (key === "xp" || key === "pb") {
			const n = line ? toNumber(line) : null;
			if (line && (n === null || n < 0)) return wrong;
			s[key] = null;
			if (n !== calculate(s)[key]) s[key] = n;
		} else if (key.startsWith("i:")) {
			this.setInfo(key.slice(2), line);
		} else {
			return this.enterPart(key, value, wrong);
		}
		return null;
	}

	private enterPart(key: string, value: string, wrong: string): string | null {
		const { kind, index, section, entry } = this.place(key);
		const line = cleanLine(value);
		if (kind === "a" || kind === "s") {
			const n = line ? toNumber(line) : null;
			if (kind === "s" ? line && n === null : n === null || n < 1 || n > 99) return wrong;
			if (kind === "a") this.data.abilities[index] = n ?? 10;
			else this.data.saves[index] = toSave(this.data, index, n);
		} else if (kind === "h" && section) {
			if (!line) return wrong;
			section.title = line;
		} else if (kind === "b" && section) {
			section.intro = cleanText(value);
		} else if (kind === "n" && entry) {
			if (!line) return wrong;
			entry.name = line;
		} else if (entry) {
			entry.text = cleanText(value);
		}
		return null;
	}

	private setInfo(label: string, text: string) {
		const { infos } = this.data;
		const info = this.info(label);
		if (info && text) info.text = text;
		else if (info) infos.splice(infos.indexOf(info), 1);
		else if (text) infos.push({ label, text });
	}

	// ---------- Drawing ----------

	protected draw(root: HTMLElement) {
		const s = this.data;
		const v = calculate(s);
		const { folded } = this;
		const callout = root.createDiv({ cls: "callout is-collapsible", attr: { "data-callout": "statblock" } });
		callout.toggleClass("is-collapsed", folded);
		root.toggleClass("me-folded", folded);
		const title = callout.createDiv("callout-title");
		setIcon(title.createDiv("callout-icon"), "swords");
		if (this.session.edit?.key === "name") this.value(title, "name", t.name, { wide: true });
		else title.createDiv({ cls: "callout-title-inner", text: s.name ?? this.noteName });
		const fold = title.createEl("button", { cls: "clickable-icon me-fold", attr: { "aria-label": folded ? t.unfold : t.fold, "aria-expanded": String(!folded) } });
		setIcon(fold, "chevron-down");
		// Like other callouts: the whole title folds, apart from the buttons
		title.addEventListener("click", (e) => {
			const target = e.target as HTMLElement;
			if (target.closest("input, .me-right")) return;
			this.fold(!this.folded);
		});
		const right = title.createDiv("me-right");
		this.undoButtons(right);
		this.icon(right, "plus", t.add, (e) => this.addMenu(e));
		this.icon(right, "more-vertical", t.menu, (e) => this.sheetMenu(e));
		if (folded) return;

		const body = callout.createDiv("callout-content");
		const type = body.createDiv("me-line me-type");
		this.value(type, "type", t.type, this.plain(s.type, { empty: t.type }));

		const cr = this.line(body, t.cr);
		this.value(cr, "cr", t.cr, { text: s.cr, example: "1/4" }).addClass("me-tight");
		cr.appendText("\u00a0(");
		this.value(cr, "xp", t.xp, { text: v.xp === null ? "" : number(v.xp), hint: t.xpHint }).addClass("me-tight");
		cr.appendText("\u00a0");
		this.term(cr, t.xp);
		cr.appendText(";\u00a0");
		this.value(cr, "pb", t.pb, { text: signed(v.pb), hint: t.pbHint }).addClass("me-tight");
		cr.appendText("\u00a0");
		this.term(cr, t.pb);
		cr.appendText(")");
		this.value(this.line(body, t.ac), "ac", t.ac, this.plain(s.ac, { example: t.acExample }));
		this.value(this.line(body, t.hp), "hp", t.hp, this.plain(completeHp(s.hp), { hint: t.hpSheetHint, example: t.hpExample }));
		this.value(this.line(body, t.speed), "speed", t.speed, this.plain(s.speed, { example: t.speedExample }));
		this.value(this.line(body, t.initiative), "init", t.initiative, { text: initText(s), hint: t.initiativeHint });

		this.drawAbilities(body);

		const labels = [...INFOS[lang].slice(0, ALWAYS), ...s.infos.map((i) => infoLabel(i.label, lang)).filter((l) => infoIndex(l) < 0 || infoIndex(l) >= ALWAYS)];
		for (const label of labels) {
			const row = this.line(body, label);
			const text = this.info(label)?.text ?? "";
			const passive = infoIndex(label) === SENSES && !hasPassive(text);
			this.value(row, `i:${label}`, label, { wide: true, ...(text ? { fill: (el) => markdown(this.app, text, this.path, el) } : {}) });
			if (passive) {
				const auto = row.createSpan("me-auto");
				if (text) auto.appendText(",\u00a0");
				this.term(auto, t.passive);
				auto.appendText(`\u00a0${v.perception}`);
			}
		}
		for (const text of s.rest) markdown(this.app, text, this.path, body.createDiv());

		s.sections.forEach((section, i) => this.drawSection(body, section, i));
	}

	/** Text that flows like the rest of the line, which a button doesn't */
	private plain(text: string, options: { empty?: string; hint?: string; example?: string }) {
		return { ...options, wide: true, ...(text ? { fill: (el: HTMLElement) => el.setText(text) } : {}) };
	}

	private get folded() { return this.session.folded ?? this.data.folded; }

	private fold(folded: boolean) {
		this.change();
		this.session.folded = folded;
		this.keepSession();
		if (!folded) this.render();
		const callout = this.containerEl.querySelector<HTMLElement>(".callout");
		const content = callout?.querySelector<HTMLElement>(".callout-content");
		if (!callout || !content) {
			this.render();
			return;
		}
		// The arrow turns from its previous position
		callout.toggleClass("is-collapsed", !folded);
		void callout.offsetHeight;
		callout.toggleClass("is-collapsed", folded);
		this.containerEl.toggleClass("me-folded", folded);
		const sliding = slide(content, !folded);
		if (!folded) return;
		void sliding.then(() => {
			if (content.isConnected) this.render();
		});
	}

	protected editValue(key: string) {
		if (key !== "name") this.session.folded = false;
		super.editValue(key);
	}

	/** A name that leads to the note about it, if there is one */
	private term(parent: HTMLElement, word: string) {
		const linked = resolve(this.app, word, this.path) !== null;
		const el = linked ? parent.createEl("a", { cls: "internal-link", text: word, href: word, attr: { "data-href": word } }) : parent.createSpan({ text: word });
		explainTerm(el);
	}

	private line(parent: HTMLElement, label: string) {
		const row = parent.createDiv("me-line");
		const name = row.createSpan("me-label");
		this.term(name, label);
		name.appendText(":");
		return row;
	}

	private drawAbilities(body: HTMLElement) {
		const s = this.data;
		const { mods, saves } = calculate(s);
		const table = body.createDiv("me-table").createEl("table");
		const head = table.createTHead().insertRow();
		head.createEl("th");
		for (const name of ABILITIES[lang]) explainTerm(head.createEl("th").createSpan({ text: name }));
		const rows = table.createTBody();
		const row = (label: string, draw: (td: HTMLElement, i: number) => void) => {
			const tr = rows.insertRow();
			this.term(tr.insertCell(), label);
			mods.forEach((_, i) => draw(tr.insertCell(), i));
		};
		row(t.score, (td, i) => this.value(td, `a:${i}`, ABILITIES[lang][i], { text: String(s.abilities[i]) }));
		row("MOD", (td, i) => td.setText(signed(mods[i])));
		row(t.save, (td, i) => {
			this.value(td, `s:${i}`, `${t.save} ${ABILITIES[lang][i]}`, { text: signed(saves[i]), hint: t.saveHint });
			if (this.session.edit?.key === `s:${i}`) return;
			td.addClass("me-with-dot");
			const on = s.saves[i] === "proficient";
			const dot = td.createEl("button", { cls: "me-proficient", attr: { "aria-label": t.proficient, "aria-pressed": String(on) } });
			dot.addEventListener("click", () => this.change((data) => (data.saves[i] = on ? null : "proficient")));
		});
	}

	private drawSection(body: HTMLElement, section: Section, i: number) {
		body.createEl("hr");
		const head = body.createEl("h4");
		if (sectionIndex(section.title) >= 0) head.createSpan({ text: sectionTitle(section.title, lang) });
		else this.value(head, `h:${i}`, t.name, { text: section.title, wide: true });
		this.icon(head, "plus", t.addToSection, () => this.newEntry(usualKind(sectionIndex(section.title)), (s) => s.sections[i]));
		this.icon(head, "more-vertical", t.menu, (e) => this.sectionMenu(e, i));
		const { edit } = this.session;
		if (section.intro || edit?.key === `b:${i}`) {
			this.value(body, `b:${i}`, t.intro, { long: true, fill: (el) => markdown(this.app, section.intro, this.path, el) });
		}
		section.entries.forEach((entry, j) => {
			const box = body.createDiv("me-entry");
			const top = box.createDiv("me-entry-head");
			this.value(top, `n:${i}:${j}`, t.entryName, { wide: true, fill: (el) => markdown(this.app, `${entry.name}:`, this.path, el) });
			this.icon(top, "more-vertical", t.menu, (e) => this.entryMenu(e, i, j));
			const quote = box.createEl("blockquote");
			this.value(quote, `e:${i}:${j}`, t.entryText, { long: true, empty: t.entryText,
				...(entry.text ? { fill: (el) => markdown(this.app, entry.text, this.path, el) } : {}),
				...(entry.text && parseAction(entry.text).kind === "free" ? {} : { open: () => this.openEntry(i, j) }),
			});
		});
	}

	// ---------- Actions ----------

	/** Creates the section if necessary, in its usual place */
	private addEntry(kind: number) {
		this.newEntry(usualKind(kind), (s) => {
			const found = s.sections.find((x) => sectionIndex(x.title) === kind);
			if (found) return found;
			const section: Section = { title: SECTIONS[lang][kind], intro: "", entries: [] };
			const at = s.sections.findIndex((x) => sectionIndex(x.title) > kind);
			s.sections.splice(at < 0 ? s.sections.length : at, 0, section);
			return section;
		});
	}

	/** Asks for the entry first, so that nothing is left behind if it is cancelled */
	private newEntry(kind: ActionKind, section: (s: Sheet) => Section) {
		this.change();
		new EntryModal(this.app, this.data, this.path, null, kind, (entry) => {
			this.session.folded = false;
			this.change((s) => { section(s).entries.push(entry); });
		}).open();
	}

	private openEntry(section: number, at: number) {
		this.change();
		const entry = this.data.sections[section]?.entries[at];
		if (!entry) return;
		new EntryModal(this.app, this.data, this.path, entry, usualKind(sectionIndex(this.data.sections[section].title)), (next) => {
			this.change((s) => { s.sections[section].entries[at] = next; });
		}).open();
	}

	private askName(title: string, taken: (name: string) => boolean, submit: (name: string) => void) {
		new TextModal(this.app, {
			title,
			error: t.fieldError,
			submit: (value) => {
				const name = cleanLine(value);
				if (!name || name.includes(":") || taken(name)) return false;
				submit(name);
				return true;
			},
		}).open();
	}

	private addInfo(label: string) {
		this.change((s) => { s.infos.push({ label, text: "" }); });
		this.editValue(`i:${label}`);
	}

	private addMenu(event: MouseEvent) {
		const icons = ["sparkles", "sword", "zap", "shield", "crown"];
		this.showMenu(event, (menu) => {
			t.entries.forEach((title, kind) => menu.addItem((i) => i.setTitle(title).setIcon(icons[kind]).onClick(() => this.addEntry(kind))));
			menu.addSeparator();
			for (const label of INFOS[lang].slice(ALWAYS)) {
				if (!this.info(label)) menu.addItem((i) => i.setTitle(label).setIcon("tag").onClick(() => this.addInfo(label)));
			}
			menu.addItem((i) => i.setTitle(t.ownField).setIcon("text-cursor-input").onClick(() => {
				const reserved = (name: string) => this.info(name) !== undefined || parseSheet(`${name}: 1`).infos.length === 0;
				this.askName(t.ownField, reserved, (name) => this.addInfo(name));
			}));
			menu.addItem((i) => i.setTitle(t.ownSection).setIcon("heading").onClick(() => {
				this.askName(t.ownSection, () => false, (title) => {
					this.newEntry("free", (s) => {
						const section: Section = { title, intro: "", entries: [] };
						s.sections.push(section);
						return section;
					});
				});
			}));
		});
	}

	private sheetMenu(event: MouseEvent) {
		this.showMenu(event, (menu) => {
			menu.addItem((i) => i.setTitle(t.rename).setIcon("pencil").onClick(() => this.editValue("name")));
			menu.addItem((i) => i.setTitle(t.foldedDefault).setIcon("chevrons-down-up").setChecked(this.data.folded).onClick(() => {
				const folded = !this.data.folded;
				this.change((s) => { s.folded = folded; });
				this.fold(folded);
			}));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.toCallout).setIcon("quote").onClick(() => void this.toCallout()));
		});
	}

	private sectionMenu(event: MouseEvent, at: number) {
		this.showMenu(event, (menu) => {
			if (!this.data.sections[at].intro) menu.addItem((i) => i.setTitle(t.intro).setIcon("text").onClick(() => this.editValue(`b:${at}`)));
			this.orderItems(menu, at, () => this.data.sections);
		});
	}

	private entryMenu(event: MouseEvent, section: number, at: number) {
		this.showMenu(event, (menu) => {
			menu.addItem((i) => i.setTitle(t.editInForm).setIcon("list").onClick(() => this.openEntry(section, at)));
			menu.addItem((i) => i.setTitle(t.editAsText).setIcon("text-cursor").onClick(() => this.editValue(`e:${section}:${at}`)));
			menu.addSeparator();
			this.orderItems(menu, at, () => this.data.sections[section].entries, () => {
				// The buttons create the section again when it is needed
				const { entries, intro } = this.data.sections[section];
				if (!entries.length && !intro) this.data.sections.splice(section, 1);
			});
		});
	}

	private orderItems<T>(menu: Parameters<Parameters<SheetBlock["showMenu"]>[1]>[0], at: number, list: () => T[], removed?: () => void) {
		const swap = (by: number) => () => this.change(() => {
			const items = list();
			[items[at], items[at + by]] = [items[at + by], items[at]];
		});
		if (at > 0) menu.addItem((i) => i.setTitle(t.moveUp).setIcon("arrow-up").onClick(swap(-1)));
		if (at < list().length - 1) menu.addItem((i) => i.setTitle(t.moveDown).setIcon("arrow-down").onClick(swap(1)));
		menu.addSeparator();
		menu.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(() => this.change(() => {
			list().splice(at, 1);
			removed?.();
		})));
	}

	private async toCallout() {
		this.change();
		await this.written();
		const line = this.ctx.getSectionInfo(this.containerEl)?.lineStart ?? null;
		const callout = toCallout(this.data, this.noteName, lang, term(this.app, this.path), this.data.folded ? "-" : "+");
		try {
			await changeNote(this.app, this.path, (text) => {
				// From here on the id must be in the note for embeds to work
				const id = hasBlockId(text) ? "" : `\n>\n> ^${BLOCK_ID}`;
				return replaceBlock(text, ENEMY, line, this.write(this.data), callout + id, true);
			}, this.containerEl);
		} catch (e) {
			console.error(e);
			new Notice(t.saveFailed);
		}
	}
}
