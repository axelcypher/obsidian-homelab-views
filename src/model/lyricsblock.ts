/**
 * The lyrics block since 1.28.0: the sung version of a take on top, after a line `---` its
 * data (take, audio file, annotations and analysis). The prompt for Suno lives apart in the
 * suno block (`text`); nothing is synchronised between the two.
 *
 * Also: LRC time tags (`[01:23.45]` at the start of a line), LRC import and export, the
 * comparison of prompt and sung version, and replacing one top-level key of a YAML text.
 */
import { Issue } from "./check";
import { EMPTY_NOTES, LyricsNotes, SongLine, lyricsNotesData, parseLyricsNotes, songLines } from "./annotations";
import { lyricsStanzas, lyricsStructure } from "./song";

/* ------------------------------------------------------------ block parts */

export interface LyricsBlockParts {
	/** The sung text (with metatags and time tags as written) */
	text: string;
	/** YAML source after the `---` line; undefined when the block has none */
	data?: string;
}

/** Splits a lyrics block at its first line that is exactly `---`. */
export function splitLyricsBlock(src: string): LyricsBlockParts {
	const lines = src.replace(/\r\n?/g, "\n").split("\n");
	const at = lines.findIndex((l) => l.trim() === "---");
	if (at < 0) return { text: src.replace(/\r\n?/g, "\n").replace(/\s+$/, "") };
	return { text: lines.slice(0, at).join("\n").replace(/\s+$/, ""), data: lines.slice(at + 1).join("\n") };
}

/**
 * Text and data YAML back into one block (no separator when there is no data). A line `---` in the
 * text would start the data part: it becomes a blank line, the break between stanzas it stands for.
 */
export function joinLyricsBlock(text: string, yaml: string): string {
	const t = text.replace(/^[^\S\n]*---[^\S\n]*$/gm, "").replace(/\s+$/, "");
	const y = yaml.replace(/\s+$/, "");
	return y ? `${t}\n\n---\n${y}` : t;
}

/** The data part of a lyrics block: the take it belongs to, its audio file and the notes. */
export interface LyricsData {
	/** Suno id (or name) of the recording the sung version, times and analysis belong to */
	take?: string;
	/** The recording as a wiki link (for tapping times) */
	audio?: string;
	notes: LyricsNotes;
}

const DATA_KEYS = ["take", "audio", "anmerkungen", "gliederung", "reime", "klang", "betonung"];

/** Reads the (already parsed) data part. */
export function parseLyricsData(raw: unknown): { data: LyricsData; issues: Issue[] } {
	const isObj = raw && typeof raw === "object" && !Array.isArray(raw);
	// The notes parser knows only its own keys: hand it those.
	const own = isObj ? Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([k]) => DATA_KEYS.slice(2).includes(k))) : raw;
	const { notes, issues } = parseLyricsNotes(own);
	for (const i of issues) i.field = i.field.replace(/^annotationen/, "lyrics");
	const data: LyricsData = { notes };
	if (raw && typeof raw === "object" && !Array.isArray(raw)) {
		const r = raw as Record<string, unknown>;
		const s = (v: unknown) => (v === null || v === undefined ? undefined : String(v).trim() || undefined);
		data.take = s(r.take);
		const audio = s(r.audio);
		if (audio) data.audio = audio.replace(/^!?\[\[|\]\]$/g, "").split("|")[0].trim();
		for (const k of Object.keys(r))
			if (!DATA_KEYS.includes(k)) {
				issues.push({ field: `lyrics.${k}`, message: `Unbekannter Schlüssel „${k}“ im Datenteil (erlaubt: ${DATA_KEYS.join(", ")}).`, severity: "warning" });
				notes.unread = { ...notes.unread, [k]: r[k] };
			}
	}
	return { data, issues };
}

/** The data part as plain values for YAML (empty object = no data part). */
export function lyricsDataValues(d: LyricsData): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (d.take) out.take = d.take;
	if (d.audio) out.audio = `[[${d.audio}]]`;
	return { ...out, ...lyricsNotesData(d.notes) };
}

export const EMPTY_DATA: LyricsData = { notes: EMPTY_NOTES };

/* -------------------------------------------------------------- time tags */

const TIME = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]$/;
const LEAD_TIME = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]\s*/;

/** Seconds of a time tag `[mm:ss.xx]`, undefined for any other tag. */
export function timeOfTag(tag: string): number | undefined {
	const m = TIME.exec(tag.trim());
	if (!m) return undefined;
	const frac = m[3] ? Number(`0.${m[3]}`) : 0;
	return Number(m[1]) * 60 + Number(m[2]) + frac;
}

export function isTimeTag(tag: string): boolean {
	return timeOfTag(tag) !== undefined;
}

/** `[01:23.45]` for 83.45 s. */
export function formatTime(sec: number): string {
	const cs = Math.max(0, Math.round(sec * 100));
	const m = Math.floor(cs / 6000);
	const s = Math.floor((cs % 6000) / 100);
	const c = cs % 100;
	return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

/** The time at the start of a written line, if any. */
export function lineTime(raw: string): number | undefined {
	const m = LEAD_TIME.exec(raw);
	return m ? timeOfTag(m[0].trim()) : undefined;
}

/** The line without its leading time tag. */
export function withoutTime(raw: string): string {
	return raw.replace(LEAD_TIME, "");
}

/** Every time tag removed (for the prompt and for comparisons). */
export function stripTimes(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.split("\n")
		.map((l) => l.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*/g, ""))
		.join("\n");
}

/**
 * The text without any tag (metatags and time tags), stanzas as the lyrics card shows them:
 * direction tags between blank lines do not leave a stanza break behind.
 */
export function stripMetatags(text: string): string {
	return lyricsStanzas(text).join("\n\n");
}

/* ------------------------------------------------------------------- LRC */

export interface LrcLine {
	time: number;
	text: string;
}

/**
 * Reads an LRC file: header tags ([ti:], [ar:], [length:] …) are skipped, a line with several
 * time tags becomes one line per tag, everything sorted by time.
 */
export function parseLrc(content: string): { lines: LrcLine[]; title?: string; artist?: string } {
	const lines: LrcLine[] = [];
	let title: string | undefined;
	let artist: string | undefined;
	for (const raw of content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n")) {
		const head = /^\s*\[(ti|ar|al|au|by|length|offset|re|ve|#):([^\]]*)\]\s*$/i.exec(raw);
		if (head) {
			if (head[1].toLowerCase() === "ti") title = head[2].trim() || undefined;
			if (head[1].toLowerCase() === "ar") artist = head[2].trim() || undefined;
			continue;
		}
		const times: number[] = [];
		let rest = raw.trim();
		for (;;) {
			const m = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(rest);
			if (!m) break;
			times.push(timeOfTag(m[0])!);
			rest = rest.slice(m[0].length);
		}
		if (!times.length) continue;
		// Enhanced LRC word times <mm:ss.xx> are dropped.
		const text = rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "").trim();
		for (const time of times) lines.push({ time, text });
	}
	lines.sort((a, b) => a.time - b.time);
	return { lines, title, artist };
}

/**
 * LRC as a sung version: one line per timed line with its time tag in front; empty timed
 * lines (breaks) become a blank line between stanzas.
 */
export function lrcToLyrics(content: string): string {
	const out: string[] = [];
	for (const l of parseLrc(content).lines) {
		if (!l.text) {
			if (out.length && out[out.length - 1] !== "") out.push("");
			continue;
		}
		out.push(`[${formatTime(l.time)}] ${l.text}`);
	}
	while (out.length && out[out.length - 1] === "") out.pop();
	return out.join("\n");
}

/** The sung version as LRC: every sung line with a time, metatags removed, an empty line before each stanza after a gap. */
export function lyricsToLrc(text: string, meta: { title?: string; artist?: string } = {}): string {
	const out: string[] = [];
	if (meta.title) out.push(`[ti:${meta.title}]`);
	if (meta.artist) out.push(`[ar:${meta.artist}]`);
	for (const st of lyricsStructure(text).stanzas)
		for (const l of st.lines) {
			const t = lineTime(l.raw);
			if (t === undefined) continue;
			out.push(`[${formatTime(t)}]${l.text}`);
		}
	return out.join("\n") + "\n";
}

/** Sets (or with undefined removes) the time tag of one written line of the text. */
export function setLineTime(text: string, at: number, sec: number | undefined): string {
	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	if (at < 0 || at >= lines.length) return text;
	const indent = /^\s*/.exec(lines[at])![0];
	const rest = withoutTime(lines[at]);
	lines[at] = sec === undefined ? indent + rest.trimStart() : `${indent}[${formatTime(sec)}] ${rest.trimStart()}`;
	return lines.join("\n");
}

/* ------------------------------------------------------------ comparison */

/** A line as compared: no metatags, no time tags, lower case, no punctuation. */
export function compareKey(text: string): string {
	return text
		.replace(/\[[^\]\n]*\]/g, "")
		.toLowerCase()
		.replace(/[’']/g, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

export type DiffState = "gleich" | "wiederholung" | "neu";

export interface LyricsDiff {
	/** Per sung line (index of songLines): same as in the prompt, an extra repetition, or new */
	sung: DiffState[];
	/** Prompt lines missing in the sung version, with the sung line they stand before (length = at the end) */
	missing: { text: string; before: number }[];
}

/** Compares the sung version with the prompt line by line (longest common subsequence). */
export function diffLyrics(prompt: string, sung: string): LyricsDiff {
	const p = songLines(lyricsStructure(prompt)).map((l) => ({ text: l.text, key: compareKey(l.text) })).filter((l) => l.key);
	const s: SongLine[] = songLines(lyricsStructure(sung));
	const sk = s.map((l) => compareKey(l.text));
	const n = p.length;
	const m = s.length;
	const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--)
		for (let j = m - 1; j >= 0; j--) L[i][j] = p[i].key === sk[j] && sk[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
	const states: DiffState[] = new Array<DiffState>(m).fill("neu");
	const missing: { text: string; before: number }[] = [];
	const promptKeys = new Set(p.map((x) => x.key));
	let i = 0;
	let j = 0;
	while (i < n || j < m) {
		if (i < n && j < m && p[i].key === sk[j] && sk[j]) {
			states[j] = "gleich";
			i++;
			j++;
		} else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) {
			states[j] = sk[j] && promptKeys.has(sk[j]) ? "wiederholung" : sk[j] ? "neu" : "gleich";
			j++;
		} else {
			missing.push({ text: p[i].text, before: j });
			i++;
		}
	}
	return { sung: states, missing };
}

/* ------------------------------------------------------- YAML: one key */

/** The comments of a YAML text (whole lines and behind values), without the ones inside texts. */
export function yamlComments(src: string): string[] {
	const out: string[] = [];
	/** Column of the key whose block text (| or >) runs */
	let block = -1;
	/** Quote of a text that runs over several lines */
	let quote = "";
	const closing = (q: string) => (q === '"' ? /^(?:\\.|[^"\\])*"/ : /^(?:''|[^'])*'(?!')/);
	for (const l of src.split("\n")) {
		const at = l.length - l.trimStart().length;
		if (block >= 0) {
			if (!l.trim() || at > block) continue;
			block = -1;
		}
		let value: string;
		if (quote) value = l;
		else {
			if (l.trimStart().startsWith("#")) {
				out.push(l.trim());
				continue;
			}
			const m = /^(\s*(?:-\s+)*)((?:"[^"]*"|'[^']*'|[^\s"'#:][^:]*):(?=\s|$)\s*)?(.*)$/.exec(l)!;
			value = m[3];
			if (/^[|>][-+\d]*\s*(#.*)?$/.test(value)) block = m[2] ? m[1].length : m[1].trimEnd().length - 1;
			if (/^["']/.test(value)) {
				quote = value[0];
				value = value.slice(1);
			}
		}
		if (quote) {
			const end = closing(quote).exec(value);
			if (!end) continue;
			value = value.slice(end[0].length);
			quote = "";
		} else if (/^[[{].*["']/.test(value)) continue; // a list with quoted texts: # may be part of them
		const c = /(?:^|\s)(#.*)$/.exec(value.replace(/^(.*?)(^|\s)#/, (_a, head: string, gap: string) => " ".repeat(head.length) + gap + "#"));
		if (c) out.push(c[1].trim());
	}
	return out;
}

/**
 * Replaces one top-level key of a YAML text with `chunk` (its full serialisation, e.g.
 * "text: |-\n  …\n"), or removes it when chunk is undefined; a missing key is appended.
 * Everything else, comments and formatting included, stays as written; comments inside the old
 * value move above the key.
 */
export function replaceTopKey(src: string, key: string, chunk: string | undefined): string {
	const lines = src.replace(/\r\n?/g, "\n").split("\n");
	const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const start = lines.findIndex((l) => new RegExp(`^(${esc}|"${esc}"|'${esc}'):(\\s|$)`).test(l));
	const body = chunk === undefined ? [] : chunk.replace(/\s+$/, "").split("\n");
	if (start < 0) {
		if (!body.length) return src;
		while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
		return [...lines, ...body].join("\n") + "\n";
	}
	let end = start + 1;
	// The value runs on while lines are indented, list items of the key, comments or blank.
	while (end < lines.length && (lines[end].trim() === "" || /^[\s#]/.test(lines[end]) || /^-(\s|$)/.test(lines[end]))) end++;
	// Blank lines and comments at the end belong to what follows.
	while (end > start + 1 && (lines[end - 1].trim() === "" || lines[end - 1].startsWith("#"))) end--;
	const comments = yamlComments(lines.slice(start, end).join("\n"));
	return [...lines.slice(0, start), ...comments, ...body, ...lines.slice(end)].join("\n");
}
