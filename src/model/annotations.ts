/**
 * Notes on lyrics that live outside the lyrics text: annotations (comments and suggested
 * replacements on a line or a passage) and manual sections and rhyme letters. They are kept
 * in an `annotationen` code block of the song note, never as metatags, and are anchored by
 * the line text (plus which occurrence of it) and an excerpt of the line.
 */
import { Issue, Raw, isObject } from "./check";
import { LYRIC_WORD, LineSyllable, LyricsLine, LyricsStructure, lineStress, lyricsAnalysis, lyricsStructure, rhymeBase, splitKey, stressPattern, syllableParts } from "./song";

export const ANNOTATION_KINDS = ["kommentar", "vorschlag", "stilmittel"] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];
export const ANNOTATION_STATES = ["offen", "übernommen", "erledigt", "verworfen"] as const;
export type AnnotationState = (typeof ANNOTATION_STATES)[number];

/** Fields of an entry the card does not know; they are written back as they were. */
interface Kept {
	rest?: Raw;
}

export interface Annotation extends Kept {
	id: string;
	/** The sung line as the lyrics card shows it (without metatags) */
	zeile: string;
	/** Which occurrence of that line in the song (from 1; default 1); 0 = the line was struck */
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
	/** Stilmittel: which one (Anapher, Parallelismus, Alliteration …) */
	typ?: string;
	/** Stilmittel over several lines: the last line (text), from `zeile` on */
	bis?: string;
	/** Which line with the text `bis`, counted from `zeile` on (YAML: bis-nr; default 1) */
	bisNr?: number;
	datum?: string;
	/** Who wrote it, when not Tobias (e.g. claude) */
	von?: string;
}

/** A passage of a line: line text (and occurrence) plus the words. */
export interface Passage extends Kept {
	zeile: string;
	nr?: number;
	stelle: string;
	treffer?: number;
}

/** Words that belong together by sound (inner rhyme, assonance, alliteration …). */
export interface SoundGroup extends Kept {
	id: string;
	/** Reim, Binnenreim, Assonanz, Alliteration, Lautwiederholung … */
	art: string;
	/** The shared sound, e.g. /aɪ/ */
	laut?: string;
	von?: string;
	stellen: Passage[];
	/** Passages that cannot be read, written back as they were */
	unread?: unknown[];
}

/** Stressed syllables of a line set by hand: x unstressed, / stressed, one per syllable. */
export interface StressOverride extends Kept {
	zeile: string;
	nr?: number;
	/** x and / per syllable; missing = the guess (with `silben`) */
	muster?: string;
	/** Words split into syllables by hand, | between syllables (T|V; I've = one syllable) */
	silben?: string[];
	von?: string;
}

/** A section name set by hand for the stanza that starts with `zeile` ("" = no section). */
export interface SectionOverride extends Kept {
	zeile: string;
	/** Only this occurrence; all occurrences of the line when missing */
	nr?: number;
	teil: string;
	/** Sections without sung lines before it (Intro, Instrumental …); missing = from the metatags, [] = none */
	vorher?: string[];
}

/** A rhyme letter set by hand for a line ("-" = does not rhyme). */
export interface RhymeOverride extends Kept {
	zeile: string;
	nr?: number;
	reim: string;
}

export interface LyricsNotes {
	anmerkungen: Annotation[];
	gliederung: SectionOverride[];
	reime: RhymeOverride[];
	klang: SoundGroup[];
	betonung: StressOverride[];
	/** What cannot be read (the issues name it), by key: entries of a list, or the whole value. Written back as it was. */
	unread?: Raw;
}

export const EMPTY_NOTES: LyricsNotes = { anmerkungen: [], gliederung: [], reime: [], klang: [], betonung: [] };

/** Kinds of sound groups offered in the card (free text allowed). */
export const SOUND_KINDS = ["Reim", "Binnenreim", "unreiner Reim", "unbetonter Reim", "Assonanz", "Konsonanz", "Alliteration", "Lautfolge", "Lautwiederholung"];
/** Stilmittel offered in the card (free text allowed). */
export const DEVICE_KINDS = ["Anapher", "Epipher", "Parallelismus", "Alliteration", "Wortspiel", "Wiederaufnahme", "Steigerung", "Kontrast", "Satzabbruch", "Auflösung", "Metapher", "Wiederholung", "Callback"];

/** „A'“ or „a’“ → „A′“, „-“ stays. */
export function rhymeLetter(v: string): string {
	const t = v.trim().toUpperCase();
	return t === "-" ? "-" : t.replace(/['’]$/, "′");
}

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
const pos = (v: unknown): number | undefined => {
	const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
	return Number.isInteger(n) && n >= 1 ? n : undefined;
};
/** An occurrence of a line; 0 = the line was struck, the entry belongs to no line any more. */
const occurrence = (v: unknown): number | undefined => (v === 0 || str(v)?.trim() === "0" ? 0 : pos(v));

const others = (item: Raw, ...known: string[]): Kept => {
	const rest = Object.fromEntries(Object.entries(item).filter(([k]) => !known.includes(k)));
	return Object.keys(rest).length ? { rest } : {};
};

/** Reads the `annotationen` block (already parsed YAML); unknown values become warnings. */
export function parseLyricsNotes(raw: unknown): { notes: LyricsNotes; issues: Issue[] } {
	const issues: Issue[] = [];
	const notes: LyricsNotes = { anmerkungen: [], gliederung: [], reime: [], klang: [], betonung: [] };
	if (raw === null || raw === undefined) return { notes, issues };
	if (!isObject(raw)) {
		issues.push({ field: "annotationen", message: "Der annotationen-Block braucht die Schlüssel anmerkungen, gliederung, reime, klang oder betonung.", severity: "error" });
		return { notes, issues };
	}
	const list = (key: string): unknown[] => {
		const v = raw[key];
		if (v === null || v === undefined) return [];
		if (Array.isArray(v)) return v;
		issues.push({ field: `annotationen.${key}`, message: `${key} muss eine Liste sein.`, severity: "error" });
		notes.unread = { ...notes.unread, [key]: v };
		return [];
	};
	const unread = (key: string, item: unknown) => {
		notes.unread = { ...notes.unread, [key]: [...((notes.unread?.[key] as unknown[]) ?? []), item] };
	};
	const used = new Set<string>();
	list("anmerkungen").forEach((item, i) => {
		const field = `annotationen.anmerkungen[${i}]`;
		if (!isObject(item) || !str(item.zeile)?.trim()) {
			issues.push({ field, message: "Eine Anmerkung braucht mindestens zeile.", severity: "warning" });
			unread("anmerkungen", item);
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
		if (!id || used.has(id)) id = nextId({ ...EMPTY_NOTES, anmerkungen: notes.anmerkungen }, used);
		used.add(id);
		const a: Annotation = { id, zeile: str(item.zeile)!.trim(), art, status, ...others(item, "id", "zeile", "nr", "stelle", "treffer", "bis", "bis-nr", "art", "typ", "notiz", "ersatz", "status", "datum", "von") };
		const nr = occurrence(item.nr);
		if (nr !== undefined && nr !== 1) a.nr = nr;
		const stelle = str(item.stelle);
		if (stelle?.trim()) a.stelle = stelle;
		const treffer = pos(item.treffer);
		if (a.stelle && treffer && treffer > 1) a.treffer = treffer;
		for (const k of ["notiz", "ersatz", "typ", "bis", "datum", "von"] as const) {
			const v = str(item[k]);
			if (v !== undefined && v !== "") a[k] = v;
		}
		const bisNr = pos(item["bis-nr"]);
		if (a.bis && bisNr && bisNr > 1) a.bisNr = bisNr;
		// An empty replacement is a suggestion to strike the passage.
		if (art === "vorschlag" && item.ersatz === "") a.ersatz = "";
		if (art === "stilmittel") a.status = "offen";
		if (art === "vorschlag" && a.ersatz === undefined)
			issues.push({ field: `${field}.ersatz`, message: "Ein Vorschlag ohne ersatz kann nicht übernommen werden.", severity: "warning" });
		notes.anmerkungen.push(a);
	});
	list("gliederung").forEach((item, i) => {
		if (!isObject(item) || !str(item.zeile)?.trim()) {
			issues.push({ field: `annotationen.gliederung[${i}]`, message: "Ein Eintrag braucht zeile und teil.", severity: "warning" });
			unread("gliederung", item);
			return;
		}
		const o: SectionOverride = { zeile: str(item.zeile)!.trim(), teil: (str(item.teil) ?? "").trim(), ...others(item, "zeile", "nr", "teil", "vorher") };
		const nr = occurrence(item.nr);
		if (nr !== undefined) o.nr = nr;
		const vorher = item.vorher;
		if (Array.isArray(vorher)) o.vorher = vorher.map((x) => String(x ?? "").trim()).filter(Boolean);
		else if (typeof vorher === "string") o.vorher = vorher.split(",").map((x) => x.trim()).filter(Boolean);
		notes.gliederung.push(o);
	});
	list("reime").forEach((item, i) => {
		const reim = isObject(item) ? rhymeLetter(str(item.reim) ?? "") : "";
		if (!isObject(item) || !str(item.zeile)?.trim() || !/^([A-Z]′?|-)$/.test(reim)) {
			issues.push({ field: `annotationen.reime[${i}]`, message: "Ein Eintrag braucht zeile und reim (ein Buchstabe, A′ für unrein, oder -).", severity: "warning" });
			unread("reime", item);
			return;
		}
		const o: RhymeOverride = { zeile: str(item.zeile)!.trim(), reim, ...others(item, "zeile", "nr", "reim") };
		const nr = occurrence(item.nr);
		if (nr !== undefined) o.nr = nr;
		notes.reime.push(o);
	});
	const groupIds = new Set<string>();
	const givenIds = new Set((Array.isArray(raw.klang) ? raw.klang : []).map((g) => (isObject(g) ? str(g.id)?.trim() : undefined)));
	/** The id of a group; without one, or when an earlier group has it, the first free one from k<place> on. */
	const groupId = (id: string | undefined, place: number): string => {
		let free = id;
		for (let n = place; !free || groupIds.has(free) || (free !== id && givenIds.has(free)); n++) free = `k${n}`;
		groupIds.add(free);
		return free;
	};
	list("klang").forEach((item, i) => {
		const field = `annotationen.klang[${i}]`;
		if (!isObject(item) || !Array.isArray(item.stellen)) {
			issues.push({ field, message: "Eine Klanggruppe braucht art und stellen (Liste mit zeile und stelle).", severity: "warning" });
			unread("klang", item);
			return;
		}
		const g: SoundGroup = { id: groupId(str(item.id)?.trim(), i + 1), art: (str(item.art) ?? "Klang").trim(), stellen: [], ...others(item, "id", "art", "laut", "von", "stellen") };
		const laut = str(item.laut)?.trim();
		if (laut) g.laut = laut;
		const von = str(item.von)?.trim();
		if (von) g.von = von;
		item.stellen.forEach((st: unknown, j: number) => {
			if (!isObject(st) || !str(st.zeile)?.trim() || !str(st.stelle)) {
				issues.push({ field: `${field}.stellen[${j}]`, message: "Eine Stelle braucht zeile und stelle.", severity: "warning" });
				g.unread = [...(g.unread ?? []), st];
				return;
			}
			const p: Passage = { zeile: str(st.zeile)!.trim(), stelle: str(st.stelle)!, ...others(st, "zeile", "nr", "stelle", "treffer") };
			const nr = occurrence(st.nr);
			if (nr !== undefined && nr !== 1) p.nr = nr;
			const t = pos(st.treffer);
			if (t && t > 1) p.treffer = t;
			g.stellen.push(p);
		});
		notes.klang.push(g);
	});
	list("betonung").forEach((item, i) => {
		const muster = isObject(item) ? (str(item.muster) ?? "").replace(/\s+/g, "") : "";
		const rawSilben = isObject(item) ? item.silben : undefined;
		const silben = (Array.isArray(rawSilben) ? rawSilben.map((x) => str(x) ?? "") : (str(rawSilben) ?? "").split(/[\s,]+/))
			.map((x) => x.trim())
			.filter(Boolean);
		if (!isObject(item) || !str(item.zeile)?.trim() || (!silben.length && !/^[x\/]+$/i.test(muster)) || (muster && !/^[x\/]+$/i.test(muster))) {
			issues.push({ field: `annotationen.betonung[${i}]`, message: "Ein Eintrag braucht zeile und muster (x unbetont, / betont, je Silbe) oder silben (Wörter mit | zwischen den Silben, z. B. T|V).", severity: "warning" });
			unread("betonung", item);
			return;
		}
		const o: StressOverride = { zeile: str(item.zeile)!.trim(), ...others(item, "zeile", "nr", "muster", "silben", "von") };
		if (muster) o.muster = muster.toLowerCase();
		if (silben.length) o.silben = silben;
		const nr = occurrence(item.nr);
		if (nr !== undefined) o.nr = nr;
		const von = str(item.von)?.trim();
		if (von) o.von = von;
		notes.betonung.push(o);
	});
	for (const k of Object.keys(raw))
		if (!["anmerkungen", "gliederung", "reime", "klang", "betonung"].includes(k)) {
			issues.push({ field: `annotationen.${k}`, message: `Unbekannter Schlüssel ${k}.`, severity: "warning" });
			notes.unread = { ...notes.unread, [k]: raw[k] };
		}
	return { notes, issues };
}

/** The notes as plain data for the YAML block (empty lists and defaults left out). */
export function lyricsNotesData(n: LyricsNotes): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (n.anmerkungen.length)
		out.anmerkungen = n.anmerkungen.map((a) => {
			const o: Record<string, unknown> = { id: a.id, zeile: a.zeile };
			if (a.nr !== undefined && a.nr !== 1) o.nr = a.nr;
			if (a.stelle) o.stelle = a.stelle;
			if (a.stelle && a.treffer && a.treffer > 1) o.treffer = a.treffer;
			if (a.bis) o.bis = a.bis;
			if (a.bis && a.bisNr && a.bisNr > 1) o["bis-nr"] = a.bisNr;
			o.art = a.art;
			if (a.typ) o.typ = a.typ;
			if (a.notiz) o.notiz = a.notiz;
			if (a.ersatz !== undefined) o.ersatz = a.ersatz;
			if (a.art !== "stilmittel") o.status = a.status;
			if (a.datum) o.datum = a.datum;
			if (a.von) o.von = a.von;
			return { ...o, ...a.rest };
		});
	if (n.gliederung.length)
		out.gliederung = n.gliederung.map((o) => ({ zeile: o.zeile, ...(o.nr !== undefined ? { nr: o.nr } : {}), teil: o.teil, ...(o.vorher ? { vorher: o.vorher } : {}), ...o.rest }));
	if (n.reime.length) out.reime = n.reime.map((o) => ({ zeile: o.zeile, ...(o.nr !== undefined ? { nr: o.nr } : {}), reim: o.reim, ...o.rest }));
	const passage = (p: Passage) => {
		const o: Record<string, unknown> = { zeile: p.zeile };
		if (p.nr !== undefined && p.nr !== 1) o.nr = p.nr;
		o.stelle = p.stelle;
		if (p.treffer && p.treffer > 1) o.treffer = p.treffer;
		return { ...o, ...p.rest };
	};
	if (n.klang.length)
		out.klang = n.klang.map((g) => {
			const o: Record<string, unknown> = { id: g.id, art: g.art };
			if (g.laut) o.laut = g.laut;
			if (g.von) o.von = g.von;
			o.stellen = [...g.stellen.map(passage), ...(g.unread ?? [])];
			return { ...o, ...g.rest };
		});
	if (n.betonung.length)
		out.betonung = n.betonung.map((b) => {
			const o: Record<string, unknown> = { zeile: b.zeile };
			if (b.nr !== undefined) o.nr = b.nr;
			if (b.silben?.length) o.silben = b.silben;
			if (b.muster) o.muster = b.muster;
			if (b.von) o.von = b.von;
			return { ...o, ...b.rest };
		});
	for (const [k, v] of Object.entries(n.unread ?? {})) out[k] = Array.isArray(out[k]) ? (out[k] as unknown[]).concat(v) : v;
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
 * changed, the first line that still holds the passage. Undefined = not found any more, or struck (nr 0).
 */
export function anchorOf(lines: SongLine[], a: Pick<Annotation, "zeile" | "nr" | "stelle" | "treffer">): Anchor | undefined {
	if (a.nr === 0) return undefined;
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

/** The last line of a range that starts at line `from`: the `bisNr`-th line from there that reads `bis`. */
function rangeEnd(lines: SongLine[], from: number, a: Pick<Annotation, "bis" | "bisNr">): number | undefined {
	const ends = lines.flatMap((l, i) => (i >= from && l.text === a.bis ? [i] : []));
	return ends[(a.bisNr ?? 1) - 1];
}

/** `bis` and `bisNr` for a range from one line to another. */
function rangeTo(lines: SongLine[], from: number, to: number): Pick<Annotation, "bis" | "bisNr"> {
	const bis = lines[to].text;
	const nr = lines.slice(from, to + 1).filter((l) => l.text === bis).length;
	return nr > 1 ? { bis, bisNr: nr } : { bis };
}

/** Manual settings in the order they apply: one for a single occurrence beats one for all. */
const byScope = <T extends { nr?: number }>(list: T[]): T[] => [...list.filter((o) => o.nr === undefined), ...list.filter((o) => o.nr !== undefined)];

/** The manual setting that applies to an occurrence of a line: its own, else the one for all. */
export function settingFor<T extends { zeile: string; nr?: number }>(list: T[], zeile: string, nr?: number): T | undefined {
	return list.find((o) => o.zeile === zeile && nr !== undefined && o.nr === nr) ?? list.find((o) => o.zeile === zeile && o.nr === undefined);
}

/**
 * Replaces the setting that applies to an occurrence (undefined = removes it). A new one holds for every
 * equal line, unless other occurrences have settings of their own.
 */
function putSetting<T extends { zeile: string; nr?: number }>(list: T[], zeile: string, nr: number | undefined, value: Omit<T, "zeile" | "nr"> | undefined): T[] {
	const old = settingFor(list, zeile, nr);
	const single = old ? old.nr : list.some((o) => o.zeile === zeile && o.nr) ? nr : undefined;
	const next = value && ({ zeile, ...(single !== undefined ? { nr: single } : {}), ...value } as T);
	if (!old) return next ? [...list, next] : list;
	return list.flatMap((o) => (o !== old ? [o] : next ? [next] : []));
}

/**
 * The word around a passage of a sound group, split into the part before, the marked part and the part after
 * (ceil|ing → before "ceil", part "ing"). Sound groups mark words or parts of words (syllables, letters);
 * one word can belong to several groups at once.
 */
export function soundWord(lines: SongLine[], p: Passage): { before: string; part: string; after: string } | undefined {
	const at = anchorOf(lines, p);
	if (!at || at.whole) return undefined;
	const text = lines[at.line].text;
	const word = /[\p{L}\p{N}'’-]/u;
	let s = at.start;
	let e = at.end;
	while (s > 0 && word.test(text[s - 1])) s--;
	while (e < text.length && word.test(text[e])) e++;
	return { before: text.slice(s, at.start), part: text.slice(at.start, at.end), after: text.slice(at.end, e) };
}

/* --------------------------------------------------------------- view model */

export interface LineMark {
	id: string;
	art: AnnotationKind;
	start: number;
	end: number;
	whole: boolean;
}

/** A word (or passage) of a sound group on a line. */
export interface SoundMark {
	/** group id # passage index, e.g. k1#0 */
	id: string;
	group: string;
	/** Colour slot of the group (0–5) */
	color: number;
	start: number;
	end: number;
}

export interface AnnotatedLine extends LyricsLine {
	/** Index into songLines */
	index: number;
	nr: number;
	/** Rhyme letter set by hand ("-" = does not rhyme) */
	manualRhyme: boolean;
	marks: LineMark[];
	sound: SoundMark[];
	/** Syllables with stress (guess or set by hand) */
	stress: LineSyllable[];
	/** x and / per syllable */
	meter: string;
	manualStress: boolean;
	/** Syllables of some words split by hand (betonung.silben) */
	manualSplit: boolean;
	/** A pattern set by hand no longer fits the syllables (then the guess is shown) */
	staleStress: boolean;
	/** Same pattern as another line of the stanza: group number from 0, else undefined */
	meterGroup?: number;
	/** How many such groups the stanza has (the number is shown only from two on) */
	meterGroups?: number;
}

export interface AnnotatedStanza {
	section?: string;
	manualSection: boolean;
	/** Sections without sung lines before this one (Intro, Instrumental …) */
	before: string[];
	/** `before` set by hand (vorher) */
	manualBefore: boolean;
	lines: AnnotatedLine[];
}

/** A stylistic device on one line or a range of lines. */
export interface DeviceSpan {
	id: string;
	from: number;
	to: number;
	/** Passage on the first line (only for a device on one line) */
	start?: number;
	end?: number;
}

export interface AnnotatedLyrics {
	structure: LyricsStructure;
	lines: SongLine[];
	stanzas: AnnotatedStanza[];
	/** Open annotations (and devices) whose line is gone */
	orphans: string[];
	devices: DeviceSpan[];
}

/** The lyrics with the automatic analysis, the manual settings and the open annotations. */
export function annotateLyrics(text: string, notes: LyricsNotes = EMPTY_NOTES): AnnotatedLyrics {
	// A section set by hand also starts a stanza there (also inside a stanza).
	const structure = lyricsStructure(text, new Set(notes.gliederung.map((o) => o.zeile)));
	const lines = songLines(structure);
	const analysis = lyricsAnalysis(structure.stanzas.map((st) => st.lines.map((l) => l.text).join("\n")));
	const rhymeOf = new Map<number, string>();
	for (const o of byScope(notes.reime)) for (const i of linesFor(lines, o.zeile, o.nr)) rhymeOf.set(i, o.reim);
	const sectionOf = new Map<number, SectionOverride>();
	for (const o of byScope(notes.gliederung)) for (const i of linesFor(lines, o.zeile, o.nr)) sectionOf.set(i, o);
	const stressOf = new Map<number, string>();
	const splitsOf = new Map<number, string[]>();
	for (const o of byScope(notes.betonung))
		for (const i of linesFor(lines, o.zeile, o.nr)) {
			if (o.muster) stressOf.set(i, o.muster);
			if (o.silben?.length) splitsOf.set(i, o.silben);
		}
	const marks = new Map<number, LineMark[]>();
	const orphans: string[] = [];
	const devices: DeviceSpan[] = [];
	for (const a of notes.anmerkungen) {
		if (a.status !== "offen") continue;
		const at = anchorOf(lines, a);
		if (!at) {
			orphans.push(a.id);
			continue;
		}
		if (a.art === "stilmittel") {
			let to = at.line;
			if (a.bis) {
				to = rangeEnd(lines, at.line, a) ?? to;
			}
			devices.push(to === at.line && !at.whole ? { id: a.id, from: at.line, to, start: at.start, end: at.end } : { id: a.id, from: at.line, to });
			continue;
		}
		const list = marks.get(at.line) ?? [];
		list.push({ id: a.id, art: a.art, start: at.start, end: at.end, whole: at.whole });
		marks.set(at.line, list);
	}
	const sound = new Map<number, SoundMark[]>();
	notes.klang.forEach((g, gi) =>
		g.stellen.forEach((p, pi) => {
			const at = anchorOf(lines, p);
			if (!at || at.whole) return;
			const list = sound.get(at.line) ?? [];
			list.push({ id: `${g.id}#${pi}`, group: g.id, color: gi % 6, start: at.start, end: at.end });
			sound.set(at.line, list);
		}),
	);
	let index = 0;
	const stanzas = structure.stanzas.map((st, i) => {
		const first = index;
		const out: AnnotatedLine[] = st.lines.map((tl, j) => {
			const l = analysis[i][j];
			const k = index++;
			const manual = rhymeOf.get(k);
			const splits = splitsOf.get(k);
			const guess = lineStress(tl.text, splits);
			const set = stressOf.get(k);
			const fits = set !== undefined && set.length === guess.length;
			const stress = fits ? guess.map((sy, n) => ({ ...sy, stressed: set![n] === "/" })) : guess;
			return {
				...l,
				// Syllables split by hand count in the margin too.
				syllables: splits ? Math.max(0, l.syllables + guess.length - lineStress(tl.text).length) : l.syllables,
				manualSplit: !!splits,
				rhyme: manual ?? l.rhyme,
				index: k,
				nr: lines[k].nr,
				manualRhyme: manual !== undefined,
				marks: (marks.get(k) ?? []).sort((a, b) => a.start - b.start),
				sound: (sound.get(k) ?? []).sort((a, b) => a.start - b.start),
				stress,
				meter: stressPattern(stress),
				manualStress: fits,
				staleStress: set !== undefined && !fits,
			};
		});
		// A manual letter rhymes with the other lines of the stanza that carry it (A and A′ alike).
		if (out.some((x) => x.manualRhyme)) {
			const count = new Map<string, number>();
			for (const l of out) if (l.rhyme !== "-") count.set(rhymeBase(l.rhyme), (count.get(rhymeBase(l.rhyme)) ?? 0) + 1);
			for (const l of out) l.rhymed = l.rhyme !== "-" && (count.get(rhymeBase(l.rhyme)) ?? 0) > 1;
		}
		// Lines of the stanza with the same stress pattern share a group number (shown in the Betonung colour).
		const meters = new Map<string, number>();
		for (const l of out) if (l.meter.length > 1) meters.set(l.meter, (meters.get(l.meter) ?? 0) + 1);
		const slot = new Map<string, number>();
		for (const l of out)
			if ((meters.get(l.meter) ?? 0) > 1) {
				if (!slot.has(l.meter)) slot.set(l.meter, slot.size);
				l.meterGroup = slot.get(l.meter);
			}
		for (const l of out) if (l.meterGroup !== undefined) l.meterGroups = slot.size;
		const manual = sectionOf.get(first);
		return {
			section: manual ? manual.teil || undefined : st.section,
			manualSection: !!manual,
			before: manual?.vorher ?? st.before ?? [],
			manualBefore: manual?.vorher !== undefined,
			lines: out,
		};
	});
	return { structure, lines, stanzas, orphans, devices };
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
	fields: { notiz?: string; ersatz?: string; typ?: string; datum?: string; von?: string },
	/** A stilmittel over several lines: index of the last line (the range then covers whole lines) */
	toIndex?: number,
): Annotation {
	const l = lines[index];
	if (toIndex !== undefined && toIndex > index && lines[toIndex]) {
		const a: Annotation = { id: nextId(notes), zeile: l.text, art, status: "offen", ...rangeTo(lines, index, toIndex) };
		if (l.nr > 1) a.nr = l.nr;
		if (fields.typ?.trim()) a.typ = fields.typ.trim();
		if (fields.notiz?.trim()) a.notiz = fields.notiz.trim();
		if (fields.datum) a.datum = fields.datum;
		if (fields.von) a.von = fields.von;
		return a;
	}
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
	if (fields.typ?.trim()) a.typ = fields.typ.trim();
	if (fields.notiz?.trim()) a.notiz = fields.notiz.trim();
	if (art === "vorschlag") a.ersatz = (fields.ersatz ?? "").replace(/\s*\n\s*/g, " ");
	if (fields.datum) a.datum = fields.datum;
	if (fields.von) a.von = fields.von;
	return a;
}

/**
 * Sets (or with undefined removes) the manual section of the stanza that starts with this line;
 * `vorher` are the sections without sung lines before it (undefined = from the metatags).
 */
export function setSection(notes: LyricsNotes, zeile: string, teil: string | undefined, vorher?: string[], nr?: number): LyricsNotes {
	const rest = settingFor(notes.gliederung, zeile, nr)?.rest;
	const value = teil === undefined ? undefined : { teil: teil.trim(), ...(vorher ? { vorher: vorher.map((x) => x.trim()).filter(Boolean) } : {}), ...(rest ? { rest } : {}) };
	return { ...notes, gliederung: putSetting(notes.gliederung, zeile, nr, value) };
}

/** Sets (or with undefined removes) the manual rhyme letter of a line; `nr` = the occurrence that was clicked. */
export function setRhyme(notes: LyricsNotes, zeile: string, reim: string | undefined, nr?: number): LyricsNotes {
	const rest = settingFor(notes.reime, zeile, nr)?.rest;
	const value = reim === undefined ? undefined : { reim: rhymeLetter(reim) || "-", ...(rest ? { rest } : {}) };
	return { ...notes, reime: putSetting(notes.reime, zeile, nr, value) };
}

/** Sets (or with undefined removes) the stress pattern of a line; syllables split by hand stay. */
export function setStress(notes: LyricsNotes, zeile: string, muster: string | undefined, nr?: number): LyricsNotes {
	return setLineStress(notes, zeile, muster, settingFor(notes.betonung, zeile, nr)?.silben, nr);
}

/** Sets the stress pattern and the syllables split by hand of a line; nothing left = entry removed. */
export function setLineStress(notes: LyricsNotes, zeile: string, muster: string | undefined, silben: string[] | undefined, nr?: number): LyricsNotes {
	const old = settingFor(notes.betonung, zeile, nr);
	let value: Omit<StressOverride, "zeile" | "nr"> | undefined;
	if (muster !== undefined || silben?.length) {
		const o: Omit<StressOverride, "zeile" | "nr"> = {};
		if (silben?.length) o.silben = silben;
		if (muster !== undefined) o.muster = muster;
		if (old?.von) o.von = old.von;
		if (old?.rest) o.rest = old.rest;
		value = o;
	}
	return { ...notes, betonung: putSetting(notes.betonung, zeile, nr, value) };
}

/**
 * Reads the syllables of a line typed by hand (words with | between syllables) against the line:
 * the words whose split differs from the guess, or an error when the words do not match the line.
 */
export function syllableSplits(line: string, typed: string): { silben: string[] } | { error: string } {
	const words = [...line.matchAll(LYRIC_WORD)].map((m) => m[0]);
	const mine = [...typed.matchAll(/[A-Za-zÀ-ÖØ-öø-ÿ|]+(?:['’´`ʼ][A-Za-zÀ-ÖØ-öø-ÿ|]+)*/g)].map((m) => m[0].replace(/^\|+|\|+$/g, ""));
	if (mine.length !== words.length || mine.some((w, i) => w.replace(/\|/g, "") !== words[i]))
		return { error: "Die Wörter müssen zur Zeile passen; nur | zwischen Silben setzen oder entfernen." };
	const silben: string[] = [];
	mine.forEach((w, i) => {
		const auto = syllableParts(words[i]).join("|");
		const hand = w.replace(/\|+/g, "|");
		if (hand !== auto && !silben.includes(hand)) silben.push(hand);
	});
	return { silben };
}

/** The passage of a line (clean-text range) as stored in a sound group. */
export function passageAt(lines: SongLine[], index: number, start: number, end: number): Passage | undefined {
	const l = lines[index];
	if (!l) return undefined;
	let s = Math.max(0, Math.min(start, end));
	let e = Math.min(l.text.length, Math.max(start, end));
	while (s < e && /\s/.test(l.text[s])) s++;
	while (e > s && /\s/.test(l.text[e - 1])) e--;
	if (e <= s) return undefined;
	const p: Passage = { zeile: l.text, stelle: l.text.slice(s, e) };
	if (l.nr > 1) p.nr = l.nr;
	const t = occurrenceAt(l.text, p.stelle, s);
	if (t > 1) p.treffer = t;
	return p;
}

/** Next free sound group id k1, k2 … */
export function nextGroupId(n: LyricsNotes): string {
	let max = 0;
	for (const g of n.klang) {
		const m = /^k(\d+)$/.exec(g.id);
		if (m) max = Math.max(max, Number(m[1]));
	}
	return `k${max + 1}`;
}

/** Adds a passage to a sound group, or to a new group when `group` is undefined. */
export function addSound(notes: LyricsNotes, group: string | undefined, p: Passage, fields: { art?: string; laut?: string; von?: string } = {}): LyricsNotes {
	const klang = notes.klang.map((g) => ({ ...g, stellen: [...g.stellen] }));
	let g = group ? klang.find((x) => x.id === group) : undefined;
	if (!g) {
		g = { id: nextGroupId(notes), art: fields.art?.trim() || "Klang", stellen: [] };
		if (fields.laut?.trim()) g.laut = fields.laut.trim();
		if (fields.von) g.von = fields.von;
		klang.push(g);
	}
	if (!g.stellen.some((x) => x.zeile === p.zeile && x.stelle === p.stelle && (x.nr ?? 1) === (p.nr ?? 1) && (x.treffer ?? 1) === (p.treffer ?? 1))) g.stellen.push(p);
	return { ...notes, klang };
}

/** Changes a sound group (art, laut); with `remove` a passage of it, with `drop` the whole group. */
export function updateSound(notes: LyricsNotes, group: string, change: { art?: string; laut?: string; remove?: number; drop?: boolean }): LyricsNotes {
	if (change.drop) return { ...notes, klang: notes.klang.filter((g) => g.id !== group) };
	const klang = notes.klang
		.map((g) => {
			if (g.id !== group) return g;
			const y: SoundGroup = { ...g, stellen: g.stellen.filter((_, i) => i !== change.remove) };
			if (change.art !== undefined) y.art = change.art.trim() || g.art;
			if (change.laut !== undefined) {
				if (change.laut.trim()) y.laut = change.laut.trim();
				else delete y.laut;
			}
			return y;
		})
		.filter((g) => g.stellen.length || g.unread);
	return { ...notes, klang };
}

/** Removes an annotation (used for stilmittel, which have no status history). */
export function removeAnnotation(notes: LyricsNotes, id: string): LyricsNotes {
	return { ...notes, anmerkungen: notes.anmerkungen.filter((a) => a.id !== id) };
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
	let rs = cl.toRaw[anchor.start];
	let re = cl.toRaw[anchor.end - 1] + 1;
	for (let k = rs; k < re; k++) if (cl.tag[k]) return { error: "Die Stelle enthält einen Metatag; bitte im Text selbst ändern." };
	const ersatz = a.ersatz.trim() ? a.ersatz.replace(/\s*\n\s*/g, " ") : "";
	if (!ersatz) {
		// Struck: one of the two spaces around the passage goes with it, but not the one behind a metatag.
		if (raw[re] === " " && (rs === 0 || raw[rs - 1] === " ")) re++;
		else if ((re === raw.length || /[,.;:!?…)}"”“»«’']/.test(raw[re])) && raw[rs - 1] === " " && !/\]\s*$/.test(raw.slice(0, rs))) rs--;
	}
	let written = raw.slice(0, rs) + ersatz + raw.slice(re);
	// Without words left, the time goes too; a metatag stays.
	if (!cleanLine(written).clean.trim()) written = written.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*/g, "").trim();
	srcLines.splice(at, 1, ...(written.trim() ? [written] : []));
	const next = srcLines.join("\n");
	const after = songLines(lyricsStructure(next));
	/** The changed line is no longer sung (struck, or only a metatag is left): the lines below move up. */
	const gone = after.length < lines.length;
	const changed = lines[anchor.line].text;
	/** Where a line stands afterwards; undefined for the struck one */
	const place = (i: number): number | undefined => (!gone || i < anchor.line ? i : i > anchor.line ? i - 1 : undefined);

	// References follow their line: found by position before, named by text and occurrence after.
	const follow = <T extends { zeile: string; nr?: number }>(x: T): T => {
		const i = linesFor(lines, x.zeile, x.nr ?? 1)[0];
		if (i === undefined) return x;
		const to = place(i);
		if (to === undefined) return { ...x, nr: 0 };
		const y = { ...x, zeile: after[to].text, nr: after[to].nr };
		if (y.nr === 1) delete (y as { nr?: number }).nr;
		return y;
	};
	/** A closed note keeps the words it was about; another equal line must not take its place. */
	const settle = (x: Annotation): Annotation => {
		if (linesFor(lines, x.zeile, x.nr ?? 1)[0] !== anchor.line) return follow(x);
		return linesFor(after, x.zeile, x.nr ?? 1).length ? { ...x, nr: 0 } : x;
	};
	const anmerkungen = notes.anmerkungen.map((x) => {
		if (x.id === id) return { ...settle(x), status: "übernommen" as const, ...(datum ? { datum } : {}) };
		if (x.status !== "offen") return settle(x);
		const y = follow(x);
		const from = x.bis ? anchorOf(lines, x)?.line : undefined;
		const end = from === undefined ? undefined : rangeEnd(lines, from, x);
		const start = from === undefined ? undefined : place(from);
		if (end === undefined || start === undefined) return y;
		// A range whose last line is struck ends with the line before.
		const to = place(end) ?? end - 1;
		delete y.bis;
		delete y.bisNr;
		return to > start ? { ...y, ...rangeTo(after, start, to) } : y;
	});
	const klang = notes.klang.map((g) => ({ ...g, stellen: g.stellen.map(follow) }));
	// Manual settings: one with an occurrence follows its line; one for all occurrences
	// of the old text gets a twin for the new text.
	const settings = <T extends { zeile: string; nr?: number }>(list: T[]): T[] =>
		list.flatMap((o) => {
			if (o.nr !== undefined) {
				const y = follow(o);
				// Without nr it would hold for every occurrence.
				if (y.nr === undefined && (y.zeile === o.zeile || linesFor(after, y.zeile).length > 1)) y.nr = 1;
				return [y];
			}
			const line = after[anchor.line];
			if (gone || o.zeile !== changed || line.text === changed || list.some((p) => p.zeile === line.text && p.nr === undefined)) return [o];
			return [o, { ...o, zeile: line.text, ...(linesFor(after, line.text).length > 1 ? { nr: line.nr } : {}) }];
		});
	return { source: next, notes: { ...notes, anmerkungen, gliederung: settings(notes.gliederung), reime: settings(notes.reime), klang, betonung: settings(notes.betonung) } };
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

/** A fence at least as long as `mark` that no line of the body closes. */
function fenceFor(body: string[], mark: string): string {
	const runs = body.map((l) => /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(l)?.[1] ?? "").filter((run) => run[0] === mark[0]);
	return mark[0].repeat(Math.max(mark.length, ...runs.map((run) => run.length + 1)));
}

/** The lines of a new code block; `pad` = its indentation (inside a list item). */
export function codeBlock(lang: string, body: string, pad = ""): string[] {
	const inner = body ? body.split("\n") : [];
	const fence = fenceFor(inner, body.includes("```") ? "~~~~" : "```");
	return [`${fence}${lang}`, ...inner, fence].map((l) => (l ? pad + l : l));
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
		const inner = body ? body.split("\n") : [];
		const [, pad, mark] = /^(\s*)(`{3,}|~{3,})/.exec(lines[r.open])!;
		const longer = fenceFor(inner, mark);
		lines[r.open] = pad + longer + lines[r.open].slice(pad.length + mark.length);
		if (longer.length > mark.length) lines[r.close] = pad + longer;
		lines.splice(r.open + 1, r.close - r.open - 1, ...inner.map((l) => (l ? pad + l : l)));
		out = lines.join("\n");
	} else {
		const block = `${codeBlock(lang, body).join("\n")}\n`;
		out = `${text.replace(/\s*$/, "")}\n\n${heading ? `${heading}\n\n` : ""}${block}`;
	}
	return eol === "\n" ? out : out.replace(/\n/g, eol);
}
