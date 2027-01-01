import { Component, Keymap, MarkdownPostProcessorContext, MarkdownRenderer, Menu, Notice, setIcon, TFile } from "obsidian";
import {
	addPlace, addStatus, budget, canMove, changePlace, concentrationDc, copy, difficulty, ENCOUNTER, enterHp, Fighter, firstBlock, freeColor, freeName, isColumnName, isDown, isRemark, linkName, move, newFighter, parse, placeColor,
	changeHp, hpText, PARTY, place, remove, reset, serialize, signed, start, statblockCallout, step, toNumber, totalXp, typeOf, updateParty, withRemarks, withStats,
} from "./encounter";
import { optionsOf, plainName } from "./actions";
import { AttackModal } from "./attack-modal";
import { Field, FighterBlock } from "./fighter-block";
import { isConcentration, lang, number, t } from "./i18n";
import { explainTerm } from "./markdown";
import { ConfirmModal, drawBar, EnemyChoice, EnemyModal, FinishModal, HpModal, InitiativeModal, KIND_ICONS, Outcome, PartyModal, placeCss, PlaceModal, StatusModal, TextModal } from "./modals";
import { enemies, load, Note, noteStatblock, parties, peek, readNow, resolve, writeBlock } from "./notes";
import { fromCallout } from "./sheet";
import type MeinysEncounter from "./main";

export class EncounterBlock extends FighterBlock {
	constructor(plugin: MeinysEncounter, el: HTMLElement, source: string, ctx: MarkdownPostProcessorContext) {
		super(plugin, el, source, ctx, ENCOUNTER);
	}

	protected get kind() { return "enemy" as const; }

	private get planning() { return this.data.round === 0; }
	private get finished() { return this.data.result !== null; }
	get running() { return !this.planning && !this.finished; }

	onload() {
		super.onload();
		void this.loadNotes();
		// Changed stat blocks and hit points of the party show up right away
		this.registerEvent(this.app.vault.on("modify", (file) => {
			if (this.links().some((link) => resolve(this.app, link, this.path) === file)) void this.loadNotes();
		}));
		this.plugin.encounters.add(this);
		this.register(() => {
			this.plugin.encounters.delete(this);
			const { session } = this;
			window.setTimeout(() => {
				if (!session.stats || session.stats.el.isConnected) return;
				session.stats.component.unload();
				session.stats = null;
			}, 2000);
		});
	}

	// ---------- Notes this encounter refers to ----------

	private links() {
		const links = [...this.data.fighters, ...(this.planning ? this.guests() : [])].map((f) => f.link).filter((l): l is string => l !== null);
		if (this.data.party) links.push(this.data.party);
		return [...new Set(links)];
	}

	private async loadNotes() {
		const missing = this.links().filter((link) => peek(this.app, link, this.path) === undefined);
		if (!missing.length) return;
		const party = this.party();
		await Promise.all(missing.map((link) => load(this.app, link, this.path)));
		this.render();
		// The members of the party have notes of their own
		if (this.planning && !party && this.party()) await this.loadNotes();
	}

	private note(link: string | null) { return link ? peek(this.app, link, this.path) : null; }
	private full(f: Fighter) { return f.kind === "enemy" ? withStats(f, this.note(f.link)?.stats) : f; }
	private party() { return this.note(this.data.party)?.party ?? null; }
	/** Members of the party that aren't listed in the block, which is everyone until the fight starts */
	private guests() { return this.party()?.fighters ?? []; }

	/** The party in the table while planning, afterwards it is part of the fight */
	private members() { return this.planning ? withRemarks(this.data, this.guests()) : []; }
	/** Everyone who has a line of their own */
	private listed() { return this.planning ? this.data.fighters.filter((f) => !isRemark(f, this.guests())) : this.data.fighters; }
	protected everyone() { return [...this.members(), ...this.listed()]; }

	/** Members of the party get a line as soon as there is something to say about them */
	protected find(name: string) {
		const f = super.find(name);
		const member = f || !this.planning ? undefined : this.guests().find((g) => g.name === name);
		return member ? newFighter(name, member.kind, { owner: member.owner }) : f;
	}
	private keep(f: Fighter) {
		const { data } = this;
		if (!this.planning) return;
		if (!data.fighters.includes(f)) data.fighters.unshift(f);
		if (isRemark(f, this.guests()) && !f.place && !Object.keys(f.extra).length) data.fighters = data.fighters.filter((o) => o !== f);
	}

	protected players() { return [...super.players(), ...(this.planning ? this.guests().filter((f) => f.kind === "player") : [])]; }

	// ---------- Editing values ----------

	protected enter(f: Fighter, field: Field, value: string) {
		if (field !== "hp") {
			const fine = this.enterCommon(f, field, value);
			if (fine) this.keep(f);
			return fine;
		}
		if (this.planning) {
			const n = value ? toNumber(value) : null;
			if (value && (n === null || n < 1)) return false;
			f.hp = f.maxHp = n;
			return true;
		}
		const taken = enterHp(f, value);
		if (taken === null) return !value;
		this.checkConcentration(f, taken);
		return true;
	}

	protected initial(f: Fighter, field: Field) {
		if (field !== "hp") return this.initialCommon(this.planning ? this.full(f) : f, field);
		return this.planning ? String(this.full(f).maxHp ?? "") : "";
	}

	private checkConcentration(f: Fighter, taken: number) {
		if (!f.status.some(isConcentration)) return;
		if (f.hp === 0) {
			f.status = f.status.filter((s) => !isConcentration(s));
			new Notice(t.concentrationLost(f.name));
		} else if (taken > 0) {
			new Notice(t.concentration(f.name, concentrationDc(taken)), 10000);
		}
	}

	// ---------- Drawing ----------

	protected draw(root: HTMLElement) {
		root.toggleClass("me-finished", this.finished);
		const names = new Set(this.everyone().map((f) => f.name));
		for (const name of this.session.selected) if (!names.has(name)) this.session.selected.delete(name);
		if (this.planning) this.drawPlan(root);
		else this.drawFight(root);
		this.drawStats(root);
	}

	private drawPlan(root: HTMLElement) {
		const { data } = this;
		const head = root.createDiv("me-head");
		const party = this.party();
		if (data.party) {
			this.link(head, data.party, "me-title");
			this.icon(head, "users", t.changeParty, () => void this.chooseParty());
		} else {
			this.button(head, t.chooseParty, () => void this.chooseParty());
		}
		const right = head.createDiv("me-right");
		this.undoButtons(right);
		this.icon(right, "more-vertical", t.menu, (e) => this.showMenu(e, (menu) => {
			menu.addItem((i) => i.setTitle(t.newAlly).setIcon("user-plus").onClick(() => this.askName("ally")));
			menu.addItem((i) => i.setTitle(t.addPlace).setIcon("map-pin").onClick(() => this.askPlace()));
			menu.addItem((i) => i.setTitle(t.addColumn).setIcon("columns-3").onClick(() => this.addColumn()));
		}));
		if (data.party && !party && this.note(data.party) !== undefined) root.createDiv({ cls: "me-error", text: t.partyMissing(linkName(data.party)) });
		const listed = this.listed();
		if (this.everyone().length) this.drawTable(root);
		if (!listed.length) root.createDiv({ cls: "me-muted me-none", text: t.noEnemies });
		this.drawSelection(root);

		const foot = root.createDiv("me-foot");
		this.button(foot, t.addEnemy, () => void this.addEnemies());
		const foes = listed.map((f) => this.full(f));
		if (!listed.length) return;
		const summary = foot.createDiv("me-summary");
		const xp = totalXp(foes);
		const players = this.guests().filter((f) => f.kind === "player");
		const total = summary.createSpan({ text: `${number(xp)} ` });
		explainTerm(total.createSpan({ text: t.xp }));
		if (players.length) summary.createSpan({ cls: "me-muted", text: t.perHead(number(Math.floor(xp / players.length))) });
		const limits = budget(players);
		if (limits) {
			const level = difficulty(xp, limits);
			const [a, b, c] = limits.map(number);
			summary.createSpan({ cls: "me-difficulty", text: `${t.difficulty}: ${t[level]}`, attr: { "data-level": level, "aria-label": t.budgetHint(a, b, c) } });
		} else if (players.length) {
			summary.createSpan({ cls: "me-muted", text: t.noLevels });
		}
		this.button(foot, t.startFight, () => void this.startFight(), "mod-cta me-right");
	}

	private drawFight(root: HTMLElement) {
		const { data } = this;
		const head = root.createDiv("me-head me-fight-head");
		if (this.finished) {
			head.createDiv({ cls: "me-title", text: t.finished });
			head.createDiv({ text: data.result ?? "" });
		} else {
			head.createDiv({ cls: "me-title", text: t.round(data.round) });
			head.createDiv({ cls: "me-turn", text: data.active ?? "" });
			const active = data.active ? this.find(data.active) : undefined;
			if (active && this.offers(active)) {
				const button = this.button(head, "", () => this.askAttack(active.name), "me-attack-now");
				setIcon(button.createSpan(), "swords");
				button.createSpan({ text: t.doAttack });
			}
		}
		const right = head.createDiv("me-right");
		if (this.running) {
			this.undoButtons(right);
			this.icon(right, "chevron-left", t.previous, () => this.turn(-1));
			this.button(right, t.next, () => this.turn(1), "mod-cta");
		}
		this.icon(right, "more-vertical", t.menu, (e) => this.showMenu(e, (menu) => {
			if (this.running) {
				menu.addItem((i) => i.setTitle(t.newEnemy).setIcon("swords").onClick(() => void this.addEnemies()));
				menu.addItem((i) => i.setTitle(t.newAlly).setIcon("user-plus").onClick(() => this.askName("ally")));
				menu.addItem((i) => i.setTitle(t.addPlace).setIcon("map-pin").onClick(() => this.askPlace()));
				menu.addItem((i) => i.setTitle(t.addColumn).setIcon("columns-3").onClick(() => this.addColumn()));
				menu.addSeparator();
				menu.addItem((i) => i.setTitle(t.endFight).setIcon("flag").onClick(() => this.finish()));
			}
			menu.addItem((i) => i.setTitle(t.resetFight).setIcon("rotate-ccw").onClick(() => {
				new ConfirmModal(this.app, t.resetFight, t.resetText, t.resetButton, () => {
					this.session.selected.clear();
					this.session.shown = undefined;
					this.change((e) => reset(e, this.guests().map((f) => f.name)));
				}).open();
			}));
		}));
		this.drawTable(root);
		if (this.running) this.drawSelection(root);
	}

	private drawTable(root: HTMLElement) {
		const { data, planning, running } = this;
		const table = root.createDiv("me-scroll").createEl("table", { cls: "me-table me-with-kinds" });
		const titles = table.createTHead().insertRow();
		// "more": in a second line if there is little room
		const title = (text: string, col: string) => explainTerm(titles.createEl("th", { attr: { "data-col": col } }).createSpan({ text }));
		title("", "kind");
		if (!planning) title(t.init, "init");
		title(t.name, "name");
		title(t.hp, "hp");
		title(t.ac, "ac");
		if (planning) {
			title(t.xp, "xp");
			title(t.mod, "more");
		} else {
			title(t.status, "more");
		}
		const titleButton = (text: string, open: (e: MouseEvent) => void) => {
			const button = titles.createEl("th", { cls: "me-with-menu", attr: { "data-col": "more" } }).createEl("button", { cls: "me-cell me-title-menu", text });
			setIcon(button.createSpan(), "chevron-down");
			button.addEventListener("click", open);
		};
		if (data.places.length) {
			if (this.finished) title(t.place, "more");
			else titleButton(t.place, (e) => this.placesMenu(e));
		}
		for (const column of data.columns) {
			if (this.finished) title(column, "more");
			else {
				titleButton(column, (e) => this.showMenu(e, (menu) => {
					menu.addItem((i) => i.setTitle(t.removeColumn(column)).setIcon("trash-2").setWarning(true).onClick(() => this.change((d) => {
						d.columns = d.columns.filter((c) => c !== column);
						for (const f of [...d.fighters]) {
							delete f.extra[column];
							this.keep(f);
						}
					})));
				}));
			}
		}
		if (!this.finished) title("", "menu");

		const members = this.members();
		const parts = [table.createTBody()];
		if (members.length) parts.push(table.createTBody());
		for (const own of [...members, ...this.listed()]) {
			// The values of the party belong to its note
			const member = members.includes(own);
			const body = parts[member ? 0 : parts.length - 1];
			const f = planning ? this.full(own) : own;
			const row = body.insertRow();
			row.dataset.kind = f.kind;
			row.toggleClass("is-active", running && data.active === f.name);
			row.toggleClass("is-down", (!planning || member) && isDown(f));
			row.toggleClass("is-selected", this.session.selected.has(f.name));
			const add = (col: string, label = "") => {
				const td = row.insertCell();
				td.dataset.col = col;
				if (label) td.dataset.label = label;
				return td;
			};
			const cell = (field: Field, text: string, label: string, hint = "") => {
				const td = field === "mod" || field.startsWith("x:") ? add("more", label) : add(field);
				if (this.finished) td.setText(text || "–");
				else if (member && !field.startsWith("x:")) td.createSpan({ cls: text ? "me-plain" : "me-plain me-muted", text: text || "–" });
				else this.cell(td, own, field, text, label, hint);
				return td;
			};
			const label = f.kind === "enemy" ? t.enemyNote : t[f.kind];
			const kind = add("kind").createDiv("me-kind");
			if (!this.finished) {
				// Lies on top of the icon, visible when hovered or checked
				const box = kind.createEl("input", { type: "checkbox", attr: { "aria-label": `${label}: ${t.select(f.name)}` } });
				box.checked = this.session.selected.has(f.name);
				box.addEventListener("click", () => {
					if (box.checked) this.session.selected.add(f.name);
					else this.session.selected.delete(f.name);
					this.change();
				});
			}
			setIcon(kind.createSpan({ attr: { "aria-label": label, role: "img" } }), KIND_ICONS[f.kind]);
			if (!planning) cell("init", String(f.init ?? ""), t.init);
			const name = add("name");
			this.drawName(name, f);
			if (member && f.level !== null) name.createSpan({ cls: "me-muted", text: `${t.level} ${f.level}` });
			const hp = cell("hp", hpText(f), t.hp, planning ? "" : t.hpHint);
			hp.addClass("me-hp");
			if (running && f.hp !== null && !this.isEditing(f.name, "hp")) {
				this.icon(hp, "swords", t.changeHp, () => this.askHp([f]));
				hp.addClass("me-with-tool");
				table.addClass("me-with-tools");
			}
			if (!planning || member) drawBar(hp, f);
			cell("ac", String(f.ac ?? ""), t.ac);
			if (planning) {
				if (f.kind === "enemy") cell("xp", f.xp === null ? "" : number(f.xp), t.xp);
				else add("xp");
				if (f.kind === "enemy" || member) cell("mod", f.mod === null ? "" : signed(f.mod), t.mod);
				else add("more");
			} else {
				this.drawStatus(add("more"), f);
			}
			if (data.places.length) this.drawPlace(add("more", t.place), f);
			for (const column of data.columns) cell(`x:${column}`, f.extra[column] ?? "", column);
			if (member) add("menu");
			else if (!this.finished) this.icon(add("menu"), "more-vertical", t.menu, (e) => this.rowMenu(e, f));
		}
	}

	private drawName(td: HTMLElement, f: Fighter) {
		td.addClass("me-name");
		if (this.isEditing(f.name, "name")) {
			this.cell(td, f, "name", f.name, t.name);
			return;
		}
		const { link } = f;
		if (link && this.hasStats(f)) {
			const name = td.createEl("button", { cls: "me-cell", text: f.name, attr: { "aria-label": t.showStats, "aria-expanded": String(this.shown()?.name === f.name) } });
			name.addEventListener("click", () => this.toggleStats(f));
			const type = typeOf(f);
			if (type !== f.name) {
				const open = td.createEl("button", { cls: "me-muted me-note-link", text: type, attr: { "aria-label": t.openNote } });
				open.addEventListener("click", () => this.openNote(link));
			}
		} else if (link && this.hasNote(f)) {
			td.createEl("button", { cls: "me-cell me-name-link", text: f.name, attr: { "aria-label": t.openNote } }).addEventListener("click", () => this.openNote(link));
		} else {
			td.createSpan({ cls: "me-plain", text: f.name });
		}
		if (f.kind === "ally" && f.owner) {
			td.createSpan({ cls: "me-muted", text: t.of(f.owner) });
		}
	}

	private dot(parent: HTMLElement | DocumentFragment, place: string) {
		parent.createSpan("me-dot").setCssProps({ "--me-place": placeCss(placeColor(this.data, place)) });
	}

	private drawPlace(td: HTMLElement, f: Fighter) {
		const box = this.finished ? td : td.createEl("button", { cls: "me-cell me-place", attr: { "aria-label": t.place } });
		if (f.place) this.dot(box, f.place);
		else box.addClass("me-empty");
		box.createSpan({ text: f.place ?? "–" });
		if (!this.finished) box.addEventListener("click", (e) => this.placeMenu(e, [f.name]));
	}

	/** Everything about places as a whole is in the menu of the column's title */
	private placesMenu(event: MouseEvent) {
		const { selected } = this.session;
		this.showMenu(event, (menu) => {
			for (const { name } of this.data.places) {
				const there = this.everyone().filter((f) => f.place === name && !(f.kind === "enemy" && isDown(f))).map((f) => f.name);
				menu.addItem((i) => i.setTitle(this.withDot(name, t.selectPlace(name, there.length))).setDisabled(!there.length).onClick(() => {
					selected.clear();
					for (const f of there) selected.add(f);
					this.change();
				}));
			}
			menu.addSeparator();
			for (const { name } of this.data.places) menu.addItem((i) => i.setTitle(t.editPlace(name)).setIcon("pencil").onClick(() => this.editPlace(name)));
			menu.addItem((i) => i.setTitle(t.newPlace).setIcon("plus").onClick(() => this.askPlace()));
		});
	}

	private withDot(place: string, text: string) {
		return createFragment((title) => {
			this.dot(title, place);
			title.append(text);
		});
	}

	private editPlace(place: string) {
		new PlaceModal(this.app, t.editPlace(place), { name: place, color: placeColor(this.data, place) }, (next) => {
			let fine = false;
			this.change((d) => (fine = changePlace(d, place, next)));
			return fine;
		}, () => this.change((d) => {
			changePlace(d, place, null);
			for (const f of [...d.fighters]) this.keep(f);
		})).open();
	}

	private setPlace(names: string[], place: string | null) {
		for (const name of names) {
			const f = this.find(name);
			if (!f) continue;
			f.place = place;
			this.keep(f);
		}
	}

	private placeMenu(event: MouseEvent, names: string[]) {
		const now = this.everyone().filter((f) => names.includes(f.name));
		const add = (menu: Menu, title: string | DocumentFragment, place: string | null) => menu.addItem((i) => i.setTitle(title)
			.setChecked(now.every((f) => f.place === place)).onClick(() => this.change(() => this.setPlace(names, place))));
		this.showMenu(event, (menu) => {
			for (const { name } of this.data.places) add(menu, this.withDot(name, name), name);
			if (now.some((f) => f.place)) add(menu, t.noPlace, null);
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.newPlace).setIcon("plus").onClick(() => this.askPlace(names)));
		});
	}

	private askPlace(names: string[] = []) {
		new PlaceModal(this.app, t.addPlace, { name: "", color: freeColor(this.data) }, ({ name, color }) => {
			let place: string | null = null;
			this.change((d) => {
				place = addPlace(d, name, color);
				if (place) this.setPlace(names, place);
			});
			return place !== null;
		}).open();
	}

	private drawStatus(td: HTMLElement, f: Fighter) {
		const box = td.createDiv("me-status");
		for (const status of f.status) {
			if (this.finished) {
				box.createSpan({ cls: "me-chip", text: status });
				continue;
			}
			const chip = box.createEl("button", { cls: "me-chip", text: status, attr: { "aria-label": t.removeStatus(status) } });
			chip.addEventListener("click", () => this.change(() => {
				const now = this.find(f.name);
				if (now) now.status = now.status.filter((s) => s !== status);
			}));
		}
		if (!this.finished) this.icon(box, "plus", t.addStatus, () => this.askStatus([f.name]));
	}

	/** Damage, healing, status and place for several fighters at once */
	private drawSelection(root: HTMLElement) {
		const { session } = this;
		if (!session.selected.size) return;
		const bar = root.createDiv("me-selection");
		bar.createSpan({ text: t.selected(session.selected.size) });
		const targets = this.data.fighters.filter((f) => session.selected.has(f.name) && f.hp !== null);
		if (this.running && targets.length) this.button(bar, t.changeHp, () => this.askHp(targets));
		if (this.running) this.button(bar, t.status, () => this.askStatus([...session.selected]));
		const button = this.button(bar, t.place, () => undefined);
		button.addEventListener("click", (e) => this.placeMenu(e, [...session.selected]));
		this.icon(bar, "x", t.clear, () => {
			session.selected.clear();
			this.change();
		});
	}


	private link(parent: HTMLElement, link: string, cls: string) {
		const a = parent.createEl("a", { cls: `internal-link ${cls}`, text: linkName(link), href: link, attr: { "data-href": link } });
		a.addEventListener("click", (e) => {
			e.preventDefault();
			e.stopPropagation();
			void this.app.workspace.openLinkText(link.split("|")[0], this.path, Keymap.isModEvent(e));
		});
	}

	// ---------- Stat blocks ----------

	private shown(): Fighter | null {
		const { shown } = this.session;
		if (shown === null) return null;
		const name = shown ?? (this.running ? this.data.active : null);
		const f = name ? this.find(name) : undefined;
		return f && this.hasStats(f) ? f : null;
	}

	/** The notes of players are usually about something else */
	private hasStats(f: Fighter) { return f.link !== null && (f.kind === "enemy" || this.note(f.link)?.enemy === true); }

	private toggleStats(f: Fighter) {
		// Closing the one of the current turn shouldn't hide the next ones
		const open = this.shown()?.name === f.name;
		this.session.shown = !open ? f.name : this.session.shown === undefined || this.data.active === f.name ? null : undefined;
		this.change();
	}

	private drawStats(root: HTMLElement) {
		const f = this.shown();
		if (!f?.link) return;
		const note = this.note(f.link);
		if (note === undefined) return;
		const box = root.createDiv("me-stats");
		if (!note) {
			box.createDiv({ cls: "me-muted", text: t.noStats });
			return;
		}
		const { session } = this;
		const key = `${note.file.path}\n${note.file.stat.mtime}`;
		if (session.stats?.key !== key) {
			session.stats?.component.unload();
			const component = new Component();
			component.load();
			const el = createDiv("markdown-rendered");
			el.addEventListener("click", (e) => {
				const a = (e.target as HTMLElement).closest("a.internal-link");
				if (!a) return;
				e.preventDefault();
				e.stopPropagation();
				void this.app.workspace.openLinkText(a.getAttribute("data-href") ?? a.getAttribute("href") ?? "", note.file.path, Keymap.isModEvent(e));
			});
			session.stats = { key, el, component, ready: MarkdownRenderer.render(this.app, noteStatblock(this.app, note), el, note.file.path, component) };
		}
		const { el, ready } = session.stats;
		box.appendChild(el);
		void ready.then(() => this.addAttacks(el, f.name));
	}

	/** What a fighter can use against others, according to the stat block */
	private offers(f: Fighter): ReturnType<typeof optionsOf> & { note: Note } | null {
		const note = this.running ? this.note(f.link) : null;
		if (!note) return null;
		const callout = note.sheet ? null : statblockCallout(note.text);
		const sheet = note.sheet ?? (callout === null ? null : fromCallout(callout, ""));
		const offers = sheet && optionsOf(sheet);
		return offers?.options.length ? { ...offers, note } : null;
	}

	/** Buttons next to the names of the entries that do damage */
	private addAttacks(el: HTMLElement, attacker: string) {
		for (const old of Array.from(el.querySelectorAll(".me-attack"))) old.remove();
		const f = this.find(attacker);
		const titles = Array.from(el.querySelectorAll<HTMLElement>("strong"));
		(f && this.offers(f))?.options.forEach(({ name }, i) => {
			const at = titles.findIndex((title) => plainName(title.textContent ?? "") === name);
			if (at < 0) return;
			const [title] = titles.splice(0, at + 1).slice(-1);
			const button = createEl("button", { cls: "clickable-icon me-icon me-attack", attr: { "aria-label": t.useAttack(name) } });
			setIcon(button, "swords");
			button.addEventListener("click", () => this.askAttack(attacker, i));
			title.after(button);
		});
	}

	// ---------- Actions ----------

	turn(direction: 1 | -1) {
		this.session.shown = undefined;
		this.change((e) => step(e, direction));
	}

	private askHp(fighters: Fighter[]) {
		new HpModal(this.app, fighters, (change, amounts) => this.change(() => {
			fighters.forEach(({ name }, i) => {
				const f = this.find(name);
				if (f) this.checkConcentration(f, changeHp(f, change, amounts[i]));
			});
		})).open();
	}

	private askAttack(name: string, at = 0) {
		this.change();
		const attacker = this.find(name);
		const offers = attacker && this.offers(attacker);
		if (!offers) return;
		const { selected, targets } = this.session;
		const last = selected.size ? [...selected] : targets.get(name) ?? [];
		const { options, multi, note } = offers;
		new AttackModal(this.app, { attacker: name, options, multi, at, fighters: () => this.data.fighters, targets: last, picked: selected.size > 0, path: note.file.path }, (names, amounts) => {
			targets.set(name, names);
			if (amounts.every((n) => !n)) return;
			this.change(() => names.forEach((target, i) => {
				const f = this.find(target);
				if (f && f.hp !== null) this.checkConcentration(f, changeHp(f, "damage", amounts[i]));
			}));
		}).open();
	}

	private askStatus(names: string[]) {
		new StatusModal(this.app, (status) => this.change((e) => {
			for (const f of e.fighters) if (names.includes(f.name)) addStatus(f, status);
		})).open();
	}

	private addColumn() {
		new TextModal(this.app, {
			title: t.addColumn,
			error: t.columnError,
			submit: (name) => {
				if (!isColumnName(name) || /[|[\]`]/.test(name) || this.data.columns.some((c) => c.toLowerCase() === name.toLowerCase())) return false;
				this.change((e) => { e.columns.push(name); });
				return true;
			},
		}).open();
	}

	private rowMenu(event: MouseEvent, { name }: Fighter) {
		const act = (edit: (f: Fighter) => void) => () => this.change(() => {
			const f = this.find(name);
			if (f) edit(f);
		});
		const own = this.find(name);
		if (!own) return;
		this.showMenu(event, (menu) => {
			if (this.offers(own)) menu.addItem((i) => i.setTitle(t.doAttack).setIcon("swords").onClick(() => this.askAttack(name)));
			if (own.kind !== "enemy") {
				if (this.hasStats(own)) menu.addItem((i) => i.setTitle(this.shown()?.name === name ? t.hideStats : t.showStats).setIcon("scroll-text").onClick(() => this.toggleStats(own)));
				this.linkItems(menu, own);
				menu.addSeparator();
			} else if (own.link) {
				const { link } = own;
				menu.addItem((i) => i.setTitle(this.shown()?.name === name ? t.hideStats : t.showStats).setIcon("scroll-text").onClick(() => this.toggleStats(own)));
				menu.addItem((i) => i.setTitle(t.openNote).setIcon("file-text").onClick(() => this.openNote(link)));
				menu.addSeparator();
			}
			menu.addItem((i) => i.setTitle(t.rename).setIcon("pencil").onClick(() => this.edit(name, "name")));
			if (own.kind === "enemy") {
				menu.addItem((i) => i.setTitle(t.duplicate).setIcon("copy").onClick(act((f) => {
					const twin = copy(f);
					twin.name = freeName(this.data.fighters, typeOf(f), true);
					twin.hp = twin.maxHp;
					twin.tempHp = 0;
					twin.status = [];
					this.data.fighters.splice(this.data.fighters.indexOf(f) + 1, 0, twin);
				})));
			}
			if (own.kind === "ally") menu.addItem((i) => i.setTitle(t.belongsTo).setIcon("link").onClick(() => this.ownerMenu(event, own)));
			const list = () => ({ ...this.data, fighters: this.listed() });
			const by = (direction: 1 | -1) => act((f) => {
				const next = list();
				move(next, f, direction);
				this.data.fighters = [...this.data.fighters.filter((o) => !next.fighters.includes(o)), ...next.fighters];
			});
			if (canMove(list(), own, -1)) menu.addItem((i) => i.setTitle(t.moveUp).setIcon("arrow-up").onClick(by(-1)));
			if (canMove(list(), own, 1)) menu.addItem((i) => i.setTitle(t.moveDown).setIcon("arrow-down").onClick(by(1)));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(act((f) => remove(this.data, f))));
		});
	}

	private async chooseParty() {
		new PartyModal(this.app, await parties(this.app), (file) => (file ? void this.setParty(file) : this.createParty())).open();
	}

	private async setParty(file: TFile) {
		const next = (await load(this.app, file.path, ""))?.party?.fighters ?? [];
		const before = this.guests();
		this.change((e) => {
			e.party = this.app.metadataCache.fileToLinktext(file, this.path);
			// Remarks about members of the old party would become fighters of their own
			if (this.planning) e.fighters = e.fighters.filter((f) => !isRemark(f, before) || isRemark(f, next));
		});
		this.plugin.rememberParty(file);
	}

	private createParty() {
		this.plugin.askNote("party", this.app.fileManager.getNewFileParent(this.path), (file) => this.setParty(file));
	}

	private async addEnemies() {
		new EnemyModal(this.app, await enemies(this.app, this.plugin.settings.folders), (choice) => this.addChosen(choice)).open();
	}

	private addChosen({ note, name, count }: EnemyChoice) {
		const link = note && this.app.metadataCache.fileToLinktext(note.file, this.path);
		const added: Fighter[] = [];
		const others = [...this.data.fighters, ...(this.planning ? this.guests() : [])];
		const known = others.some((f) => f.kind === "enemy" && typeOf(f) === name);
		for (let i = 0; i < count; i++) {
			const f = newFighter(freeName([...others, ...added], name, count > 1 || known, new Set()), "enemy", { link });
			added.push(f);
		}
		if (this.planning) {
			this.change((e) => { e.fighters.push(...added); });
			return;
		}
		// In the middle of a fight: join the others of the same type, or roll
		const ready = added.map((f) => withStats(f, note?.stats));
		const join = (init: number | null) => this.change((e) => {
			for (const f of ready) {
				f.init = init;
				place(e, f);
			}
		});
		const same = this.data.fighters.find((f) => f.kind === "enemy" && typeOf(f) === name && f.init !== null);
		if (same) join(same.init);
		else new InitiativeModal(this.app, ready, t.apply, (init) => join(init.get(ready[0].name) ?? null)).open();
	}

	private async startFight() {
		this.change();
		await this.loadNotes();
		const fighters = this.members().map((f): Fighter => ({ ...f, level: null, xp: null, init: null }));
		for (const own of this.listed()) {
			const f = copy(this.full(own));
			f.name = freeName(fighters, f.name, false);
			fighters.push(f);
		}
		// Companions often have a stat block of the same name
		await Promise.all(fighters.map(async (f) => {
			if (f.kind === "ally") f.mod ??= (await load(this.app, f.link ?? f.name, this.path))?.stats.mod ?? null;
		}));
		new InitiativeModal(this.app, fighters, t.startFight, (init) => {
			for (const f of fighters) f.init = init.get(f.name) ?? null;
			this.session.shown = undefined;
			this.session.selected.clear();
			this.change((e) => start(e, fighters));
		}).open();
	}

	private finish() {
		this.change();
		const { party } = this.data;
		new FinishModal(this.app, this.data.fighters, party && linkName(party), (outcome) => void this.end(outcome)).open();
	}

	private async end({ total, share, receivers }: Outcome) {
		const { party } = this.data;
		if (party) {
			try {
				const file = resolve(this.app, party, this.path);
				const before = file && firstBlock(await readNow(this.app, file), PARTY);
				if (!file || before === null) throw new Error("Party not found");
				const members = parse(before, "player");
				const missing = updateParty(members, this.data.fighters, share, new Set(receivers));
				await writeBlock(this.app, file.path, PARTY, null, before, serialize(members, lang, "player"));
				if (missing.length) new Notice(t.notInParty(missing.join(", ")), 10000);
			} catch (e) {
				console.error(e);
				new Notice(t.partyFailed, 10000);
				return;
			}
		}
		this.session.selected.clear();
		this.change((e) => (e.result = receivers.length ? t.result(number(total), number(share), receivers.join(", ")) : t.resultNobody(number(total))));
		// The party has its XP now; ending the fight a second time would count them twice
		this.session.undo = [];
		this.session.redo = [];
		this.render();
	}
}
