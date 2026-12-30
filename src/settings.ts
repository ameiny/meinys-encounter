import { App, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
import { t } from "./i18n";
import type MeinysEncounter from "./main";

export interface Settings {
	/** Where to look for enemies; empty: decide automatically */
	folders: string[];
	/** Path of the party used last, for new encounters */
	party: string | null;
}

export function readSettings(data: unknown): Settings {
	const { folders, party } = (data ?? {}) as Partial<Settings>;
	return {
		folders: Array.isArray(folders) ? folders.filter((f) => typeof f === "string") : [],
		party: typeof party === "string" ? party : null,
	};
}

export class SettingsTab extends PluginSettingTab {
	constructor(app: App, private plugin: MeinysEncounter) { super(app, plugin); }

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [{ name: t.folders, desc: t.foldersHint, render: (row) => this.renderFolders(row) }];
	}

	/** Only used before Obsidian 1.13, which doesn't know the definitions above */
	display() {
		this.containerEl.empty();
		this.renderFolders(new Setting(this.containerEl).setName(t.folders).setDesc(t.foldersHint));
	}

	private renderFolders(row: Setting) {
		row.addTextArea((area) => {
			area.inputEl.setAttribute("aria-label", t.folders);
			area.inputEl.rows = 4;
			area.setValue(this.plugin.settings.folders.join("\n")).onChange((value) => {
				this.plugin.settings.folders = value.split("\n").map((s) => s.trim()).filter(Boolean);
				void this.plugin.saveData(this.plugin.settings);
			});
		});
	}
}
