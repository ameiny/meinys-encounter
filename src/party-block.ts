import { MarkdownPostProcessorContext, Notice } from "obsidian";
import { canMove, enterHp, Fighter, hpText, move, PARTY, remove, setKind, signed } from "./encounter";
import { Field, FighterBlock } from "./fighter-block";
import { number, t } from "./i18n";
import { explainTerm } from "./markdown";
import type MeinysEncounter from "./main";

export class PartyBlock extends FighterBlock {
	constructor(plugin: MeinysEncounter, el: HTMLElement, source: string, ctx: MarkdownPostProcessorContext) {
		super(plugin, el, source, ctx, PARTY);
	}

	protected get kind() { return "player" as const; }
	protected get near() { return this.path.split("/").slice(0, -1).join("/") || "/"; }

	protected enter(f: Fighter, field: Field, value: string) {
		if (field !== "hp") return this.enterCommon(f, field, value);
		if (value) return enterHp(f, value.replace(/\+\d+$/, (s) => (value.includes("/") ? "" : s))) !== null;
		f.hp = f.maxHp = null;
		f.tempHp = 0;
		return true;
	}

	protected initial(f: Fighter, field: Field) {
		return field === "hp" ? (f.maxHp === null ? "" : `${f.hp ?? f.maxHp}/${f.maxHp}`) : this.initialCommon(f, field);
	}

	protected draw(root: HTMLElement) {
		const head = root.createDiv("me-head");
		head.createDiv({ cls: "me-title", text: t.party });
		this.undoButtons(head.createDiv("me-right"));

		const { fighters } = this.data;
		if (fighters.length) {
			const table = root.createDiv("me-scroll").createEl("table", { cls: "me-table" });
			const titles = table.createTHead().insertRow();
			const columns = { name: t.name, level: t.level, ac: t.ac, hp: t.hp, mod: t.mod, xp: t.xp, menu: "" };
			// "more": in a second line if there is little room
			const more = (col: string) => (col === "mod" || col === "xp" ? "more" : col);
			for (const [col, text] of Object.entries(columns)) explainTerm(titles.createEl("th", { attr: { "data-col": more(col) } }).createSpan({ text }));
			const body = table.createTBody();
			for (const f of fighters) {
				const row = body.insertRow();
				const add = (col: keyof typeof columns) => {
					const td = row.insertCell();
					td.dataset.col = more(col);
					if (more(col) === "more") td.dataset.label = columns[col];
					return td;
				};
				const name = add("name");
				name.addClass("me-name");
				this.cell(name, f, "name", f.name, t.name);
				const { link } = f;
				if (link && this.hasNote(f) && !this.isEditing(f.name, "name")) this.icon(name, "file-text", t.openNote, () => this.openNote(link)).addClass("me-open-note");
				if (f.kind === "ally") {
					const text = f.owner ? t.allyOf(f.owner) : t.ally;
					name.createEl("button", { cls: "me-cell me-owner", text, attr: { "aria-label": t.belongsTo } })
						.addEventListener("click", (e) => this.ownerMenu(e, f));
				}
				this.cell(add("level"), f, "level", String(f.level ?? ""), t.level);
				this.cell(add("ac"), f, "ac", String(f.ac ?? ""), t.ac);
				this.cell(add("hp"), f, "hp", hpText(f), t.hp, t.hpHint);
				this.cell(add("mod"), f, "mod", f.mod === null ? "" : signed(f.mod), t.mod);
				this.cell(add("xp"), f, "xp", f.xp === null ? "" : number(f.xp), t.xp);
				this.icon(add("menu"), "more-vertical", t.menu, (e) => this.rowMenu(e, f));
			}
		} else {
			root.createDiv({ cls: "me-muted me-none", text: t.noParty });
		}

		const foot = root.createDiv("me-foot");
		this.button(foot, t.addPlayer, () => this.askName("player"));
		this.button(foot, t.addAlly, () => this.askName("ally"));
		if (fighters.length) {
			this.button(foot, t.longRest, () => {
				this.change((e) => {
					for (const f of e.fighters) {
						f.hp = f.maxHp;
						f.tempHp = 0;
					}
				});
				new Notice(t.longRestDone);
			}, "me-right");
		}
	}

	private rowMenu(event: MouseEvent, { name }: Fighter) {
		const act = (edit: (f: Fighter) => void) => () => this.change(() => {
			const f = this.find(name);
			if (f) edit(f);
		});
		const own = this.find(name);
		if (!own) return;
		const ally = own.kind === "ally";
		this.showMenu(event, (menu) => {
			this.linkItems(menu, own);
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(ally ? t.makePlayer : t.makeAlly).setIcon("users").onClick(act((f) => setKind(this.data, f, ally ? "player" : "ally"))));
			if (ally) menu.addItem((i) => i.setTitle(t.belongsTo).setIcon("link").onClick(() => this.ownerMenu(event, own)));
			if (canMove(this.data, own, -1)) menu.addItem((i) => i.setTitle(t.moveUp).setIcon("arrow-up").onClick(act((f) => move(this.data, f, -1))));
			if (canMove(this.data, own, 1)) menu.addItem((i) => i.setTitle(t.moveDown).setIcon("arrow-down").onClick(act((f) => move(this.data, f, 1))));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(act((f) => remove(this.data, f))));
		});
	}
}
