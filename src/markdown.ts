import { App, Component, MarkdownRenderer, setTooltip } from "obsidian";
import { lang } from "./i18n";
import { explain, INLINE } from "./terms";

/** Obsidian renders asynchronously. Results are kept, so that text doesn't flicker whenever a block is drawn again. */
const cache = new Map<string, HTMLElement>();

export function markdown(app: App, text: string, path: string, el: HTMLElement) {
	const key = `${path}\n${text}`;
	const show = (from: HTMLElement) => el.replaceChildren(...Array.from(from.cloneNode(true).childNodes));
	const known = cache.get(key);
	if (known) {
		show(known);
		return;
	}
	el.setText(text);
	const component = new Component();
	component.load();
	const result = createDiv();
	void MarkdownRenderer.render(app, text, result, path, component).then(() => {
		if (cache.size > 1000) cache.clear();
		cache.set(key, result);
		show(result);
		component.unload();
	});
}

/** Shows what a term means. Above it, because the preview of a linked note opens below. */
export function explainTerm(el: HTMLElement) {
	const meaning = explain(el.textContent ?? "", lang);
	if (!meaning) return;
	setTooltip(el, meaning, { placement: "top", delay: 300 });
	el.addClass("me-term");
}

/** Explains the terms in a callout with a stat block */
export function explainCallout(callout: HTMLElement, exists: (link: string) => boolean) {
	for (const a of Array.from(callout.querySelectorAll<HTMLElement>(".callout-content a.internal-link"))) {
		explainTerm(a);
		if (!a.hasClass("me-term")) continue;
		// "Not created yet" would take the place of the explanation
		a.addEventListener("mouseover", (e) => {
			if (!exists(a.dataset.href ?? "")) e.stopPropagation();
		});
	}
	for (const el of Array.from(callout.querySelectorAll<HTMLElement>(".callout-content :is(strong, th, td:first-child)"))) {
		const [, term, colon] = /^\s*(.*?)(:?)\s*$/.exec(el.textContent ?? "") ?? [];
		if (el.childElementCount || !term || !explain(term, lang)) continue;
		el.empty();
		explainTerm(el.createSpan({ text: term }));
		el.appendText(colon);
	}
	// Up to the first section there are values, after that there is text
	for (const el of Array.from(callout.querySelectorAll<HTMLElement>(".callout-content > *"))) {
		if (/^(HR|H\d)$/.test(el.tagName)) break;
		if (el.tagName !== "P") continue;
		for (const node of Array.from(el.childNodes)) {
			if (node.nodeType !== Node.TEXT_NODE) continue;
			let rest = node as Text;
			for (let hit = INLINE.exec(rest.data); hit; hit = INLINE.exec(rest.data)) {
				const word = rest.splitText(hit.index + hit[1].length);
				rest = word.splitText(hit[2].length);
				const span = createSpan({ text: hit[2] });
				word.replaceWith(span);
				explainTerm(span);
			}
		}
	}
}
