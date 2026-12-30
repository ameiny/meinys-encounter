import { Editor, normalizePath, Notice, Plugin, TFile, TFolder } from "obsidian";
import { ENCOUNTER, newEncounter, PARTY, serialize } from "./encounter";
import { EncounterBlock } from "./encounter-block";
import { lang, t } from "./i18n";
import { TextModal } from "./modals";
import { PartyBlock } from "./party-block";
import { readSettings, Settings, SettingsTab } from "./settings";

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
		this.addCommand({
			id: "insert-encounter",
			name: t.cmdEncounter,
			editorCallback: (editor, ctx) => insert(editor, this.emptyBlock("encounter", ctx.file?.path)),
		});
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
			menu.addItem((i) => i.setTitle(t.newEncounterNote).setIcon("swords").setSection("action-primary").onClick(() => this.askNote("encounter", folder)));
			menu.addItem((i) => i.setTitle(t.newPartyNote).setIcon("users").setSection("action-primary").onClick(() => this.askNote("party", folder)));
		}));
		// The section puts them into Obsidian's own submenu "Insert"
		this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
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

	/** Asks for a name, creates a note with the block and opens it */
	askNote(kind: "encounter" | "party", folder: TFolder, created?: (file: TFile) => Promise<void>) {
		const path = (name: string) => normalizePath(`${folder.path}/${name}.md`);
		const free = (name: string) => {
			let next = name;
			for (let n = 2; this.app.vault.getAbstractFileByPath(path(next)); n++) next = `${name} ${n}`;
			return next;
		};
		const create = async (name: string) => {
			try {
				const target = path(free(name));
				// The empty line is where the cursor starts; inside the block the editor would show its source
				const file = await this.app.vault.create(target, `\n${this.emptyBlock(kind, target)}`);
				if (kind === "party") this.rememberParty(file);
				await created?.(file);
				await this.app.workspace.getLeaf("tab").openFile(file);
			} catch (e) {
				console.error(e);
				new Notice(t.createFailed + (e instanceof Error ? e.message : String(e)));
			}
		};
		new TextModal(this.app, {
			title: kind === "party" ? t.newPartyNote : t.newEncounterNote,
			value: free(kind === "party" ? t.partyNote : t.encounterNote),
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
