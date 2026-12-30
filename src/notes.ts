import { App, MarkdownView, normalizePath, TFile } from "obsidian";
import { Encounter, firstBlock, isEnemy, PARTY, parse, parseStats, replaceBlock, Stats } from "./encounter";

export interface Note { file: TFile; text: string; stats: Stats; party: Encounter | null }

/** Notes stay in memory until they change, so that blocks can be drawn without waiting */
const cache = new Map<string, { mtime: number; note: Note }>();

export const resolve = (app: App, link: string, from: string) => app.metadataCache.getFirstLinkpathDest(link.split(/[#|]/)[0].trim(), from);

/** undefined: not loaded yet, null: there is no such note */
export function peek(app: App, link: string, from: string): Note | null | undefined {
	const file = resolve(app, link, from);
	if (!file) return null;
	const hit = cache.get(file.path);
	return hit && hit.mtime === file.stat.mtime ? hit.note : undefined;
}

export async function loadFile(app: App, file: TFile): Promise<Note> {
	const { mtime } = file.stat;
	const hit = cache.get(file.path);
	if (hit && hit.mtime === mtime) return hit.note;
	const text = await app.vault.cachedRead(file);
	const party = firstBlock(text, PARTY);
	const note = { file, text, stats: parseStats(text), party: party === null ? null : parse(party, "player") };
	cache.set(file.path, { mtime, note });
	return note;
}

export async function load(app: App, link: string, from: string): Promise<Note | null> {
	const file = resolve(app, link, from);
	return file && loadFile(app, file);
}

/** All notes with a stat block */
export async function enemies(app: App, folders: string[]): Promise<Note[]> {
	const all = app.vault.getMarkdownFiles();
	const inside = (test: (folder: string) => boolean) => all.filter((f) => {
		for (let folder = f.parent; folder && !folder.isRoot(); folder = folder.parent) if (test(folder.path)) return true;
		return false;
	});
	let files = all;
	if (folders.length) {
		const paths = new Set(folders.map((f) => normalizePath(f).toLowerCase()));
		files = inside((path) => paths.has(path.toLowerCase()));
	} else {
		const found = inside((path) => /b(estiar|eastiar)/i.test(path.split("/").pop() ?? ""));
		if (found.length) files = found;
	}
	const notes = await Promise.all(files.map((f) => loadFile(app, f)));
	return notes.filter((n) => isEnemy(n.stats));
}

/** All notes with a party */
export async function parties(app: App): Promise<TFile[]> {
	const files = app.vault.getMarkdownFiles().filter((f) => app.metadataCache.getFileCache(f)?.sections?.some((s) => s.type === "code"));
	const notes = await Promise.all(files.map((f) => loadFile(app, f)));
	return notes.filter((n) => n.party).map((n) => n.file);
}

function findEditor(app: App, path: string, el?: HTMLElement) {
	let found: MarkdownView | null = null;
	app.workspace.iterateAllLeaves(({ view }) => {
		if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === "source") {
			if (!found || (el && view.containerEl.contains(el))) found = view;
		}
	});
	return (found as MarkdownView | null)?.editor ?? null;
}

/** The current text of a note, including what hasn't been saved yet */
export const readNow = (app: App, file: TFile) => {
	const editor = findEditor(app, file.path);
	return editor ? Promise.resolve(editor.getValue()) : app.vault.read(file);
};

/** Replaces a block in a note. Throws if it is not there anymore. */
export async function writeBlock(app: App, path: string, language: string, line: number | null, before: string, after: string, el?: HTMLElement) {
	const replace = (text: string) => {
		const next = replaceBlock(text, language, line, before, after);
		if (next === null) throw new Error("Code block not found");
		return next;
	};
	const editor = findEditor(app, path, el);
	if (editor) {
		// Through the editor, so that unsaved text around the block is kept and undo works
		const old = editor.getValue();
		const next = replace(old);
		let from = 0;
		while (from < old.length && old[from] === next[from]) from++;
		let end = 0;
		while (end < Math.min(old.length, next.length) - from && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
		editor.replaceRange(next.slice(from, next.length - end), editor.offsetToPos(from), editor.offsetToPos(old.length - end));
		return;
	}
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) throw new Error("Note not found");
	await app.vault.process(file, replace);
}
