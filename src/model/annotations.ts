/**
 * Notes on lyrics that live outside the lyrics text: annotations (comments and suggested
 * replacements on a line or a passage) and manual sections and rhyme letters. They are kept
 * in an `annotationen` code block of the song note, never as metatags, and are anchored by
 * the line text (plus which occurrence of it) and an excerpt of the line.
 */
import { Issue, isObject } from "./check";
import { LyricsLine, LyricsStructure, lyricsAnalysis, lyricsStructure } from "./song";

export const ANNOTATION_KINDS = ["kommentar", "vorschlag"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];
export const ANNOTATION_STATES = ["offen", "übernommen", "erledigt", "verworfen"] as const;
export type AnnotationState = (typeof ANNOTATION_STATES)[number];

export interface Annotation {
	id: string;
	/** The sung line as the lyrics card shows it (without metatags) */
	zeile: string;
	/** Which occurrence of that line in the song (from 1; default 1) */
	nr?: number;
	/** The marked passage of the line; the whole line when missing */
	stelle?: string;
	/** Which occurrence of the passage in the line (from 1; default 1) */
	treffer?: number;
	art: AnnotationKind;
	notiz?: string;
	/** Replacement text of a suggestion */
	ersatz?: string;
	status: AnnotationState;
	datum?: string;
	/** Who wrote it, when not Tobias (e.g. claude) */
	von?: string;
}

/** A section name set by hand for the stanza that starts with `zeile` ("" = no section). */
export interface SectionOverride {
	zeile: string;
	/** Only this occurrence; all occurrences of the line when missing */
	nr?: number;
	teil: string;
}

/** A rhyme letter set by hand for a line ("-" = does not rhyme). */
export interface RhymeOverride {
	zeile: string;
	nr?: number;
	reim: string;
}

export interface LyricsNotes {
	anmerkungen: Annotation[];
	gliederung: SectionOverride[];
	reime: RhymeOverride[];
}

export const EMPTY_NOTES: LyricsNotes = { anmerkungen: [], gliederung: [], reime: [] };

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
const pos = (v: unknown): number | undefined => {
	const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
	return Number.isInteger(n) && n >= 1 ? n : undefined;
};

/** Reads the `annotationen` block (already parsed YAML); unknown values become warnings. */
export function parseLyricsNotes(raw: unknown): { notes: LyricsNotes; issues: Issue[] } {
	const issues: Issue[] = [];
	const notes: LyricsNotes = { anmerkungen: [], gliederung: [], reime: [] };
	if (raw === null || raw === undefined) return { notes, issues };
	if (!isObject(raw)) {
		issues.push({ field: "annotationen", message: "Der annotationen-Block braucht die Schlüssel anmerkungen, gliederung oder reime.", severity: "error" });
		return { notes, issues };
	}
	const list = (key: string): unknown[] => {
		const v = raw[key];
		if (v === null || v === undefined) return [];
		if (Array.isArray(v)) return v;
		issues.push({ field: `annotationen.${key}`, message: `${key} muss eine Liste sein.`, severity: "error" });
		return [];
	};
	const used = new Set<string>();
	list("anmerkungen").forEach((item, i) => {
		const field = `annotationen.anmerkungen[${i}]`;
		if (!isObject(item) || !str(item.zeile)?.trim()) {
			issues.push({ field, message: "Eine Anmerkung braucht mindestens zeile.", severity: "warning" });
			return;
		}
		let art = (str(item.art) ?? "kommentar").trim().toLowerCase() as AnnotationKind;
		if (!ANNOTATION_KINDS.includes(art)) {
			issues.push({ field: `${field}.art`, message: `Unbekannte Art „${String(item.art)}“ (kommentar, vorschlag).`, severity: "warning" });
			art = "kommentar";
		}
		let status = (str(item.status) ?? "offen").trim().toLowerCase().replace("uebernommen", "übernommen") as AnnotationState;
		if (!ANNOTATION_STATES.includes(status)) {
			issues.push({ field: `${field}.status`, message: `Unbekannter Status „${String(item.status)}“.`, severity: "warning" });
			status = "offen";
		}
		let id = str(item.id)?.trim() || "";
		if (!id || used.has(id)) id = nextId({ anmerkungen: notes.anmerkungen, gliederung: [], reime: [] }, used);
		used.add(id);
		const a: Annotation = { id, zeile: str(item.zeile)!.trim(), art, status };
		const nr = pos(item.nr);
		if (nr && nr > 1) a.nr = nr;
		const stelle = str(item.stelle);
		if (stelle?.trim()) a.stelle = stelle;
		const treffer = pos(item.treffer);
		if (a.stelle && treffer && treffer > 1) a.treffer = treffer;
		for (const k of ["notiz", "ersatz", "datum", "von"] as const) {
			const v = str(item[k]);
			if (v !== undefined && v !== "") a[k] = v;
		}
		if (art === "vorschlag" && a.ersatz === undefined)
			issues.push({ field: `${field}.ersatz`, message: "Ein Vorschlag ohne ersatz kann nicht übernommen werden.", severity: "warning" });
		notes.anmerkungen.push(a);
	});
	list("gliederung").forEach((item, i) => {
		if (!isObject(item) || !str(item.zeile)?.trim()) {
			issues.push({ field: `annotationen.gliederung[${i}]`, message: "Ein Eintrag braucht zeile und teil.", severity: "warning" });
			return;
		}
		const o: SectionOverride = { zeile: str(item.zeile)!.trim(), teil: (str(item.teil) ?? "").trim() };
		const nr = pos(item.nr);
		if (nr) o.nr = nr;
		notes.gliederung.push(o);
	});
	list("reime").forEach((item, i) => {
		const reim = isObject(item) ? (str(item.reim) ?? "").trim().toUpperCase() : "";
		if (!isObject(item) || !str(item.zeile)?.trim() || !/^([A-Z]|-)$/.test(reim)) {
			issues.push({ field: `annotationen.reime[${i}]`, message: "Ein Eintrag braucht zeile und reim (ein Buchstabe oder -).", severity: "warning" });
			return;
		}
		const o: RhymeOverride = { zeile: str(item.zeile)!.trim(), reim };
		const nr = pos(item.nr);
		if (nr) o.nr = nr;
		notes.reime.push(o);
	});
	for (const k of Object.keys(raw))
		if (!["anmerkungen", "gliederung", "reime"].includes(k))
			issues.push({ field: `annotationen.${k}`, message: `Unbekannter Schlüssel ${k}.`, severity: "warning" });
	return { notes, issues };
}

/** The notes as plain data for the YAML block (empty lists and defaults left out). */
export function lyricsNotesData(n: LyricsNotes): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (n.anmerkungen.length)
		out.anmerkungen = n.anmerkungen.map((a) => {
			const o: Record<string, unknown> = { id: a.id, zeile: a.zeile };
			if (a.nr && a.nr > 1) o.nr = a.nr;
			if (a.stelle) o.stelle = a.stelle;
			if (a.stelle && a.treffer && a.treffer > 1) o.treffer = a.treffer;
			o.art = a.art;
			if (a.notiz) o.notiz = a.notiz;
			if (a.ersatz !== undefined) o.ersatz = a.ersatz;
			o.status = a.status;
			if (a.datum) o.datum = a.datum;
			if (a.von) o.von = a.von;
			return o;
		});
	if (n.gliederung.length) out.gliederung = n.gliederung.map((o) => (o.nr ? { zeile: o.zeile, nr: o.nr, teil: o.teil } : { zeile: o.zeile, teil: o.teil }));
	if (n.reime.length) out.reime = n.reime.map((o) => (o.nr ? { zeile: o.zeile, nr: o.nr, reim: o.reim } : { zeile: o.zeile, reim: o.reim }));
	return out;
}

/** The next free id a1, a2 … */
export function nextId(n: LyricsNotes, taken: Set<string> = new Set()): string {
	let max = 0;
	for (const id of [...n.anmerkungen.map((a) => a.id), ...taken]) {
		const m = /^a(\d+)$/.exec(id);
		if (m) max = Math.max(max, Number(m[1]));
	}
	return `a${max + 1}`;
}

/* ------------------------------------------------------- lines and passages */

/** A sung line of the song with its place: stanza, line in the stanza, occurrence of its text. */
export interface SongLine {
	stanza: number;
	line: number;
	text: string;
	/** Occurrence of this text in the song, from 1 */
	nr: number;
	/** Line number in the lyrics block */
	at: number;
}

export function songLines(s: LyricsStructure): SongLine[] {
	const seen = new Map<string, number>();
	const out: SongLine[] = [];
	s.stanzas.forEach((st, i) =>
		st.lines.forEach((l, j) => {
			const nr = (seen.get(l.text) ?? 0) + 1;
			seen.set(l.text, nr);
			out.push({ stanza: i, line: j, text: l.text, nr, at: l.at });
		}),
	);
	return out;
}

/** Indexes (into songLines) of the lines a reference names: one occurrence, or all without nr. */
export function linesFor(lines: SongLine[], zeile: string, nr?: number): number[] {
	const out: number[] = [];
	lines.forEach((l, i) => {
		if (l.text === zeile && (nr === undefined || l.nr === nr)) out.push(i);
	});
	return out;
}

/**
 * A lyrics line as the card shows it, character by character: the text without metatags
 * (trimmed, inner whitespace runs collapsed) and for every character of it its place in
 * the written line.
 */
export interface CleanLine {
	clean: string;
	/** Place in the written line of each character of `clean` */
	toRaw: number[];
	/** Characters of the written line that belong to a metatag */
	tag: boolean[];
}

export function cleanLine(raw: string): CleanLine {
	const tag = new Array<boolean>(raw.length).fill(false);
	for (const m of raw.matchAll(/\[[^\]\n]*\]/g)) for (let k = m.index!; k < m.index! + m[0].length; k++) tag[k] = true;
	const kept: number[] = [];
	for (let k = 0; k < raw.length; k++) if (!tag[k]) kept.push(k);
	// trim
	while (kept.length && /\s/.test(raw[kept[0]])) kept.shift();
	while (kept.length && /\s/.test(raw[kept[kept.length - 1]])) kept.pop();
	// whitespace runs of two or more become one space (as lyricsStructure does)
	let clean = "";
	const toRaw: number[] = [];
	for (let i = 0; i < kept.length; i++) {
		const ch = raw[kept[i]];
		if (/\s/.test(ch)) {
			let j = i;
			while (j + 1 < kept.length && /\s/.test(raw[kept[j + 1]])) j++;
			clean += j > i ? " " : ch;
			toRaw.push(kept[i]);
			i = j;
			continue;
		}
		clean += ch;
		toRaw.push(kept[i]);
	}
	return { clean, toRaw, tag };
}

/** Start of the k-th (from 1) occurrence of `part` in `s`, or -1. */
export function nthIndex(s: string, part: string, k = 1): number {
	let at = -1;
	for (let n = 0; n < k; n++) {
		at = s.indexOf(part, at + 1);
		if (at < 0) return -1;
	}
	return at;
}

/** Which occurrence (from 1) of `part` starts at `start` in `s`. */
export function occurrenceAt(s: string, part: string, start: number): number {
	let n = 0;
	let at = s.indexOf(part);
	while (at >= 0 && at <= start) {
		n++;
		at = s.indexOf(part, at + 1);
	}
	return Math.max(1, n);
}

/** Where an annotation sits: line index into songLines and the marked range of its text. */
export interface Anchor {
	line: number;
	start: number;
	end: number;
	/** Marks the whole line (no passage, or the passage is no longer in the line) */
	whole: boolean;
}

/**
 * Finds the line of an annotation: its line text and occurrence; when the line text has
 * changed, the first line that still holds the passage. Undefined = not found any more.
 */
export function anchorOf(lines: SongLine[], a: Pick<Annotation, "zeile" | "nr" | "stelle" | "treffer">): Anchor | undefined {
	let idx = linesFor(lines, a.zeile, a.nr ?? 1)[0];
	if (idx === undefined && a.stelle) idx = lines.findIndex((l) => l.text.includes(a.stelle!));
	if (idx === undefined || idx < 0) return undefined;
	const text = lines[idx].text;
	if (a.stelle) {
		const at = nthIndex(text, a.stelle, a.treffer ?? 1);
		const first = at < 0 ? text.indexOf(a.stelle) : at;
		if (first >= 0) return { line: idx, start: first, end: first + a.stelle.length, whole: false };
	}
	return { line: idx, start: 0, end: text.length, whole: true };
}

/* --------------------------------------------------------------- view model */

export interface LineMark {
	id: string;
	art: AnnotationKind;
	start: number;
	end: number;
	whole: boolean;
}

export interface AnnotatedLine extends LyricsLine {
	/** Index into songLines */
	index: number;
	nr: number;
	/** Rhyme letter set by hand ("-" = does not rhyme) */
	manualRhyme: boolean;
	marks: LineMark[];
}

export interface AnnotatedStanza {
	section?: string;
	manualSection: boolean;
	lines: AnnotatedLine[];
}

export interface AnnotatedLyrics {
	structure: LyricsStructure;
	lines: SongLine[];
	stanzas: AnnotatedStanza[];
	/** Open annotations whose line is gone */
	orphans: string[];
}

/** The lyrics with the automatic analysis, the manual sections and rhymes and the open annotations. */
export function annotateLyrics(text: string, notes: LyricsNotes = EMPTY_NOTES): AnnotatedLyrics {
	const structure = lyricsStructure(text);
	const lines = songLines(structure);
	const analysis = lyricsAnalysis(structure.stanzas.map((st) => st.lines.map((l) => l.text).join("\n")));
	const rhymeOf = new Map<number, string>();
	for (const o of notes.reime) for (const i of linesFor(lines, o.zeile, o.nr)) rhymeOf.set(i, o.reim);
	const sectionOf = new Map<number, string>();
	for (const o of notes.gliederung) for (const i of linesFor(lines, o.zeile, o.nr)) sectionOf.set(i, o.teil);
	const marks = new Map<number, LineMark[]>();
	const orphans: string[] = [];
	for (const a of notes.anmerkungen) {
		if (a.status !== "offen") continue;
		const at = anchorOf(lines, a);
		if (!at) {
			orphans.push(a.id);
			continue;
		}
		const list = marks.get(at.line) ?? [];
		list.push({ id: a.id, art: a.art, start: at.start, end: at.end, whole: at.whole });
		marks.set(at.line, list);
	}
	let index = 0;
	const stanzas = structure.stanzas.map((st, i) => {
		const first = index;
		const out: AnnotatedLine[] = st.lines.map((_, j) => {
			const l = analysis[i][j];
			const k = index++;
			const manual = rhymeOf.get(k);
			return {
				...l,
				rhyme: manual ?? l.rhyme,
				index: k,
				nr: lines[k].nr,
				manualRhyme: manual !== undefined,
				marks: (marks.get(k) ?? []).sort((a, b) => a.start - b.start),
			};
		});
		// A manual letter rhymes with the other lines of the stanza that carry it.
		const count = new Map<string, number>();
		for (const l of out) if (l.rhyme !== "-") count.set(l.rhyme, (count.get(l.rhyme) ?? 0) + 1);
		for (const l of out) if (l.manualRhyme || out.some((x) => x.manualRhyme)) l.rhymed = l.rhyme !== "-" && (count.get(l.rhyme) ?? 0) > 1;
		const manualSection = sectionOf.get(first);
		return {
			section: manualSection !== undefined ? manualSection || undefined : st.section,
			manualSection: manualSection !== undefined,
			lines: out,
		};
	});
	return { structure, lines, stanzas, orphans };
}

/** Piece of a written line for drawing: text or metatag, its place in the clean text, its marks. */
export interface LineSegment {
	text: string;
	tag: boolean;
	/** Start in the clean text; undefined for metatags and for whitespace the card leaves out */
	start?: number;
	marks: string[];
}

/** Splits a written line into text and metatag pieces, each with the marks that cover it. */
export function lineSegments(raw: string, marks: Pick<LineMark, "id" | "start" | "end">[] = []): LineSegment[] {
	const { toRaw, tag } = cleanLine(raw);
	const cleanAt = new Map<number, number>();
	toRaw.forEach((r, c) => cleanAt.set(r, c));
	const marksAt = (c: number) => marks.filter((m) => c >= m.start && c < m.end).map((m) => m.id);
	const segs: LineSegment[] = [];
	const lo = toRaw.length ? toRaw[0] : raw.length;
	const hi = toRaw.length ? toRaw[toRaw.length - 1] : -1;
	const firstTag = tag.indexOf(true);
	const lastTag = tag.lastIndexOf(true);
	let prev = -1;
	for (let r = 0; r < raw.length; r++) {
		// Outer whitespace goes, unless it separates a metatag from the words.
		const outer = !tag[r] && /\s/.test(raw[r]) && ((r < lo && (firstTag < 0 || firstTag > r)) || (r > hi && lastTag < r));
		if (outer) continue;
		const isTag = tag[r];
		const c = cleanAt.get(r);
		if (c !== undefined) prev = c;
		// Dropped whitespace belongs to a mark when the characters on both sides do.
		const ids = isTag ? [] : c !== undefined ? marksAt(c) : marksAt(prev).filter((id) => marksAt(prev + 1).includes(id));
		const last = segs[segs.length - 1];
		const kind = isTag ? "t" : c !== undefined ? "c" : "d";
		const lastKind = last ? (last.tag ? "t" : last.start !== undefined ? "c" : "d") : "";
		const sameMarks = last && last.marks.length === ids.length && last.marks.every((x, i) => x === ids[i]);
		if (last && kind === lastKind && sameMarks && !(isTag && raw[r] === "[")) last.text += raw[r];
		else segs.push({ text: raw[r], tag: isTag, start: c, marks: ids });
	}
	return segs;
}

/* ------------------------------------------------------------- changing it */

/** A new annotation for a passage (clean-text range) of a line; the whole line when the range covers it. */
export function newAnnotation(
	notes: LyricsNotes,
	lines: SongLine[],
	index: number,
	start: number,
	end: number,
	art: AnnotationKind,
	fields: { notiz?: string; ersatz?: string; datum?: string; von?: string },
): Annotation {
	const l = lines[index];
	let s = Math.max(0, Math.min(start, end));
	let e = Math.min(l.text.length, Math.max(start, end));
	while (s < e && /\s/.test(l.text[s])) s++;
	while (e > s && /\s/.test(l.text[e - 1])) e--;
	const a: Annotation = { id: nextId(notes), zeile: l.text, art, status: "offen" };
	if (l.nr > 1) a.nr = l.nr;
	if (e > s && !(s === 0 && e === l.text.length)) {
		a.stelle = l.text.slice(s, e);
		const t = occurrenceAt(l.text, a.stelle, s);
		if (t > 1) a.treffer = t;
	}
	if (fields.notiz?.trim()) a.notiz = fields.notiz.trim();
	if (art === "vorschlag") a.ersatz = (fields.ersatz ?? "").replace(/\s*\n\s*/g, " ");
	if (fields.datum) a.datum = fields.datum;
	if (fields.von) a.von = fields.von;
	return a;
}

/** Sets (or with undefined removes) the manual section of the stanza that starts with this line. */
export function setSection(notes: LyricsNotes, zeile: string, teil: string | undefined): LyricsNotes {
	const gliederung = notes.gliederung.filter((o) => o.zeile !== zeile);
	if (teil !== undefined) gliederung.push({ zeile, teil: teil.trim() });
	return { ...notes, gliederung };
}

/** Sets (or with undefined removes) the manual rhyme letter of a line. */
export function setRhyme(notes: LyricsNotes, zeile: string, reim: string | undefined): LyricsNotes {
	const reime = notes.reime.filter((o) => o.zeile !== zeile);
	if (reim !== undefined) reime.push({ zeile, reim: reim.trim().toUpperCase() || "-" });
	return { ...notes, reime };
}

export function updateAnnotation(notes: LyricsNotes, id: string, change: Partial<Annotation>): LyricsNotes {
	return { ...notes, anmerkungen: notes.anmerkungen.map((a) => (a.id === id ? { ...a, ...change } : a)) };
}

/**
 * Writes the replacement of a suggestion into the lyrics. The passage is replaced in the
 * written line (metatags around it stay); a passage that runs through a metatag is refused.
 * Open annotations and manual settings of the changed line follow it to its new text; the
 * suggestion is marked „übernommen“.
 */
export function acceptSuggestion(
	source: string,
	notes: LyricsNotes,
	id: string,
	datum?: string,
): { source: string; notes: LyricsNotes } | { error: string } {
	const a = notes.anmerkungen.find((x) => x.id === id);
	if (!a) return { error: "Anmerkung nicht gefunden." };
	if (a.art !== "vorschlag" || a.ersatz === undefined) return { error: "Nur ein Vorschlag mit Ersatztext lässt sich übernehmen." };
	const lines = songLines(lyricsStructure(source));
	const anchor = anchorOf(lines, a);
	if (!anchor) return { error: `Die Zeile „${a.zeile}“ steht nicht mehr im Text.` };
	if (a.stelle && anchor.whole) return { error: `„${a.stelle}“ steht nicht mehr in der Zeile.` };
	const srcLines = source.replace(/\r\n?/g, "\n").split("\n");
	const at = lines[anchor.line].at;
	const raw = srcLines[at];
	const cl = cleanLine(raw);
	if (anchor.end <= anchor.start) return { error: "Die Stelle ist leer." };
	const rs = cl.toRaw[anchor.start];
	const re = cl.toRaw[anchor.end - 1] + 1;
	for (let k = rs; k < re; k++) if (cl.tag[k]) return { error: "Die Stelle enthält einen Metatag; bitte im Text selbst ändern." };
	const ersatz = a.ersatz.replace(/\s*\n\s*/g, " ");
	srcLines[at] = raw.slice(0, rs) + ersatz + raw.slice(re);
	const next = srcLines.join("\n");
	const after = songLines(lyricsStructure(next));
	// Follow the changed line: references by position before → text and occurrence after.
	const moved = (zeile: string, nr: number | undefined): { zeile: string; nr?: number } => {
		const idx = linesFor(lines, zeile, nr ?? 1)[0];
		if (idx === undefined || !after[idx]) return { zeile, nr };
		const l = after[idx];
		return l.nr > 1 ? { zeile: l.text, nr: l.nr } : { zeile: l.text };
	};
	const changed = lines[anchor.line].text;
	const newText = after[anchor.line]?.text ?? changed;
	const anmerkungen = notes.anmerkungen.map((x) => {
		if (x.id === id) return { ...x, status: "übernommen" as const, ...(datum ? { datum } : {}) };
		if (x.status !== "offen") return x;
		const m = moved(x.zeile, x.nr);
		const y: Annotation = { ...x, zeile: m.zeile };
		if (m.nr) y.nr = m.nr;
		else delete y.nr;
		return y;
	});
	// Manual settings: one with an occurrence follows its line; one for all occurrences
	// of the old text gets a twin for the new text.
	const follow = <T extends { zeile: string; nr?: number }>(list: T[]): T[] => {
		const out: T[] = [];
		for (const o of list) {
			if (o.nr !== undefined) {
				const m = moved(o.zeile, o.nr);
				const y = { ...o, zeile: m.zeile } as T;
				if (m.nr) y.nr = m.nr;
				else delete y.nr;
				out.push(y);
			} else {
				out.push(o);
				if (o.zeile === changed && newText !== changed && !list.some((p) => p.zeile === newText)) out.push({ ...o, zeile: newText });
			}
		}
		return out;
	};
	return { source: next, notes: { anmerkungen, gliederung: follow(notes.gliederung), reime: follow(notes.reime) } };
}

/* ----------------------------------------------------- code blocks in notes */

/** Line ranges (opening and closing fence) of the code blocks of a language in a note. */
export function codeBlockRanges(note: string, lang: string): { open: number; close: number }[] {
	const out: { open: number; close: number }[] = [];
	const lines = note.split("\n");
	let fence: string | null = null;
	let mine = false;
	let open = 0;
	lines.forEach((line, i) => {
		if (fence === null) {
			const m = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
			if (m) {
				fence = m[1];
				mine = m[2] === lang;
				open = i;
			}
			return;
		}
		const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
		if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
			if (mine) out.push({ open, close: i });
			fence = null;
		}
	});
	return out;
}

/**
 * Puts `content` into the n-th code block of a language. Without that block, a new one is
 * appended at the end of the note, under `heading` when given.
 */
export function setCodeBlock(note: string, lang: string, content: string, n = 0, heading?: string): string {
	const eol = note.includes("\r\n") ? "\r\n" : "\n";
	const text = note.replace(/\r\n/g, "\n");
	const body = content.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
	const r = codeBlockRanges(text, lang)[n];
	let out: string;
	if (r) {
		const lines = text.split("\n");
		lines.splice(r.open + 1, r.close - r.open - 1, ...(body ? body.split("\n") : []));
		out = lines.join("\n");
	} else {
		const fence = body.includes("```") ? "~~~~" : "```";
		const block = `${fence}${lang}\n${body}${body ? "\n" : ""}${fence}\n`;
		out = `${text.replace(/\s*$/, "")}\n\n${heading ? `${heading}\n\n` : ""}${block}`;
	}
	return eol === "\n" ? out : out.replace(/\n/g, eol);
}
