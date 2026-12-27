/**
 * Learning notes (`cssclasses: [learning]`): what the columns of an ordinary Markdown table mean,
 * and which texts are Japanese. The notes stay plain Markdown; render/learning.ts dresses the table.
 */

/** Class in `cssclasses` that switches the view on for a note. */
export const LEARNING_CLASS = "learning";

/** `cssclasses` (or the older `cssclass`) as Obsidian accepts it: a list or a text with spaces or commas. */
export function isLearningNote(frontmatter: unknown): boolean {
	if (!frontmatter || typeof frontmatter !== "object") return false;
	const fm = frontmatter as Record<string, unknown>;
	return [fm.cssclasses, fm.cssclass].some((v) => {
		const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,]+/) : [];
		return list.some((c) => typeof c === "string" && c.trim() === LEARNING_CLASS);
	});
}

export type LearningKind = "vocab" | "pairs" | "forms" | "kanji" | "plain";
export type LearningRole = "nr" | "title" | "reading" | "meaning" | "example" | "partner" | "strokes" | "parts" | "readings" | "words" | "other";

export interface LearningTable {
	kind: LearningKind;
	roles: LearningRole[];
}

const ROLE_BY_NAME = new Map<string, LearningRole>(Object.entries({
	"nr.": "nr",
	nr: "nr",
	"#": "nr",
	lesung: "reading",
	bedeutung: "meaning",
	beispiel: "example",
	gegenstück: "partner",
	striche: "strokes",
	bestandteile: "parts",
	on: "readings",
	kun: "readings",
	wörter: "words",
} as Record<string, LearningRole>));

/** Roles with one place in a row; a second column of the kind is an ordinary one. */
const ONCE: LearningRole[] = ["nr", "reading", "strokes", "parts"];

/** Roles of the columns from their headings; the first column that is not a number is the title. */
export function learningTable(headings: string[]): LearningTable {
	const names = headings.map((h) => h.trim().toLowerCase());
	const roles: LearningRole[] = names.map((n) => ROLE_BY_NAME.get(n) ?? "other");
	roles.forEach((r, i) => {
		if (ONCE.includes(r) && roles.indexOf(r) < i) roles[i] = "other";
	});
	const title = roles.findIndex((r) => r !== "nr");
	if (title >= 0) roles[title] = "title";
	const has = (r: LearningRole) => roles.includes(r);
	let kind: LearningKind = "plain";
	if (names[title] === "kanji" && has("readings")) kind = "kanji";
	else if (isPairs(roles)) kind = "pairs";
	else if (has("reading") || has("example")) kind = "vocab";
	else if (has("meaning") && roles.filter((r) => r === "other").length >= 3) kind = "forms";
	return { kind, roles };
}

/** Word and counterpart side by side need exactly one counterpart and at most one meaning for each. */
function isPairs(roles: LearningRole[]): boolean {
	const partner = roles.indexOf("partner");
	const meanings = (part: LearningRole[]) => part.filter((r) => r === "meaning").length;
	return partner >= 0 && partner === roles.lastIndexOf("partner") && meanings(roles.slice(0, partner)) <= 1 && meanings(roles.slice(partner)) <= 1;
}

const JA = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f々〆]/g;
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿ]/g;

/** Mostly Japanese characters: such a text gets lang="ja" and the Japanese font. */
export function isJapanese(text: string): boolean {
	const ja = text.match(JA)?.length ?? 0;
	return ja > 0 && ja >= (text.match(LATIN)?.length ?? 0);
}

/** Cells without content: empty or only a dash. */
export function isEmptyCell(text: string): boolean {
	return /^[\s–—-]*$/.test(text);
}

/** "日 (Sonne, Tag) 寺 (Tempel)" → the parts with their meaning; undefined if the text has another form. */
export function kanjiParts(text: string): { part: string; gloss: string }[] | undefined {
	const out: { part: string; gloss: string }[] = [];
	const rest = text.trim().replace(/(\S+)\s+\(((?:[^()]|\([^()]*\))*)\)\s*/g, (_m, part: string, gloss: string) => {
		out.push({ part, gloss });
		return "";
	});
	return out.length && !rest ? out : undefined;
}

/** "い（く）" → [{い}, {（く）, okurigana}]: the part in full-width brackets is written in kana after the kanji. */
export function okuriganaSegments(text: string): { text: string; okurigana: boolean }[] {
	return text
		.split(/(（[^）]*）)/)
		.filter((s) => s !== "")
		.map((s) => ({ text: s, okurigana: s.startsWith("（") }));
}
