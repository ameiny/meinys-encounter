import { Menu } from "obsidian";
import { Block } from "./block";
import { assign, clean, cleanName, Encounter, Fighter, freeName, Kind, newFighter, parse, place, rename, serialize, toNumber } from "./encounter";
import { lang, t } from "./i18n";
import { PersonModal } from "./modals";
import { resolve } from "./notes";

export type Field = "name" | "init" | "hp" | "ac" | "xp" | "mod" | "level" | `x:${string}`;

const toKey = (name: string, field: Field) => `${name}\n${field}`;
const fromKey = (key: string) => key.split("\n") as [string, Field];

/** A list of fighters: the party or an encounter */
export abstract class FighterBlock extends Block<Encounter> {
	/** What a line without a remark is */
	protected abstract get kind(): Kind;
	/** Returns false if the value can't be used */
	protected abstract enter(f: Fighter, field: Field, value: string): boolean;
	protected abstract initial(f: Fighter, field: Field): string;

	protected read(source: string) { return parse(source, this.kind); }
	protected write(data: Encounter) { return serialize(data, lang, this.kind); }

	protected find(name: string) { return this.data.fighters.find((f) => f.name === name); }

	protected initialValue(key: string) {
		const [name, field] = fromKey(key);
		const f = this.find(name);
		return f ? this.initial(f, field) : null;
	}

	protected enterValue(key: string, value: string) {
		const [name, field] = fromKey(key);
		const f = this.find(name);
		if (!f || this.enter(f, field, value)) return null;
		return field === "name" ? t.nameError : t.invalid(value);
	}

	/** The row may get a new name */
	protected follow(key: string) {
		const [name, field] = fromKey(key);
		const f = this.find(name);
		return () => toKey(f?.name ?? name, field);
	}

	protected edit(name: string, field: Field) { this.editValue(toKey(name, field)); }
	protected isEditing(name: string, field: Field) { return this.session.edit?.key === toKey(name, field); }

	protected cell(parent: HTMLElement, f: Fighter, field: Field, text: string, label: string, hint = "") {
		return this.value(parent, toKey(f.name, field), label, { text, hint, wide: field === "name" || field.startsWith("x:") });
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

	/** The players a companion can belong to */
	protected players() { return this.data.fighters.filter((f) => f.kind === "player"); }

	protected ownerMenu(event: MouseEvent, { name, owner }: Fighter) {
		const give = (to: Fighter | null) => () => this.change((e) => {
			const pet = this.find(name);
			if (pet) assign(e, pet, to && (this.find(to.name) ?? to));
		});
		this.showMenu(event, (menu) => {
			for (const f of this.players()) menu.addItem((i) => i.setTitle(f.name).setIcon("user").setChecked(f.name.toLowerCase() === owner?.toLowerCase()).onClick(give(f)));
			menu.addSeparator();
			menu.addItem((i) => i.setTitle(t.nobody).setIcon("paw-print").setChecked(!owner).onClick(give(null)));
		});
	}

	/** Whose names are taken */
	protected everyone() { return this.data.fighters; }

	/** The folder in which notes about players are likely to be */
	protected get near(): string | null { return null; }

	protected askName(kind: Kind) {
		new PersonModal(this.app, {
			hint: kind === "player" ? t.playerHint : t.allyHint,
			near: this.near,
			not: this.path,
			free: (name) => cleanName(name) === name && freeName(this.everyone(), name, false) === name,
			choose: ({ file, name }) => {
				const f = newFighter(name, kind, { link: file && this.app.metadataCache.fileToLinktext(file, this.path) });
				this.change((e) => { e.fighters.push(f); });
				this.edit(name, this.data.round ? "init" : this.kind === "enemy" ? "hp" : kind === "player" ? "level" : "ac");
			},
		}).open();
	}

	// ---------- Notes about players and companions ----------

	/** Whether the note still exists */
	protected hasNote(f: Fighter) { return f.link !== null && resolve(this.app, f.link, this.path) !== null; }
	protected openNote(link: string) { void this.app.workspace.openLinkText(link.split("|")[0], this.path, "tab"); }

	protected linkItems(menu: Menu, f: Fighter) {
		const { name, link } = f;
		const set = (next: string | null) => this.change(() => {
			const own = this.find(name);
			if (own) own.link = next;
		});
		if (link && this.hasNote(f)) menu.addItem((i) => i.setTitle(t.openNote).setIcon("file-text").onClick(() => this.openNote(link)));
		else {
			menu.addItem((i) => i.setTitle(t.linkNote).setIcon("link").onClick(() => new PersonModal(this.app, {
				hint: t.linkHint(name), query: name, near: this.near, not: this.path,
				choose: ({ file }) => set(file && this.app.metadataCache.fileToLinktext(file, this.path)),
			}).open()));
		}
		if (link) menu.addItem((i) => i.setTitle(t.unlinkNote).setIcon("unlink").onClick(() => set(null)));
	}
}
