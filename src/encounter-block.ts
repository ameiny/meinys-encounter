import { Component, Keymap, MarkdownPostProcessorContext, MarkdownRenderer, Notice, TFile } from "obsidian";
import {
	addStatus, budget, concentrationDc, copy, damage, difficulty, ENCOUNTER, enterHp, Fighter, firstBlock, freeName, heal, isColumnName, isDown, linkName, move, newFighter, parse,
	PARTY, place, remove, reset, serialize, signed, start, step, toNumber, totalXp, typeOf, updateParty, withStats,
} from "./encounter";
import { Field, FighterBlock } from "./fighter-block";
import { isConcentration, lang, number, t } from "./i18n";
import { ConfirmModal, EnemyChoice, EnemyModal, FinishModal, InitiativeModal, Outcome, PartyModal, StatusModal, TextModal } from "./modals";
import { enemies, load, noteStatblock, parties, peek, readNow, resolve, writeBlock } from "./notes";
import { hpText } from "./party-block";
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
		const links = this.data.fighters.map((f) => f.link).filter((l): l is string => l !== null);
		if (this.data.party) links.push(this.data.party);
		return [...new Set(links)];
	}

	private async loadNotes() {
		const missing = this.links().filter((link) => peek(this.app, link, this.path) === undefined);
		if (!missing.length) return;
		await Promise.all(missing.map((link) => load(this.app, link, this.path)));
		this.render();
	}

	private note(link: string | null) { return link ? peek(this.app, link, this.path) : null; }
	private full(f: Fighter) { return f.kind === "enemy" ? withStats(f, this.note(f.link)?.stats) : f; }
	private party() { return this.note(this.data.party)?.party ?? null; }
	/** Members of the party that aren't listed in the block, which is everyone until the fight starts */
	private guests() { return this.party()?.fighters ?? []; }

	// ---------- Editing values ----------

	protected enter(f: Fighter, field: Field, value: string) {
		if (field !== "hp") return this.enterCommon(f, field, value);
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
		const names = new Set(this.data.fighters.map((f) => f.name));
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
			menu.addItem((i) => i.setTitle(t.addColumn).setIcon("columns-3").onClick(() => this.addColumn()));
		}));
		if (data.party && !party && this.note(data.party) !== undefined) root.createDiv({ cls: "me-error", text: t.partyMissing(linkName(data.party)) });
		if (party?.fighters.length) {
			const list = root.createDiv("me-party");
			for (const f of party.fighters) {
				const item = list.createSpan("me-member");
				item.createSpan({ text: f.name });
				if (f.maxHp !== null) item.createSpan({ cls: "me-muted", text: hpText(f) });
			}
		}

		if (data.fighters.length) this.drawTable(root);
		else root.createDiv({ cls: "me-muted me-none", text: t.noEnemies });

		const foot = root.createDiv("me-foot");
		this.button(foot, t.addEnemy, () => void this.addEnemies());
		const foes = data.fighters.map((f) => this.full(f));
		if (!data.fighters.length) return;
		const summary = foot.createDiv("me-summary");
		const xp = totalXp(foes);
		const players = this.guests().filter((f) => f.kind === "player");
		summary.createSpan({ text: `${number(xp)} ${t.xp}` });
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
		const table = root.createDiv("me-scroll").createEl("table", { cls: "me-table" });
		const titles = table.createTHead().insertRow();
		const title = (text: string) => titles.createEl("th", { text });
		if (running) title("");
		if (!planning) title(t.init);
		title(t.name);
		title(t.hp);
		title(t.ac);
		if (planning) {
			title(t.xp);
			title(t.mod);
		} else {
			title(t.status);
		}
		for (const column of data.columns) {
			const th = titles.createEl("th");
			if (this.finished) th.setText(column);
			else {
				th.createEl("button", { cls: "me-cell", text: column }).addEventListener("click", (e) => this.showMenu(e, (menu) => {
					menu.addItem((i) => i.setTitle(t.removeColumn(column)).setIcon("trash-2").setWarning(true).onClick(() => this.change((d) => {
						d.columns = d.columns.filter((c) => c !== column);
						for (const f of d.fighters) delete f.extra[column];
					})));
				}));
			}
		}
		if (!this.finished) title("");

		const body = table.createTBody();
		for (const own of data.fighters) {
			const f = planning ? this.full(own) : own;
			const row = body.insertRow();
			row.dataset.kind = f.kind;
			row.toggleClass("is-active", running && data.active === f.name);
			row.toggleClass("is-down", !planning && isDown(f));
			const cell = (field: Field, text: string, label: string, hint = "") => {
				const td = row.insertCell();
				if (this.finished) td.setText(text || "–");
				else this.cell(td, own, field, text, label, hint);
				return td;
			};
			if (running) {
				const box = row.insertCell().createEl("input", { type: "checkbox", attr: { "aria-label": t.select(f.name) } });
				box.checked = this.session.selected.has(f.name);
				box.addEventListener("click", () => {
					if (box.checked) this.session.selected.add(f.name);
					else this.session.selected.delete(f.name);
					this.change();
				});
			}
			if (!planning) cell("init", String(f.init ?? ""), t.init);
			this.drawName(row.insertCell(), f);
			const hp = cell("hp", hpText(f), t.hp, planning ? "" : t.hpHint);
			hp.addClass("me-hp");
			if (!planning && f.maxHp) {
				const share = (f.hp ?? f.maxHp) / f.maxHp;
				hp.createDiv({ cls: "me-bar", attr: { "data-state": share <= 0.25 ? "low" : share <= 0.5 ? "half" : "good" } })
					.createDiv().setCssProps({ "--me-share": `${share * 100}%` });
			}
			cell("ac", String(f.ac ?? ""), t.ac);
			if (planning) {
				if (f.kind === "enemy") cell("xp", f.xp === null ? "" : number(f.xp), t.xp);
				else row.insertCell();
				if (f.kind === "enemy") cell("mod", f.mod === null ? "" : signed(f.mod), t.mod);
				else row.insertCell();
			} else {
				this.drawStatus(row.insertCell(), f);
			}
			for (const column of data.columns) cell(`x:${column}`, f.extra[column] ?? "", column);
			if (!this.finished) this.icon(row.insertCell(), "more-vertical", t.menu, (e) => this.rowMenu(e, f));
		}
	}

	private drawName(td: HTMLElement, f: Fighter) {
		td.addClass("me-name");
		if (this.isEditing(f.name, "name")) {
			this.cell(td, f, "name", f.name, t.name);
			return;
		}
		if (f.link) {
			const name = td.createEl("button", { cls: "me-cell", text: f.name, attr: { "aria-label": t.showStats, "aria-expanded": String(this.shown()?.name === f.name) } });
			name.addEventListener("click", () => this.toggleStats(f));
			const type = typeOf(f);
			if (type !== f.name) td.createSpan({ cls: "me-muted", text: type });
		} else {
			td.createSpan({ cls: "me-plain", text: f.name });
		}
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

	/** Damage, healing and status for several fighters at once */
	private drawSelection(root: HTMLElement) {
		const { session } = this;
		if (!session.selected.size) return;
		const bar = root.createDiv("me-selection");
		bar.createSpan({ text: t.selected(session.selected.size) });
		const input = bar.createEl("input", { type: "text", cls: "me-number", value: session.amount, attr: { inputmode: "numeric", placeholder: t.amount, "aria-label": t.amount } });
		input.addEventListener("input", () => (session.amount = input.value));
		const apply = (act: (f: Fighter, amount: number) => void) => () => {
			const amount = toNumber(session.amount);
			if (amount === null || amount < 0) {
				input.focus();
				return;
			}
			session.amount = "";
			this.change((e) => {
				for (const f of e.fighters) if (session.selected.has(f.name)) act(f, amount);
			});
		};
		const hurt = (f: Fighter, amount: number) => {
			damage(f, amount);
			this.checkConcentration(f, amount);
		};
		input.addEventListener("keydown", (e) => {
			e.stopPropagation();
			if (e.key === "Enter" && !e.isComposing) apply(hurt)();
		});
		this.button(bar, t.damage, apply(hurt), "mod-warning");
		this.button(bar, t.half, apply((f, n) => hurt(f, Math.floor(n / 2)))).setAttribute("aria-label", t.halfHint);
		this.button(bar, t.heal, apply(heal));
		this.button(bar, t.status, () => this.askStatus([...session.selected]));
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
		return f?.link ? f : null;
	}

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
			session.stats = { key, el, component };
			void MarkdownRenderer.render(this.app, noteStatblock(this.app, note), el, note.file.path, component);
		}
		box.appendChild(session.stats.el);
	}

	// ---------- Actions ----------

	turn(direction: 1 | -1) {
		this.session.shown = undefined;
		this.change((e) => step(e, direction));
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
		const at = this.data.fighters.findIndex((f) => f.name === name);
		const own = this.data.fighters[at];
		this.showMenu(event, (menu) => {
			if (own.link) {
				const { link } = own;
				menu.addItem((i) => i.setTitle(this.shown()?.name === name ? t.hideStats : t.showStats).setIcon("scroll-text").onClick(() => this.toggleStats(own)));
				menu.addItem((i) => i.setTitle(t.openNote).setIcon("file-text").onClick(() => void this.app.workspace.openLinkText(link.split("|")[0], this.path, "tab")));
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
			if (at > 0) menu.addItem((i) => i.setTitle(t.moveUp).setIcon("arrow-up").onClick(act((f) => move(this.data, f, -1))));
			if (at < this.data.fighters.length - 1) menu.addItem((i) => i.setTitle(t.moveDown).setIcon("arrow-down").onClick(act((f) => move(this.data, f, 1))));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(act((f) => remove(this.data, f))));
		});
	}

	private async chooseParty() {
		new PartyModal(this.app, await parties(this.app), (file) => (file ? void this.setParty(file) : this.createParty())).open();
	}

	private async setParty(file: TFile) {
		await load(this.app, file.path, "");
		this.change((e) => (e.party = this.app.metadataCache.fileToLinktext(file, this.path)));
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
		const fighters = this.guests().map((f): Fighter => ({ ...copy(f), level: null, xp: null, init: null }));
		for (const own of this.data.fighters) {
			const f = copy(this.full(own));
			f.name = freeName(fighters, f.name, false);
			fighters.push(f);
		}
		new InitiativeModal(this.app, fighters, t.startFight, (init) => {
			for (const f of fighters) f.init = init.get(f.name) ?? null;
			this.session.shown = undefined;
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
