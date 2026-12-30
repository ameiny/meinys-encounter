import { CachedMetadata, getLinkpath, MarkdownView, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { BLOCK_ID } from "./sheet";

/** The beginning of a code block with a stat block */
const OURS = /^[`~]{3,}[ \t]*encounter-enemy\s/;

export const hasBlockId = (text: string) => new RegExp(`(^|\\s)\\^${BLOCK_ID}\\s*$`, "m").test(text);

/** Tells Obsidian that the first stat block has the id, as if it was written below it. Returns whether something was added. */
function addId(text: string, cache: CachedMetadata) {
	if (cache.blocks?.[BLOCK_ID]) return false;
	const section = cache.sections?.find(({ type, position: { start, end } }) => type === "code" && OURS.test(text.slice(start.offset, end.offset)));
	if (!section) return false;
	(cache.blocks ??= {})[BLOCK_ID] = { id: BLOCK_ID, position: section.position };
	return true;
}

/** Makes ![[Goblin#^statblock]] work for our own blocks without the id being in the note. Only Obsidian's index in memory is changed. */
export function provideBlockIds(plugin: Plugin) {
	const { metadataCache, vault, workspace } = plugin.app;
	plugin.registerEvent(metadataCache.on("changed", (_file, text, cache) => void addId(text, cache)));
	const add = async (file: TFile) => {
		const cache = metadataCache.getFileCache(file);
		if (!cache?.sections?.some((s) => s.type === "code")) return null;
		return addId(await vault.cachedRead(file), cache) ? file : null;
	};
	const start = async () => {
		const added = new Set<TFile | null>(await Promise.all(vault.getMarkdownFiles().map(add)));
		const isAdded = (file: TFile | null) => file !== null && added.has(file);
		// Notes that were open from the beginning have looked for the block too early
		workspace.iterateAllLeaves((leaf) => {
			const { view } = leaf;
			if (!(view instanceof MarkdownView) || !view.file) return;
			const { path } = view.file;
			const embeds = metadataCache.getFileCache(view.file)?.embeds ?? [];
			const affected = embeds.some(({ link }) => link.endsWith(`#^${BLOCK_ID}`) && isAdded(metadataCache.getFirstLinkpathDest(getLinkpath(link), path)));
			if (affected) void (leaf as WorkspaceLeaf & { rebuildView?: () => unknown }).rebuildView?.();
		});
	};
	workspace.onLayoutReady(() => void start().catch(console.error));
}
