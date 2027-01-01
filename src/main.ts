import { Editor, MarkdownView, normalizePath, Notice, Plugin, setIcon, TFile, TFolder } from "obsidian";
import { ENCOUNTER, newEncounter, PARTY, serialize } from "./encounter";
import { provideBlockIds } from "./block-id";
import { EncounterBlock } from "./encounter-block";
import { lang, t } from "./i18n";
import { explainCallout } from "./markdown";
import { ConvertModal, TextModal } from "./modals";
import { changeNote, readNow, resolve, term } from "./notes";
import { PartyBlock } from "./party-block";
import { readSettings, Settings, SettingsTab } from "./settings";
import { convertNote, ENEMY, lost, sheetBlock, toCallout } from "./sheet";
import { SheetBlock } from "./sheet-block";

type Kind = "encounter" | "party" | "enemy";

/** What can be created, in the order of the menus */
const NEW: [Kind, string, string][] = [["enemy", t.newEnemyNote, "ghost"], ["encounter", t.newEncounterNote, "swords"], ["party", t.newPartyNote, "users"]];

export default class MeinysEncounter extends Plugin {
	settings: Settings = readSettings(null);
	/** Everything that is on screen right now */
	encounters = new Set<EncounterBlock>();

	private async loadSettings() { this.settings = readSettings(await this.loadData()); }

	/** Changed on another device (sync) */
	async onExternalSettingsChange() { await this.loadSettings(); }

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new SettingsTab(this.app, this));
		this.registerMarkdownCodeBlockProcessor(ENCOUNTER, (source, el, ctx) => ctx.addChild(new EncounterBlock(this, el, source, ctx)));
		this.registerMarkdownCodeBlockProcessor(PARTY, (source, el, ctx) => ctx.addChild(new PartyBlock(this, el, source, ctx)));
		provideBlockIds(this);
		this.registerMarkdownCodeBlockProcessor(ENEMY, (source, el, ctx) => ctx.addChild(new SheetBlock(this, el, source, ctx)));
		// Terms are explained in callouts as well
		this.registerMarkdownPostProcessor((el, ctx) => {
			for (const callout of Array.from(el.querySelectorAll<HTMLElement>('.callout[data-callout="statblock"]'))) {
				if (!callout.closest(".me-sheet")) explainCallout(callout, (link) => resolve(this.app, link, ctx.sourcePath) !== null);
			}
		});
		// Callouts get a button to convert them. Where they are only shown, CSS hides it.
		this.registerMarkdownPostProcessor((el, ctx) => {
			for (const title of Array.from(el.querySelectorAll<HTMLElement>('.callout[data-callout="statblock"] > .callout-title'))) {
				if (title.closest(".meinys-encounter")) continue; // already editable
				const button = title.createEl("button", { cls: "clickable-icon me-convert", attr: { "aria-label": t.convert } });
				setIcon(button, "file-pen-line");
				button.addEventListener("mousedown", (e) => e.stopPropagation()); // or the editor opens the source
				button.addEventListener("click", (e) => {
					e.preventDefault();
					e.stopPropagation(); // the title folds the callout
					void this.convert(ctx.sourcePath);
				});
			}
		});
		for (const [kind, title, icon] of NEW) {
			// In the folder that Obsidian uses for new notes
			this.addRibbonIcon(icon, title, () => this.askNote(kind, this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? "")));
		}
		this.addCommand({
			id: "convert-enemy",
			name: t.cmdConvert,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file || !convertNote(view.getViewData(), view.file.basename, lang)) return false;
				if (!checking) void this.convert(view.file.path);
				return true;
			},
		});
		this.addCommand({
			id: "insert-encounter",
			name: t.cmdEncounter,
			editorCallback: (editor, ctx) => insert(editor, this.emptyBlock("encounter", ctx.file?.path)),
		});
		this.addCommand({ id: "insert-enemy", name: t.cmdEnemy, editorCallback: (editor) => this.insertEnemy(editor) });
		this.addCommand({ id: "insert-party", name: t.cmdParty, editorCallback: (editor) => insert(editor, this.emptyBlock("party")) });
		this.addCommand({
			id: "next-turn",
			name: t.cmdNext,
			checkCallback: (checking) => {
				const path = this.app.workspace.getActiveFile()?.path;
				const block = [...this.encounters].find((b) => b.running && b.path === path && b.containerEl.isConnected);
				if (block && !checking) block.turn(1);
				return block !== undefined;
			},
		});
		this.registerEvent(this.app.workspace.on("file-menu", (menu, folder) => {
			if (!(folder instanceof TFolder)) return;
			for (const [kind, title, icon] of NEW) {
				menu.addItem((i) => i.setTitle(title).setIcon(icon).setSection("action-primary").onClick(() => this.askNote(kind, folder)));
			}
		}));
		// The section puts them into Obsidian's own submenu "Insert"
		this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
			menu.addItem((i) => i.setTitle(t.insertEnemy).setIcon("ghost").setSection("selection.insert.advanced").onClick(() => this.insertEnemy(editor)));
			menu.addItem((i) => i.setTitle(t.insertEncounter).setIcon("swords").setSection("selection.insert.advanced").onClick(() => insert(editor, this.emptyBlock("encounter", info.file?.path))));
			menu.addItem((i) => i.setTitle(t.insertParty).setIcon("users").setSection("selection.insert.advanced").onClick(() => insert(editor, this.emptyBlock("party"))));
		}));
	}

	/** New encounters start with the party used last */
	private emptyBlock(kind: "encounter" | "party", path = "") {
		if (kind === "party") return `\`\`\`${PARTY}\n\`\`\`\n`;
		const party = this.settings.party ? this.app.vault.getAbstractFileByPath(this.settings.party) : null;
		const content = serialize(newEncounter(party instanceof TFile ? this.app.metadataCache.fileToLinktext(party, path) : null), lang);
		return `\`\`\`${ENCOUNTER}\n${content ? `${content}\n` : ""}\`\`\`\n`;
	}

	private insertEnemy(editor: Editor) {
		insert(editor, `${sheetBlock("")}\n`);
	}

	/** Replaces the callout of a note by an editable stat block, after showing the result */
	private async convert(path: string) {
		const file = this.app.vault.getAbstractFileByPath(path);
		const result = file instanceof TFile ? convertNote(await readNow(this.app, file), file.basename, lang) : null;
		if (!result || !(file instanceof TFile)) {
			new Notice(t.convertFailed);
			return;
		}
		const { sheet, before, after } = result;
		const missing = lost(before, toCallout(sheet, file.basename, lang));
		new ConvertModal(this.app, toCallout(sheet, file.basename, lang, term(this.app, path)), path, missing, () => {
			void changeNote(this.app, path, (text) => {
				if (!text.includes(before)) return null;
				const eol = text.includes("\r\n") ? "\r\n" : "\n";
				// A block id needs an empty line after it
				const [head, tail] = [text.slice(0, text.indexOf(before)), text.slice(text.indexOf(before) + before.length)];
				return head + after.replace(/\n/g, eol) + (/^\r?\n[ \t]*\S/.test(tail) ? eol : "") + tail;
			}).catch((e) => {
				console.error(e);
				new Notice(t.convertFailed);
			});
		}).open();
	}

	/** Asks for a name, creates a note with the block and opens it */
	askNote(kind: Kind, folder: TFolder, created?: (file: TFile) => Promise<void>) {
		const path = (name: string) => normalizePath(`${folder.path}/${name}.md`);
		const free = (name: string) => {
			let next = name;
			for (let n = 2; this.app.vault.getAbstractFileByPath(path(next)); n++) next = `${name} ${n}`;
			return next;
		};
		const create = async (wanted: string) => {
			try {
				const target = path(free(wanted));
				// The empty line is where the cursor starts; inside the block the editor would show its source
				const name = target.split("/").pop()?.replace(/\.md$/, "") ?? "";
				const content = kind === "enemy" ? `# ${name}\n\n${sheetBlock("")}\n` : `\n${this.emptyBlock(kind, target)}`;
				const file = await this.app.vault.create(target, content);
				if (kind === "party") this.rememberParty(file);
				await created?.(file);
				await this.app.workspace.getLeaf("tab").openFile(file);
			} catch (e) {
				console.error(e);
				new Notice(t.createFailed + (e instanceof Error ? e.message : String(e)));
			}
		};
		new TextModal(this.app, {
			title: NEW.find(([k]) => k === kind)?.[1] ?? "",
			value: free({ encounter: t.encounterNote, party: t.partyNote, enemy: t.enemyNote }[kind]),
			error: t.fileNameError,
			submit: (name) => {
				if (!name || name.startsWith(".") || /[\\/:*?"<>|#^[\]]/.test(name)) return false;
				void create(name);
				return true;
			},
		}).open();
	}

	rememberParty(file: TFile) {
		if (this.settings.party === file.path) return;
		this.settings.party = file.path;
		void this.saveData(this.settings);
	}
}

/** Below the current line, so that nothing gets torn apart */
function insert(editor: Editor, block: string) {
	const { line } = editor.getCursor();
	const text = editor.getLine(line);
	const end = { line, ch: text.length };
	const added = `${text.trim() ? "\n\n" : ""}${block}\n`;
	editor.replaceRange(added, end);
	editor.setCursor(editor.offsetToPos(editor.posToOffset(end) + added.length));
}
