/**
 * Tables of learning notes: keeps the table Obsidian rendered (links, ruby, bold) and adds classes,
 * labels and lang="ja"; columns that belong to the word (reading, meaning of a verb, strokes) move
 * below it. Widths, and the list on narrow panes, are CSS (`.hv-lt`).
 */
import { LearningKind, LearningRole, isEmptyCell, isJapanese, kanjiParts, learningTable, okuriganaSegments } from "../model/learning";
import { clear, el, txt } from "./dom";

/** Columns that move below the title, per kind of table. */
const BELOW_TITLE: Partial<Record<LearningKind, LearningRole>> = { vocab: "reading", forms: "meaning", kanji: "strokes" };

const isElement = (n: Node, tag: string): boolean => (n as Element).tagName?.toUpperCase() === tag;
const childTags = (parent: Element, ...tags: string[]): HTMLElement[] =>
	Array.from(parent.children).filter((c) => tags.some((t) => isElement(c, t))) as HTMLElement[];
/** Something to show: text, or an element that shows itself without one (image, audio, checkbox, formula). */
const hasContent = (n: Node): boolean => {
	if (n.nodeType === 3) return !isEmptyCell(n.textContent ?? "");
	const kids = Array.from(n.childNodes);
	return kids.length ? kids.some(hasContent) : n.nodeType === 1 && !isElement(n, "BR");
};
const cellsOf = (row: Element) => childTags(row, "TH", "TD");

export function decorateLearningTable(table: HTMLElement): void {
	const parent = table.parentNode as HTMLElement | null;
	if (!parent || parent.classList?.contains("hv-lt")) return;
	const headRow = childTags(table, "THEAD").flatMap((h) => childTags(h, "TR"))[0];
	const rows = childTags(table, "TBODY").flatMap((b) => childTags(b, "TR"));
	if (!headRow || !rows.length) return;
	const heads = cellsOf(headRow);
	const headings = heads.map((h) => (h.textContent ?? "").trim());
	const { kind, roles } = learningTable(headings);
	const title = roles.indexOf("title");
	if (title < 0) return;

	const wrap = (table.ownerDocument as Document).createElement("div");
	wrap.className = `hv-lt is-${kind}${headings.length > 2 ? " is-list" : ""}${headings.length === 2 || headings.length > (kind === "plain" ? 4 : 6) ? " is-tight" : ""}`;
	parent.insertBefore(wrap, table);
	wrap.appendChild(table);

	const below = BELOW_TITLE[kind] ? roles.indexOf(BELOW_TITLE[kind] as LearningRole) : -1;
	heads.forEach((h, i) => h.classList.add(`hv-lt-${roles[i]}`));
	for (const row of rows) {
		const cells = cellsOf(row);
		cells.forEach((cell, i) => dressCell(cell, roles[i] ?? "other", headings[i] ?? "", kind));
		if (below >= 0 && cells[title] && cells[below]) {
			if (!cells[below].classList.contains("is-empty")) moveBelow(cells[title], cells[below], roles[below]);
			cells[below].remove();
		}
	}
	if (below >= 0) heads[below].remove();
}

function dressCell(cell: HTMLElement, role: LearningRole, heading: string, kind: LearningKind): void {
	const text = (cell.textContent ?? "").trim();
	cell.classList.add("hv-lt-c", `hv-lt-${role}`);
	// Shown in front of the text on narrow panes; "Bestandteile" is too long for that.
	if (heading) cell.setAttribute("data-label", role === "parts" ? "Teile" : heading);
	if (!Array.from(cell.childNodes).some(hasContent)) {
		cell.classList.add("is-empty");
		if (!text) return clear(cell);
	} else {
		fillCell(cell, text, role, kind);
		markWideRuby(cell);
	}
	if (role === "title") {
		if (kind === "kanji" && [...baseText(cell).trim()].length > 1) cell.classList.add("is-word");
		return;
	}
	// One box for the content, so that it can stand beside the label.
	const nodes = Array.from(cell.childNodes);
	const value = el(cell, "div", "hv-lt-v");
	for (const n of nodes) value.appendChild(n);
}

function fillCell(cell: HTMLElement, text: string, role: LearningRole, kind: LearningKind): void {
	if (kind === "kanji" && role === "parts") {
		// Links, bold or ruby in the cell stay as they are; only plain text is taken apart.
		const parts = cell.children.length ? undefined : kanjiParts(text);
		if (parts) {
			clear(cell);
			for (const p of parts) {
				const line = el(cell, "span", "hv-lt-line");
				el(line, "span", { cls: "hv-lt-ja", text: p.part, attr: { lang: "ja" } });
				el(line, "span", { text: `\u00a0${p.gloss}`, attr: { lang: "de" } });
			}
			return;
		}
	}
	const nodes = Array.from(cell.childNodes);
	if (nodes.some((n) => isElement(n, "BR"))) {
		lines(cell, nodes);
		return;
	}
	if (!isJapanese(text)) return;
	markJapanese(cell);
	if (kind === "kanji" && (role === "readings" || role === "words")) items(cell, nodes);
}

function markJapanese(e: HTMLElement): void {
	e.classList.add("hv-lt-ja");
	e.setAttribute("lang", "ja");
}

/** `日本語<br>Deutsch`: each line on its own, with its own language. */
function lines(cell: HTMLElement, nodes: Node[]): void {
	const groups: Node[][] = [[]];
	for (const n of nodes) {
		if (isElement(n, "BR")) groups.push([]);
		else groups[groups.length - 1].push(n);
	}
	clear(cell);
	for (const g of groups) {
		if (!g.some((n) => hasContent(n) || (n.textContent ?? "").trim())) continue;
		const line = el(cell, "span", "hv-lt-line");
		for (const n of g) line.appendChild(n);
		if (isJapanese(line.textContent ?? "")) markJapanese(line);
	}
}

/** The text without its furigana. */
const baseText = (n: Node): string =>
	n.nodeType === 3 ? (n.textContent ?? "") : isElement(n, "RT") || isElement(n, "RP") ? "" : Array.from(n.childNodes).map(baseText).join("");

const KANA_START = /^[\u3040-\u30ff]*/;

/**
 * Furigana wider than the word below would tear the text apart. They may stand above the kana that
 * follow, as in print; without such room the word at least starts where the furigana start.
 */
function markWideRuby(cell: HTMLElement): void {
	const visit = (parent: Element, after: string): void => {
		const nodes = Array.from(parent.childNodes);
		nodes.forEach((n, i) => {
			if (n.nodeType !== 1) return;
			const e = n as HTMLElement;
			const next = nodes[i + 1];
			// Only text directly behind counts; behind the last node of a bold part it is the text after that part.
			const rest = !next ? after : next.nodeType === 3 ? (next.textContent ?? "") : "";
			if (!isElement(e, "RUBY")) return visit(e, isElement(e, "SPAN") && e.classList.contains("hv-lt-line") ? "" : rest);
			const rts = childTags(e, "RT");
			const kana = (rts[0]?.textContent ?? "").length;
			const base = baseText(e).trim().length;
			// A kana is about 0.6 of a character wide; a small excess does not show.
			if (rts.length !== 1 || kana * 0.6 <= base + 0.25) return;
			e.classList.add("hv-lt-wide");
			const run = KANA_START.exec(rest)?.[0].slice(0, 4) ?? "";
			if (kana * 0.65 > base + run.length) return;
			e.classList.add("hv-lt-over");
			if (next?.nodeType !== 3 || !run) return;
			// The line must not break between the word and the kana below its furigana.
			const unit = (e.ownerDocument as Document).createElement("span");
			unit.className = "hv-lt-unit";
			parent.insertBefore(unit, e);
			unit.appendChild(e);
			txt(unit, run);
			next.textContent = rest.slice(run.length);
		});
	};
	visit(cell, "");
}

/** `い（く）、おこな（う）`: every entry stays in one piece, lines break only after 、. */
function items(cell: HTMLElement, nodes: Node[]): void {
	clear(cell);
	let item = el(cell, "span", "hv-lt-item");
	for (const n of nodes) {
		if (n.nodeType !== 3) {
			item.appendChild(n);
			continue;
		}
		(n.textContent ?? "").split("、").forEach((s, i) => {
			if (i > 0) {
				txt(item, "、");
				item = el(cell, "span", "hv-lt-item");
			}
			for (const seg of okuriganaSegments(s)) {
				if (seg.okurigana) el(item, "span", { cls: "hv-lt-okurigana", text: seg.text });
				else txt(item, seg.text);
			}
		});
	}
	// Longer than a word with its reading (another separator than 、): ordinary text that wraps.
	for (const i of childTags(cell, "SPAN")) if (baseText(i).length > 10) i.classList.add("is-long");
}

function moveBelow(title: HTMLElement, from: HTMLElement, role: LearningRole): void {
	title.classList.remove("is-empty");
	const sub = el(title, "div", `hv-lt-sub hv-lt-sub-${role}`);
	const count = (from.textContent ?? "").trim();
	const nodes = Array.from((childTags(from, "DIV")[0] ?? from).childNodes);
	for (const n of nodes) sub.appendChild(n);
	if (role === "strokes" && /^\d+$/.test(count)) txt(sub, count === "1" ? " Strich" : " Striche");
	// The title cell is Japanese; what moves into it may not be.
	if (from.classList.contains("hv-lt-ja")) markJapanese(sub);
	else sub.setAttribute("lang", "de");
}
