import { MarkdownPostProcessorContext, Notice } from "obsidian";
import { enterHp, Fighter, move, PARTY, remove } from "./encounter";
import { Field, FighterBlock } from "./fighter-block";
import { number, t } from "./i18n";
import type MeinysEncounter from "./main";

export const hpText = (f: Fighter) => (f.maxHp === null ? "" : `${f.hp ?? f.maxHp}/${f.maxHp}${f.tempHp ? ` +${f.tempHp}` : ""}`);

export class PartyBlock extends FighterBlock {
	constructor(plugin: MeinysEncounter, el: HTMLElement, source: string, ctx: MarkdownPostProcessorContext) {
		super(plugin, el, source, ctx, PARTY);
	}

	protected get kind() { return "player" as const; }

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
			for (const title of [t.name, t.level, t.ac, t.hp, t.xp, ""]) titles.createEl("th", { text: title });
			const body = table.createTBody();
			for (const f of fighters) {
				const row = body.insertRow();
				const name = row.insertCell();
				name.addClass("me-name");
				this.cell(name, f, "name", f.name, t.name);
				if (f.kind === "ally") name.createSpan({ cls: "me-muted", text: t.ally });
				this.cell(row.insertCell(), f, "level", String(f.level ?? ""), t.level);
				this.cell(row.insertCell(), f, "ac", String(f.ac ?? ""), t.ac);
				this.cell(row.insertCell(), f, "hp", hpText(f), t.hp, t.hpHint);
				this.cell(row.insertCell(), f, "xp", f.xp === null ? "" : number(f.xp), t.xp);
				this.icon(row.insertCell(), "more-vertical", t.menu, (e) => this.rowMenu(e, f));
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
		const at = this.data.fighters.findIndex((f) => f.name === name);
		const ally = this.data.fighters[at]?.kind === "ally";
		this.showMenu(event, (menu) => {
			menu.addItem((i) => i.setTitle(ally ? t.makePlayer : t.makeAlly).setIcon("users").onClick(act((f) => (f.kind = ally ? "player" : "ally"))));
			if (at > 0) menu.addItem((i) => i.setTitle(t.moveUp).setIcon("arrow-up").onClick(act((f) => move(this.data, f, -1))));
			if (at < this.data.fighters.length - 1) menu.addItem((i) => i.setTitle(t.moveDown).setIcon("arrow-down").onClick(act((f) => move(this.data, f, 1))));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.remove).setIcon("trash-2").setWarning(true).onClick(act((f) => remove(this.data, f))));
		});
	}
}
