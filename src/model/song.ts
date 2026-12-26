/**
 * Songs and personas (project Raptured Drum): the `persona` frontmatter block
 * (profile with image), the `suno` code block (prompt fields for Suno) and the
 * `lyrics` code block, the one lyrics text with Suno metatags that both the
 * Suno card (with tags, folded) and the lyrics card (without tags) show.
 */
import { Checker, Issue, Raw, isObject, show } from "./check";
import { linkName } from "./monitoring";

export const PERSONA_KEY = "persona";
export const SONG_BLOCKS = ["suno", "lyrics", "bildprompt", "diskografie", "trackliste", "annotationen"] as const;

/** One line of the profile: label and text. */
export type PersonaLine = [label: string, text: string];

export interface PersonaColor {
	name: string;
	/** `#rgb` or `#rrggbb`; missing = shown as text only */
	hex?: string;
}

export interface Persona {
	name: string;
	original?: string;
	/** Link target of the image (without [[ ]]) */
	bild?: string;
	konzept?: string;
	kurz?: string;
	/** Nickname, fans, age … in the order of the schema */
	lines: PersonaLine[];
	/** clean, scream and further voice keys */
	stimme: PersonaLine[];
	farben: PersonaColor[];
	zitat?: string;
	/** Link target (when given as [[…]]) or plain text */
	album?: { text: string; link?: string };
	sunoStyle?: string;
	status?: string;
	/** Free lines from `weitere` */
	weitere: PersonaLine[];
}

export interface ParsedPersona {
	persona?: Persona;
	issues: Issue[];
}

const PERSONA_FIELDS = ["name", "original", "bild", "konzept", "kurz", "spitzname", "fans", "alter", "stimme", "farben", "zitat", "album", "suno-style", "status", "weitere"];
const LINE_FIELDS: [key: string, label: string][] = [
	["spitzname", "Spitzname"],
	["fans", "Fans"],
	["alter", "Alter"],
];

/** Text value: strings as they are, numbers and booleans as text (YAML reads `alter: 20` as a number). */
function text(c: Checker, obj: Raw, key: string, required = false): string | undefined {
	const v = obj[key];
	if (v === undefined || v === null) {
		if (required) c.missing(key);
		return undefined;
	}
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	if (typeof v !== "string") {
		c.wrongType(key, "Text", v);
		return undefined;
	}
	const t = v.trim();
	if (!t) {
		if (required) c.error(key, "darf nicht leer sein");
		return undefined;
	}
	return t;
}

/** `[[Ziel|Alias]]` → { link: "Ziel", text: "Alias" }; plain text → { text }. */
export function wikiValue(v: string): { text: string; link?: string } {
	const m = /^\s*!?\[\[([^\]]+)\]\]\s*$/.exec(v);
	if (!m) return { text: v.trim() };
	const [target, alias] = m[1].split("|");
	const link = linkName(`[[${target}]]`);
	return { text: (alias ?? link).trim(), link };
}

/**
 * Value of a free field as text, whatever YAML made of it: lists joined with „ · “, maps as
 * „Schlüssel: Wert“; an unquoted wiki link (YAML reads [[Ziel]] as a nested list) becomes [[Ziel]] again.
 * The cards show it with clickable wiki links and URLs (richText), so new fields need no plugin change.
 */
export function freeText(v: unknown): string | undefined {
	if (v === null || v === undefined) return undefined;
	if (typeof v === "string") return v.trim() || undefined;
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	const d = dateText(v);
	if (d) return d;
	if (Array.isArray(v)) {
		if (v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") return `[[${v[0][0].trim()}]]`;
		return v.map(freeText).filter(Boolean).join(" · ") || undefined;
	}
	if (isObject(v))
		return (
			Object.entries(v)
				.map(([k, x]) => (freeText(x) ? `${k}: ${freeText(x)}` : undefined))
				.filter(Boolean)
				.join(" · ") || undefined
		);
	return undefined;
}

/** Label of a free field: first letter upper case, _ and - as spaces (takes-b → „Takes b“). */
export function freeLabel(key: string): string {
	const k = key.replace(/[_-]+/g, " ").trim();
	return k.charAt(0).toUpperCase() + k.slice(1);
}

/**
 * Keys a card does not know become free rows (label, value) instead of errors (Tobias 25.12.:
 * „die Suno-Card unterstützt noch keine freien Felder“), so new fields need no plugin change.
 */
export function freeFields(raw: Raw, known: Iterable<string>): PersonaLine[] {
	const set = new Set(known);
	const out: PersonaLine[] = [];
	for (const [k, v] of Object.entries(raw)) {
		if (set.has(k)) continue;
		const t = freeText(v);
		if (t) out.push([freeLabel(k), t]);
	}
	return out;
}

/** A map of label → text (also a list of one-key maps) as profile lines. */
function lineMap(c: Checker, key: string, v: unknown): PersonaLine[] {
	const out: PersonaLine[] = [];
	const add = (k: string, val: unknown, field: string) => {
		if (val === null || val === undefined || val === "") return;
		const t = freeText(val);
		if (t) out.push([k, t]);
		else c.wrongType(field, "Text", val);
	};
	if (isObject(v)) for (const [k, val] of Object.entries(v)) add(k, val, `${key}.${k}`);
	else if (Array.isArray(v))
		v.forEach((item, i) => {
			if (isObject(item)) for (const [k, val] of Object.entries(item)) add(k, val, `${key}[${i}].${k}`);
			else if (typeof item === "string" && item.includes(":")) {
				const at = item.indexOf(":");
				out.push([item.slice(0, at).trim(), item.slice(at + 1).trim()]);
			} else c.error(`${key}[${i}]`, `muss „Bezeichnung: Text“ sein, ist ${show(item)}`);
		});
	else if (v !== undefined && v !== null) c.wrongType(key, "eine Zuordnung Bezeichnung: Text", v);
	return out;
}

const HEX = /#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/i;
/** Six hex digits as the last word, without # (unquoted YAML cuts everything from „ #“ as a comment). */
const BARE_HEX = /(?:^|\s)([0-9a-f]{6})\s*$/i;

/** `staubiges Lila #9a86b8` (or `staubiges Lila 9a86b8`) → name and hex; a lone hex keeps it as name too. */
export function parseColor(v: string): PersonaColor {
	const m = HEX.exec(v);
	if (m) {
		const name = (v.slice(0, m.index) + v.slice(m.index + m[0].length)).trim();
		return { name: name || m[0], hex: m[0].toLowerCase() };
	}
	const b = BARE_HEX.exec(v);
	if (b) {
		const hex = `#${b[1].toLowerCase()}`;
		const name = v.slice(0, b.index).trim();
		return { name: name || hex, hex };
	}
	return { name: v.trim() };
}

export function parsePersona(raw: unknown): ParsedPersona {
	const issues: Issue[] = [];
	const c = new Checker(issues, PERSONA_KEY);
	if (!isObject(raw)) {
		c.wrongType("", "ein Objekt mit name, bild, konzept …", raw);
		return { issues };
	}
	const name = text(c, raw, "name", true);
	const lines: PersonaLine[] = [];
	for (const [key, label] of LINE_FIELDS) {
		const v = text(c, raw, key);
		if (v) lines.push([label, v]);
	}
	const farben: PersonaColor[] = [];
	const f = raw.farben;
	if (Array.isArray(f)) {
		f.forEach((item, i) => {
			if (typeof item === "string" && item.trim()) farben.push(parseColor(item));
			else c.error(`farben[${i}]`, `muss „Name #hex“ sein, ist ${show(item)}`);
		});
	} else if (typeof f === "string") {
		for (const part of f.split(",")) if (part.trim()) farben.push(parseColor(part));
	} else if (f !== undefined && f !== null) c.wrongType("farben", "eine Liste „Name #hex“", f);
	const bild = text(c, raw, "bild");
	const album = text(c, raw, "album");
	const persona: Persona = {
		name: name ?? "Persona",
		original: text(c, raw, "original"),
		bild: bild ? wikiValue(bild).link ?? bild : undefined,
		konzept: text(c, raw, "konzept"),
		kurz: text(c, raw, "kurz"),
		lines,
		stimme: lineMap(c, "stimme", raw.stimme),
		farben,
		zitat: text(c, raw, "zitat"),
		album: album ? wikiValue(album) : undefined,
		sunoStyle: text(c, raw, "suno-style"),
		status: text(c, raw, "status"),
		weitere: [...lineMap(c, "weitere", raw.weitere), ...freeFields(raw, PERSONA_FIELDS)],
	};
	return { persona, issues };
}

/* ----------------------------------------------------------------- album */

export const ALBUM_KEY = "albumkarte";

export interface Album {
	titel: string;
	/** Kind of release, key from RELEASE_TYPES or free text (default album) */
	typ: string;
	/** Release date as written (2026-12-16, 2026 …) */
	erschienen?: string;
	/** Persona note (link target) or plain text */
	interpret?: { text: string; link?: string };
	/** Link target of the cover image (without [[ ]]) */
	cover?: string;
	kurz?: string;
	konzept?: string;
	status?: string;
	farben: PersonaColor[];
	zitat?: string;
	/** Label → URL or text (playlists, repositories …) */
	links: PersonaLine[];
	weitere: PersonaLine[];
}

export interface ParsedAlbum {
	album?: Album;
	issues: Issue[];
}

const ALBUM_FIELDS = ["titel", "typ", "erschienen", "interpret", "cover", "kurz", "konzept", "status", "farben", "zitat", "links", "weitere"];

function colors(c: Checker, f: unknown): PersonaColor[] {
	const out: PersonaColor[] = [];
	if (Array.isArray(f)) {
		f.forEach((item, i) => {
			if (typeof item === "string" && item.trim()) out.push(parseColor(item));
			else c.error(`farben[${i}]`, `muss „Name #hex“ sein, ist ${show(item)}`);
		});
	} else if (typeof f === "string") {
		for (const part of f.split(",")) if (part.trim()) out.push(parseColor(part));
	} else if (f !== undefined && f !== null) c.wrongType("farben", "eine Liste „Name #hex“", f);
	return out;
}

/** Kinds of release, in the order the discography lists them. */
export const RELEASE_TYPES = [
	{ key: "album", label: "Album", group: "Alben", alias: ["lp", "studioalbum", "alben"] },
	{ key: "ep", label: "EP", group: "EPs", alias: ["eps", "mini-album"] },
	{ key: "single", label: "Single", group: "Singles", alias: ["singles"] },
	{ key: "compilation", label: "Compilation", group: "Compilations", alias: ["kompilation", "sampler", "best-of"] },
	{ key: "live", label: "Live", group: "Live", alias: ["livealbum", "live-album"] },
	{ key: "remix", label: "Remix", group: "Remixe", alias: ["remixe", "remixes"] },
	{ key: "demo", label: "Demo", group: "Demos", alias: ["demos"] },
] as const;

export function releaseKey(v: string): string {
	const k = v.trim().toLowerCase();
	return RELEASE_TYPES.find((t) => t.key === k || (t.alias as readonly string[]).includes(k))?.key ?? v.trim();
}

/** Label of a release kind for badges (unknown kinds as written). */
export function releaseLabel(typ: string): string {
	return RELEASE_TYPES.find((t) => t.key === typ)?.label ?? typ;
}

/** YAML dates come as Date objects from some parsers; keep them as YYYY-MM-DD. */
function dateText(v: unknown): string | undefined {
	return v instanceof Date && !isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : undefined;
}

/** 2026-12-16 → 16.12.2026, anything else as written. */
export function showDate(v: string): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
	return m ? `${m[3]}.${m[2]}.${m[1]}` : v;
}

export function parseAlbum(raw: unknown): ParsedAlbum {
	const issues: Issue[] = [];
	const c = new Checker(issues, ALBUM_KEY);
	if (!isObject(raw)) {
		c.wrongType("", "ein Objekt mit titel, interpret, cover …", raw);
		return { issues };
	}
	const titel = text(c, raw, "titel", true);
	const cover = text(c, raw, "cover");
	const interpret = text(c, raw, "interpret");
	const typRaw = text(c, raw, "typ");
	const typ = typRaw ? releaseKey(typRaw) : "album";
	if (typRaw && !RELEASE_TYPES.some((t) => t.key === typ))
		c.warn("typ", `unbekannte Art „${typRaw}“; bekannt: ${RELEASE_TYPES.map((t) => t.key).join(", ")}`);
	const album: Album = {
		titel: titel ?? "Album",
		typ,
		erschienen: dateText(raw.erschienen) ?? text(c, raw, "erschienen"),
		interpret: interpret ? wikiValue(interpret) : undefined,
		cover: cover ? wikiValue(cover).link ?? cover : undefined,
		kurz: text(c, raw, "kurz"),
		konzept: text(c, raw, "konzept"),
		status: text(c, raw, "status"),
		farben: colors(c, raw.farben),
		zitat: text(c, raw, "zitat"),
		links: lineMap(c, "links", raw.links),
		weitere: [...lineMap(c, "weitere", raw.weitere), ...freeFields(raw, ALBUM_FIELDS)],
	};
	return { album, issues };
}

/** A note next to the album note, with the frontmatter the track list needs. */
export interface TrackCandidate {
	path: string;
	/** File name without .md */
	name: string;
	album?: unknown;
	track?: unknown;
	version?: unknown;
	status?: unknown;
}

export interface AlbumTrack {
	path: string;
	title: string;
	/** `track` from the frontmatter, else the position in the list */
	nr: number;
	version?: string;
	status?: string;
}

const norm = (s: string) => s.trim().toLowerCase();

function plain(v: unknown): string | undefined {
	if (typeof v === "number") return String(v);
	return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/**
 * The songs of an album: notes whose `album` names the album (title, or a link to the
 * album note), without replaced versions (`(vN)`, `status: ersetzt`) and `_` notes.
 * Order: `track`, then the order in which the album note links the songs, then name.
 */
export function albumTracks(titel: string, albumNote: string, candidates: TrackCandidate[], linkOrder: string[]): AlbumTrack[] {
	const names = new Set([norm(titel), norm(albumNote)]);
	const order = new Map<string, number>();
	linkOrder.forEach((l, i) => {
		const k = norm(l);
		if (!order.has(k)) order.set(k, i);
	});
	const picked = candidates.filter((c) => {
		if (c.name.startsWith("_") || /\(v\d+\)$/i.test(c.name)) return false;
		if (norm(plain(c.status) ?? "") === "ersetzt") return false;
		const a = plain(c.album);
		if (!a) return false;
		const v = wikiValue(a);
		return names.has(norm(v.text)) || (!!v.link && names.has(norm(v.link.split("/").pop() ?? "")));
	});
	const num = (v: unknown): number | undefined => {
		const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
		return Number.isFinite(n) ? n : undefined;
	};
	const key = (c: TrackCandidate): [number, number] => {
		const t = num(c.track);
		if (t !== undefined) return [0, t];
		const o = order.get(norm(c.name));
		return o !== undefined ? [1, o] : [2, 0];
	};
	picked.sort((a, b) => {
		const [ka, kb] = [key(a), key(b)];
		return ka[0] - kb[0] || ka[1] - kb[1] || a.name.localeCompare(b.name, "de");
	});
	return picked.map((c, i) => {
		const v = plain(c.version);
		return {
			path: c.path,
			title: c.name.replace(/^\d{2,3}\s+/, ""),
			nr: num(c.track) ?? i + 1,
			version: v ? (/^\d+$/.test(v) ? `v${v}` : v) : undefined,
			status: plain(c.status),
		};
	});
}

/* ----------------------------------------------------------- diskografie */

/** A note with an `albumkarte`, as the discography sees it. */
export interface Release {
	path: string;
	/** File name without .md */
	name: string;
	album: Album;
	/** Path of the note the album's `interpret` link resolves to */
	interpretPath?: string;
	/** Number of songs found for it */
	songs: number;
}

export interface ReleaseGroup {
	typ: string;
	label: string;
	releases: Release[];
}

/**
 * The releases of one performer, grouped by kind (order of RELEASE_TYPES, unknown kinds
 * after them), each group by release date (undated last), then title.
 */
export function discography(personaPath: string, personaName: string, releases: Release[]): ReleaseGroup[] {
	const names = new Set([norm(personaName), norm(personaPath.split("/").pop()?.replace(/\.md$/i, "") ?? "")]);
	const mine = releases.filter((r) => {
		if (r.interpretPath) return r.interpretPath === personaPath;
		const i = r.album.interpret;
		return !!i && (names.has(norm(i.text)) || (!!i.link && names.has(norm(i.link.split("/").pop() ?? ""))));
	});
	const groups = new Map<string, Release[]>();
	for (const r of mine) {
		const list = groups.get(r.album.typ) ?? [];
		list.push(r);
		groups.set(r.album.typ, list);
	}
	const known = RELEASE_TYPES.map((t) => t.key as string);
	const keys = [...groups.keys()].sort((a, b) => {
		const [ia, ib] = [known.indexOf(a), known.indexOf(b)];
		return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, "de");
	});
	const sortKey = (r: Release) => {
		const d = r.album.erschienen?.trim();
		if (!d) return "";
		const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(d);
		return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : d;
	};
	return keys.map((typ) => ({
		typ,
		label: RELEASE_TYPES.find((t) => t.key === typ)?.group ?? typ,
		releases: groups.get(typ)!.sort((a, b) => {
			const [ka, kb] = [sortKey(a), sortKey(b)];
			if (!ka !== !kb) return ka ? -1 : 1;
			return (ka < kb ? -1 : ka > kb ? 1 : 0) || a.album.titel.localeCompare(b.album.titel, "de");
		}),
	}));
}

/** Options of the code block `diskografie` (all optional). */
export interface DiscographyBlock {
	/** Link target of the persona note (default: the note the block stands in) */
	interpret?: string;
	/** Only these kinds */
	typen: string[];
}

export function parseDiscography(raw: unknown): { block: DiscographyBlock; issues: Issue[] } {
	const issues: Issue[] = [];
	const c = new Checker(issues, "diskografie");
	const block: DiscographyBlock = { typen: [] };
	if (raw === null || raw === undefined) return { block, issues };
	if (!isObject(raw)) {
		c.wrongType("", "leer oder ein Objekt mit interpret, typen", raw);
		return { block, issues };
	}
	c.unknownKeys(raw, ["interpret", "typen"]);
	const i = text(c, raw, "interpret");
	if (i) block.interpret = wikiValue(i).link ?? i;
	const t = raw.typen;
	if (typeof t === "string") block.typen = t.split(",").map((x) => releaseKey(x)).filter(Boolean);
	else if (Array.isArray(t)) block.typen = t.filter((x) => typeof x === "string" && x.trim()).map((x) => releaseKey(x as string));
	else if (t !== undefined && t !== null) c.wrongType("typen", "eine Liste wie [album, single]", t);
	return { block, issues };
}

/* ------------------------------------------------------------ trackliste */

/** A row of the code block `trackliste`: a song or a section heading (act, side …). */
export type TracklistRow =
	| { kind: "abschnitt"; text: string; extra?: string }
	| {
			kind: "song";
			nr: string;
			/** Shown title */
			title: string;
			/** Link target of the song note */
			link?: string;
			/** Free columns: name → value */
			cells: Record<string, string>;
	  };

export interface Tracklist {
	titel?: string;
	/** Free columns in display order */
	spalten: string[];
	rows: TracklistRow[];
}

const TRACK_RESERVED = ["song", "nr", "titel", "abschnitt", "text"];

function cellText(v: unknown): string | undefined {
	if (v === null || v === undefined) return undefined;
	if (typeof v === "string") return v.trim() || undefined;
	if (typeof v === "number" || typeof v === "boolean") return String(v);
	const d = dateText(v);
	if (d) return d;
	if (Array.isArray(v) && v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") return `[[${v[0][0].trim()}]]`;
	if (Array.isArray(v)) return v.map((x) => cellText(x)).filter(Boolean).join(", ") || undefined;
	return undefined;
}

/**
 * Parses a `trackliste` block: a list (or `tracks:` with `spalten:` and `titel:`) of
 * songs (`song`, optional `nr`, `titel`, any further keys = columns) and sections
 * (`abschnitt`, optional `text`). Columns appear in the order of `spalten`, else in
 * the order they first occur; `nr` counts the songs unless given.
 */
export function parseTracklist(raw: unknown): { list: Tracklist; issues: Issue[] } {
	const issues: Issue[] = [];
	const c = new Checker(issues, "trackliste");
	const list: Tracklist = { spalten: [], rows: [] };
	let entries: unknown;
	let fixed: string[] | undefined;
	if (Array.isArray(raw)) entries = raw;
	else if (isObject(raw)) {
		c.unknownKeys(raw, ["titel", "spalten", "tracks"]);
		list.titel = text(c, raw, "titel");
		const sp = raw.spalten;
		if (typeof sp === "string") fixed = sp.split(",").map((x) => x.trim()).filter(Boolean);
		else if (Array.isArray(sp)) fixed = sp.map((x) => cellText(x)).filter((x): x is string => !!x);
		else if (sp !== undefined && sp !== null) c.wrongType("spalten", "eine Liste wie [Akt, Rolle]", sp);
		entries = raw.tracks;
		if (entries === undefined) c.missing("tracks");
	} else {
		c.wrongType("", "eine Liste von Songs oder ein Objekt mit tracks", raw);
		return { list, issues };
	}
	if (entries !== undefined && !Array.isArray(entries)) {
		c.wrongType("tracks", "eine Liste", entries);
		return { list, issues };
	}
	const seen: string[] = [];
	let count = 0;
	((entries as unknown[]) ?? []).forEach((e, i) => {
		const f = `[${i}]`;
		if (typeof e === "string" && e.trim()) {
			const v = wikiValue(e);
			count++;
			list.rows.push({ kind: "song", nr: String(count), title: v.text, link: v.link, cells: {} });
			return;
		}
		if (!isObject(e)) {
			c.wrongType(f, "ein Song (song: …) oder ein Abschnitt (abschnitt: …)", e);
			return;
		}
		const ab = cellText(e.abschnitt);
		if (ab) {
			list.rows.push({ kind: "abschnitt", text: ab, extra: cellText(e.text) });
			for (const k of Object.keys(e)) if (k !== "abschnitt" && k !== "text") c.warn(`${f}.${k}`, "bei einem Abschnitt nicht genutzt");
			return;
		}
		const song = cellText(e.song);
		if (!song) {
			c.missing(`${f}.song`, " (oder abschnitt)");
			return;
		}
		const v = wikiValue(song);
		count++;
		const nrGiven = cellText(e.nr);
		const cells: Record<string, string> = {};
		for (const [k, val] of Object.entries(e)) {
			if (TRACK_RESERVED.includes(k)) continue;
			const t = cellText(val);
			if (val !== null && val !== undefined && t === undefined) c.wrongType(`${f}.${k}`, "Text", val);
			if (t === undefined) continue;
			cells[k] = t;
			if (!seen.includes(k)) seen.push(k);
		}
		list.rows.push({ kind: "song", nr: nrGiven ?? String(count), title: cellText(e.titel) ?? v.text, link: v.link, cells });
	});
	list.spalten = fixed ?? seen;
	if (fixed) for (const k of seen) if (!fixed.includes(k)) c.warn(k, "Spalte steht nicht in spalten und wird nicht angezeigt");
	return { list, issues };
}

/** Status of a song note marked as release candidate from the track list (since 1.31.0). */
export const RC_STATUS = "rc";
/** Frontmatter key that keeps the status from before the RC mark, so a second click restores it. */
export const RC_PREVIOUS_KEY = "status-vorher";

export function isRcStatus(status: unknown): boolean {
	return typeof status === "string" && status.trim().toLowerCase() === RC_STATUS;
}

/**
 * Toggles the RC mark in a song note's frontmatter (mutates `fm`): sets `status: rc` and keeps
 * the old status under `status-vorher`, or, when already RC, restores that status (else
 * `entwurf`) and removes the key. Returns the new status.
 */
export function toggleRc(fm: Record<string, unknown>): string {
	if (isRcStatus(fm.status)) {
		const prev = fm[RC_PREVIOUS_KEY];
		const back = typeof prev === "string" && prev.trim() && !isRcStatus(prev) ? prev.trim() : "entwurf";
		fm.status = back;
		delete fm[RC_PREVIOUS_KEY];
		return back;
	}
	const cur = fm.status;
	if (typeof cur === "string" && cur.trim()) fm[RC_PREVIOUS_KEY] = cur.trim();
	else delete fm[RC_PREVIOUS_KEY];
	fm.status = RC_STATUS;
	return RC_STATUS;
}

/* ------------------------------------------------------------ bildprompt */

/** A prompt for image generation (code block `bildprompt`). */
export interface ImagePrompt {
	prompt: string;
	titel?: string;
	/** Avatar, Cover, Storyboard … */
	zweck?: string;
	/** 3:2, 1:1 … */
	format?: string;
	werkzeug?: string;
	negativ?: string;
	/** Link target of the persona note */
	persona?: string;
	/** Link targets of generated images */
	bilder: string[];
	status?: string;
	/** Fields the card does not know, as free rows */
	weitere?: PersonaLine[];
}

export interface ParsedImagePrompt {
	block: ImagePrompt;
	issues: Issue[];
}

const IMAGE_FIELDS = ["prompt", "titel", "zweck", "format", "werkzeug", "negativ", "persona", "bilder", "status"];

/**
 * Either YAML with `prompt` and the other fields, or just the prompt text (then the
 * whole block is the prompt, so a ```text block only needs a new language name).
 */
export function parseImagePrompt(parsed: unknown, source: string): ParsedImagePrompt {
	const issues: Issue[] = [];
	const c = new Checker(issues, "bildprompt");
	if (!isObject(parsed) || !("prompt" in parsed)) {
		const prompt = source.replace(/\r\n?/g, "\n").trim();
		if (!prompt) c.error("prompt", "fehlt: Prompt-Text oder YAML mit prompt");
		return { block: { prompt, bilder: [] }, issues };
	}
	const link = (v: string | undefined) => (v ? wikiValue(v).link ?? v : undefined);
	const bilder: string[] = [];
	const b = parsed.bilder;
	const addImage = (v: unknown, field: string) => {
		if (typeof v === "string" && v.trim()) bilder.push(link(v.trim())!);
		else c.error(field, `muss ein Wiki-Link sein, ist ${show(v)}`);
	};
	if (Array.isArray(b)) b.forEach((v, i) => addImage(v, `bilder[${i}]`));
	else if (b !== undefined && b !== null) addImage(b, "bilder");
	return {
		block: {
			prompt: text(c, parsed, "prompt", true) ?? "",
			titel: text(c, parsed, "titel"),
			zweck: text(c, parsed, "zweck"),
			format: text(c, parsed, "format"),
			werkzeug: text(c, parsed, "werkzeug"),
			negativ: text(c, parsed, "negativ"),
			persona: link(text(c, parsed, "persona")),
			bilder,
			status: text(c, parsed, "status"),
			weitere: freeFields(parsed, IMAGE_FIELDS),
		},
		issues,
	};
}

/* ------------------------------------------------------------------ suno */

export interface SunoBlock {
	style?: string;
	exclude?: string;
	model?: string;
	vocal?: string;
	weirdness?: number;
	styleInfluence?: number;
	audioInfluence?: number;
	title?: string;
	/** Link target of the persona note */
	persona?: string;
	/** Link target of the note whose `lyrics` block counts (missing = this note) */
	lyrics?: string;
	/** The prompt lyrics with metatags (since 1.28.0); without it the lyrics block counts */
	text?: string;
	/** generiert (input of a generation), überarbeitet (changed since, not generated yet), unklar */
	textStand?: string;
	voiceId?: string;
	/** Suno id of the chosen take (the recording the lyrics card belongs to) */
	takeId?: string;
	/** Reference track: wiki link or URL */
	referenz?: string;
	/** Fields the card does not know, as free rows (voice, takes-b …) */
	weitere?: PersonaLine[];
}

export const TEXT_STAND = ["generiert", "überarbeitet", "unklar"];

export interface ParsedSuno {
	block: SunoBlock;
	issues: Issue[];
}

const SUNO_FIELDS = ["style", "exclude", "model", "vocal", "weirdness", "style-influence", "audio-influence", "title", "persona", "lyrics", "text", "text-stand", "voice-id", "take-id", "referenz", "anmerkungen"];

function percent(c: Checker, obj: Raw, key: string): number | undefined {
	let v = obj[key];
	if (v === undefined || v === null) return undefined;
	if (typeof v === "string" && /^\s*\d+(\.\d+)?\s*%?\s*$/.test(v)) v = Number.parseFloat(v);
	if (typeof v !== "number" || !Number.isFinite(v)) {
		c.wrongType(key, "eine Zahl von 0 bis 100", v);
		return undefined;
	}
	if (v < 0 || v > 100) {
		c.error(key, `${v} liegt nicht zwischen 0 und 100`);
		return undefined;
	}
	return v;
}

export function parseSuno(raw: unknown): ParsedSuno {
	const issues: Issue[] = [];
	const c = new Checker(issues, "");
	const block: SunoBlock = {};
	if (raw === null || raw === undefined) {
		c.error("style", "Pflichtfeld fehlt: der Style-Prompt für Suno");
		return { block, issues };
	}
	if (!isObject(raw)) {
		c.wrongType("", "YAML mit style, exclude …", raw);
		return { block, issues };
	}
	block.style = text(c, raw, "style", true);
	block.exclude = text(c, raw, "exclude");
	block.model = text(c, raw, "model");
	const vocal = text(c, raw, "vocal");
	if (vocal && !["female", "male"].includes(vocal.toLowerCase())) c.error("vocal", `${show(vocal)} ist nicht erlaubt; erlaubt: female, male`);
	block.vocal = vocal;
	block.weirdness = percent(c, raw, "weirdness");
	block.styleInfluence = percent(c, raw, "style-influence");
	block.audioInfluence = percent(c, raw, "audio-influence");
	block.title = text(c, raw, "title");
	const persona = text(c, raw, "persona");
	if (persona) block.persona = wikiValue(persona).link ?? persona;
	const lyrics = text(c, raw, "lyrics");
	if (lyrics) block.lyrics = wikiValue(lyrics).link ?? lyrics;
	const own = text(c, raw, "text");
	if (own) block.text = own;
	if (block.text && block.lyrics) c.warn("text", "text und lyrics zugleich: die Karte nimmt text, lyrics: wird nicht gelesen");
	const stand = text(c, raw, "text-stand");
	if (stand) {
		if (!TEXT_STAND.includes(stand.toLowerCase())) c.warn("text-stand", `${show(stand)} ist unbekannt; erlaubt: ${TEXT_STAND.join(", ")}`);
		block.textStand = stand.toLowerCase();
	}
	const voice = text(c, raw, "voice-id");
	if (voice) block.voiceId = voice;
	const take = text(c, raw, "take-id");
	if (take) block.takeId = take;
	const ref = text(c, raw, "referenz");
	if (ref) block.referenz = ref;
	const free = freeFields(raw, SUNO_FIELDS);
	if (free.length) block.weitere = free;
	return { block, issues };
}

export interface SunoLimits {
	style: number;
	exclude: number;
	lyrics: number;
}

/**
 * Field limits of Suno by model (from third-party guides, Suno documents none):
 * v4.5 and newer 1,000 characters style/exclude and 5,000 lyrics, v4 and older 200 and 3,000.
 */
export function sunoLimits(model: string | undefined): SunoLimits {
	const m = /(\d+(?:\.\d+)?)/.exec(model ?? "");
	const v = m ? Number.parseFloat(m[1]) : Infinity;
	return v < 4.5 ? { style: 200, exclude: 200, lyrics: 3000 } : { style: 1000, exclude: 1000, lyrics: 5000 };
}

/* ---------------------------------------------------------------- lyrics */

/** Text and metatag pieces of one lyrics line (for highlighting the tags). */
export interface LyricsPiece {
	text: string;
	tag: boolean;
}

/** Splits a text into plain text and `[…]` metatags. */
export function lyricsPieces(s: string): LyricsPiece[] {
	const out: LyricsPiece[] = [];
	let at = 0;
	for (const m of s.matchAll(/\[[^\]\n]*\]/g)) {
		if (m.index! > at) out.push({ text: s.slice(at, m.index), tag: false });
		out.push({ text: m[0], tag: true });
		at = m.index! + m[0].length;
	}
	if (at < s.length) out.push({ text: s.slice(at), tag: false });
	return out;
}

/**
 * The lyrics without Suno metatags, as stanzas (the same stanzas as the lyrics card):
 * every `[…]` goes (own line or inside a line), round brackets and capitals stay.
 */
export function lyricsStanzas(text: string): string[] {
	return lyricsStructure(text).stanzas.map((st) => st.lines.map((l) => l.text).join("\n"));
}

/* --------------------------------------------- lyrics: syllables and rhyme */

const VOWELS = "aeiouyäöü";

/** Letters of a word, lower case, apostrophes and other marks removed. */
function letters(word: string): string {
	return word.toLowerCase().replace(/[^a-zäöüß]/g, "");
}

/**
 * Syllables of an English word, estimated from its spelling (vowel groups with the
 * common exceptions: silent e, -es, -ed, -ely, two-vowel groups like ia/io/ua).
 */
const SYLLABLE_EXCEPTIONS: Record<string, number> = {
	one: 1, once: 1, done: 1, gone: 1, none: 1, some: 1, come: 1, became: 2, become: 2, every: 2, evening: 2,
	being: 2, seeing: 2, people: 2, business: 2, different: 3, area: 3, idea: 3, real: 1, really: 2, poem: 2,
	quiet: 2, science: 2, lion: 2, are: 1, were: 1, here: 1, there: 1, where: 1, create: 2, created: 3, creating: 3, naive: 2, cruel: 2, fuel: 2, maybe: 2,
};
const COMPOUND_TAILS = ["one", "thing", "where", "body", "time", "times", "day", "how", "way", "more", "less", "self", "light", "night", "home"];

/** Apostrophes as typed: ' ’ ´ ` ʼ */
export const APOSTROPHES = "'’´`ʼ";

/**
 * A contracted word split into base and tail (I've → I + 've, didn't → did + n't). `extra` is true when the
 * tail is a syllable of its own (didn't, it'll, could've, boss's), false when it joins the base (I've, don't).
 */
export function contraction(word: string): { base: string; tail: string; extra: boolean } | undefined {
	const nt = /^(.*[a-zäöü])(n['’´`ʼ]t)$/i.exec(word);
	if (nt) return { base: nt[1], tail: nt[2], extra: /[^aeiouy]$/i.test(nt[1]) && !/^(ca|wo|do|ai|sha)$/i.test(nt[1]) };
	const m = /^(.*[a-zäöü])(['’´`ʼ](?:ve|ll|d|re|s|m))$/i.exec(word);
	if (!m) return undefined;
	const tail = m[2].slice(1).toLowerCase();
	const extra =
		tail === "s" ? /(s|x|z|ch|sh)$/i.test(m[1]) : tail === "re" || tail === "m" ? false : /[^aeiouy]$/i.test(m[1]);
	return { base: m[1], tail: m[2], extra };
}

export function syllables(word: string): number {
	const w = letters(word);
	if (!w) return 0;
	if (SYLLABLE_EXCEPTIONS[w] !== undefined) return SYLLABLE_EXCEPTIONS[w];
	const c = contraction(word);
	if (c) return syllables(c.base) + (c.extra ? 1 : 0);
	for (const tail of COMPOUND_TAILS)
		if (w.length > tail.length + 2 && w.endsWith(tail)) return syllables(w.slice(0, -tail.length)) + syllables(tail);
	const core = w.replace(/^y/, "");
	let n = (core.match(/[aeiouyäöü]+/g) ?? []).length;
	if (w.length > 3) {
		if (/[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) n--;
		else if (/[^aeiouysxz]es$/.test(w) && !/(ch|sh|c|g)es$/.test(w)) n--;
		else if (/[^aeiouytd]ed$/.test(w) || /[aeiou]yed$/.test(w)) n--;
		if (/[^aeiouy]ely$/.test(w)) n--;
	}
	n += (w.match(/(?<![tcs])i[ao]|(?<![gq])ua|eo/g) ?? []).length;
	return Math.max(1, n);
}

/** Round brackets are backing vocals; they only count when the whole line is one. */
function mainPart(line: string): string {
	const main = line.replace(/\([^)]*\)/g, " ").trim();
	return main || line.replace(/[()]/g, " ").trim();
}

/** Estimated syllables of a lyrics line (backing vocals in round brackets left out). */
export function lineSyllables(line: string): number {
	return mainPart(line)
		.split(/[\s\-–—/]+/)
		.reduce((n, word) => n + syllables(word), 0);
}

/** Spelling endings that sound alike, applied to the last word before comparing. */
const SOUND_RULES: [RegExp, string][] = [
	[/(oor|oar|ore)$/, "oor"],
	[/^(do|to|too|two|who|you|through)$/, "uu"],
	[/igh(t?)$/, "ai$1"],
	[/^([^aeiou]*)(y|ie)$/, "$1ai"],
	[/i([^aeiouy])e$/, "ai$1"],
	[/a([^aeiouy])e$/, "ei$1"],
	[/ai([^aeiouy]+)$/, "ei$1"],
	[/(ay|ey|eigh)$/, "ei"],
	[/o([^aeiouy])e$/, "ou$1"],
	[/oa([^aeiouy]+)$/, "ou$1"],
	[/(ow|oe|o)$/, "ou"],
	[/(oo|ue|ew)$/, "uu"],
	[/u([^aeiouy])e$/, "uu$1"],
	[/e([^aeiouy])e$/, "ii$1"],
	[/(ee|ea|y|ie)$/, "ii"],
	[/ea([^aeiouy]+)$/, "ii$1"],
	[/ck$/, "k"],
];

/** The sound of a line's ending as far as spelling tells: last vowel group and what follows. */
export function rhymeKey(line: string): string {
	const words = mainPart(line).split(/\s+/).map(letters).filter(Boolean);
	let w = words[words.length - 1] ?? "";
	if (w.length > 3 && /[^aeious]s$/.test(w)) w = w.slice(0, -1);
	for (const [re, rep] of SOUND_RULES)
		if (re.test(w)) {
			w = w.replace(re, rep);
			break;
		}
	const m = new RegExp(`[${VOWELS}]+[^${VOWELS}]*$`).exec(w);
	return m ? m[0] : w;
}

export interface LyricsLine {
	text: string;
	syllables: number;
	/** A, B, C … within the stanza; same letter = same ending; A′ = impure rhyme (only the vowel sounds alike) */
	rhyme: string;
	/** True when another line of the stanza shares the letter */
	rhymed: boolean;
}

/** The vowel sound a rhyme key starts with. */
function nucleus(key: string): string {
	return new RegExp(`^[${VOWELS}]+`).exec(key)?.[0] ?? "";
}

/** Rhyme letter without the impure mark: „A′“ → „A“. */
export function rhymeBase(letter: string): string {
	return letter.replace(/[′'’]$/, "");
}

/**
 * Letters for line endings: the same ending (as far as spelling tells) is a pure rhyme and
 * shares the letter; an ending with the same vowel sound but other consonants gets the
 * letter of the earlier line with ′ (impure rhyme); every other ending its own letter.
 */
export function rhymeScheme(lines: string[]): { rhyme: string; rhymed: boolean }[] {
	const keys = lines.map(rhymeKey);
	// Impure rhymes only between stressed endings (channel and sells share no stressed vowel).
	const strongEnd = lines.map((l) => {
		const words = mainPart(l).match(/[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-z]+)*/g) ?? [];
		const w = words[words.length - 1];
		if (!w) return false;
		const n = syllableParts(w).length;
		return n === 1 || stressOf(w, n) === n - 1;
	});
	const letterOf = new Map<string, string>();
	let next = 0;
	const out = keys.map((k, i) => {
		const known = letterOf.get(k);
		if (known !== undefined && k) return known;
		const v = nucleus(k);
		const j = v && strongEnd[i] ? keys.findIndex((x, n) => n < i && x !== k && strongEnd[n] && nucleus(x) === v) : -1;
		const letter = j >= 0 ? `${rhymeBase(letterOf.get(keys[j])!)}′` : String.fromCharCode(65 + (next++ % 26));
		letterOf.set(k, letter);
		return letter;
	});
	const count = new Map<string, number>();
	for (const l of out) count.set(rhymeBase(l), (count.get(rhymeBase(l)) ?? 0) + 1);
	return out.map((rhyme) => ({ rhyme, rhymed: (count.get(rhymeBase(rhyme)) ?? 0) > 1 }));
}

/** Each stanza's lines with estimated syllables and rhyme letters. */
export function lyricsAnalysis(stanzas: string[]): LyricsLine[][] {
	return stanzas.map((st) => {
		const lines = st.split("\n");
		const scheme = rhymeScheme(lines);
		return lines.map((text, i) => ({ text, syllables: lineSyllables(text), ...scheme[i] }));
	});
}

/* ------------------------------------------------ lyrics: syllables and stress */

/** The word cut into its syllables (as many as syllables() counts), spelling kept. */
export function syllableParts(word: string): string[] {
	const c = contraction(word);
	if (c && SYLLABLE_EXCEPTIONS[letters(word)] === undefined) {
		const parts = syllableParts(c.base);
		if (c.extra) parts.push(c.tail);
		else parts[parts.length - 1] += c.tail;
		return parts;
	}
	const n = syllables(word);
	const low = word.toLowerCase();
	const isV = (i: number) => /[aeiouyäöü]/.test(low[i]) && !(low[i] === "y" && (i === 0 || !/[a-zäöü]/.test(low[i - 1])) && /[aeiou]/.test(low[i + 1] ?? ""));
	// vowel groups as [start, end)
	const groups: [number, number][] = [];
	for (let i = 0; i < low.length; i++) {
		if (!isV(i)) continue;
		let j = i;
		while (j + 1 < low.length && isV(j + 1)) j++;
		groups.push([i, j + 1]);
		i = j;
	}
	if (groups.length <= 1 || n <= 1) return [word];
	// Too many groups (silent e, -es, -ed): join from the end; too few: split a two-vowel group.
	while (groups.length > n) {
		const last = groups.pop()!;
		groups[groups.length - 1][1] = last[1];
	}
	for (let g = 0; groups.length < n && g < groups.length; g++) {
		const [a, b] = groups[g];
		if (b - a >= 2) groups.splice(g, 1, [a, a + 1], [a + 1, b]);
	}
	const cuts: number[] = [];
	for (let g = 0; g + 1 < groups.length; g++) {
		const from = groups[g][1];
		const to = groups[g + 1][0];
		const cons = low.slice(from, to);
		let cut = to;
		if (cons.length === 0) cut = from;
		else if (cons.length === 1) cut = from;
		else if (/^(th|ch|sh|ph|wh|gh|ck|ng)$/.test(cons.slice(0, 2)) && cons.length === 2) cut = cons.startsWith("ck") || cons.startsWith("ng") ? to : from;
		else cut = from + 1;
		if (/['’]/.test(low.slice(cut - 1, cut))) cut--;
		cuts.push(cut);
	}
	const out: string[] = [];
	let at = 0;
	for (const c of cuts) {
		out.push(word.slice(at, c));
		at = c;
	}
	out.push(word.slice(at));
	return out.filter(Boolean);
}

/** Short words that are usually sung unstressed. */
const UNSTRESSED = new Set(
	("a an the i my me mine we us our you your you're i'm i've i'll i'd he him his she her they them their it its it's " +
		"to of in on at by for from with as into onto than then that this these those and or but so if nor " +
		"is am are was were be been do does did can could will would shall should may might must has have had " +
		"till 'til just there's what's who's oh").split(" "),
);

/** Words whose stress is not on the first syllable (0 = first). */
const STRESS_AT: Record<string, number> = {
	until: 1, about: 1, again: 1, alone: 1, away: 1, awake: 1, asleep: 1, alive: 1, apart: 1, ago: 1, above: 1, along: 1, among: 1,
	around: 1, against: 1, upon: 1, unless: 1, instead: 1, despite: 1, toward: 1, towards: 1, today: 1, tonight: 1, tomorrow: 1,
	forget: 1, forgot: 1, forgive: 1, believe: 1, before: 1, because: 1, become: 1, became: 1, below: 1, between: 1, beyond: 1,
	behind: 1, beneath: 1, besides: 1, enough: 1, without: 1, within: 1, myself: 1, yourself: 1, himself: 1, herself: 1, itself: 1,
	ourselves: 2, themselves: 1, hello: 1, return: 1, remember: 1, receive: 1, repeat: 1, replace: 1, reply: 1, report: 1,
	request: 1, regret: 1, release: 1, remain: 1, remind: 1, reveal: 1, escape: 1, exist: 1, explain: 1, embrace: 1, erase: 1,
	delete: 1, deny: 1, decide: 1, desire: 1, divide: 1, pretend: 1, prepare: 1, protect: 1, perhaps: 1, police: 1, machine: 1,
	guitar: 1, hotel: 1, appear: 1, disappear: 2, connect: 1, control: 1, collapse: 1, complete: 1, confess: 1, okay: 1,
	alright: 1, anymore: 3, anyone: 0, somebody: 0, nobody: 0, everybody: 0, inside: 1, outside: 1, undone: 1, unknown: 1,
	unseen: 1, untrue: 1, delay: 1, defeat: 1, demand: 1, depend: 1, describe: 1, destroy: 1, devour: 1, discover: 1,
	direct: 1, eleven: 1, emotion: 1, event: 1, exact: 1, exhale: 1, inhale: 1, ignore: 1, invite: 1, mistake: 1, obey: 1,
};

/** Stressed syllable of a word by the simple rules (function words unstressed). */
function stressOf(word: string, parts: number): number | undefined {
	const w = word.toLowerCase().replace(/[’´`ʼ]/g, "'").replace(/[^a-z']/g, "");
	const base = contraction(word)?.base.toLowerCase();
	if (parts === 1) return UNSTRESSED.has(w) || (base !== undefined && UNSTRESSED.has(base)) ? undefined : 0;
	// Initialisms split by hand into letters (T|V, D|J): the last letter carries the stress.
	if (/^[A-Z]{2,4}$/.test(word) && parts === word.length) return parts - 1;
	const at = STRESS_AT[w] ?? STRESS_AT[w.replace(/'s$|s$/, "")];
	if (at !== undefined) return Math.min(at, parts - 1);
	if (/(tion|sion|cian|tious|cious)s?$/.test(w)) return Math.max(0, parts - 2);
	return 0;
}

/** One syllable of a sung line, as a range of the clean line text. */
export interface LineSyllable {
	start: number;
	end: number;
	stressed: boolean;
}

/**
 * The syllables of a lyrics line (without metatags) with a first guess at the stress:
 * function words unstressed, other words stressed on the first syllable unless known
 * otherwise. Backing vocals in round brackets are left out unless the whole line is one.
 */
export function lineStress(line: string, splits: string[] = []): LineSyllable[] {
	const outside = line.replace(/\([^)]*\)/g, (m) => " ".repeat(m.length));
	const src = outside.trim() ? outside : line;
	const out: LineSyllable[] = [];
	const byHand = new Map(splits.map((x) => [splitKey(x), x.split("|").filter(Boolean)]));
	for (const m of src.matchAll(LYRIC_WORD)) {
		const hand = byHand.get(splitKey(m[0]));
		const parts = hand && hand.join("").length === m[0].length ? hand : syllableParts(m[0]);
		const stress = stressOf(m[0], parts.length);
		let at = m.index!;
		parts.forEach((p, i) => {
			out.push({ start: at, end: at + p.length, stressed: i === stress });
			at += p.length;
		});
	}
	return out;
}

/** A sung word: letters, joined by apostrophes (I've, didn't, rock'n'roll). */
export const LYRIC_WORD = /[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’´`ʼ][A-Za-zÀ-ÖØ-öø-ÿ]+)*/g;

/** Key of a word split by hand (T|V → tv, I´ve → i've): lower case, no |, one kind of apostrophe. */
export function splitKey(word: string): string {
	return word.replace(/\|/g, "").replace(/[’´`ʼ]/g, "'").toLowerCase();
}

/** The line with | between the syllables inside words (Ne|ver gon|na stop), as offered for editing by hand. */
export function syllableText(line: string, s: LineSyllable[]): string {
	const cuts = new Set(s.filter((sy, i) => i > 0 && s[i - 1].end === sy.start).map((sy) => sy.start));
	let out = "";
	for (let i = 0; i < line.length; i++) out += (cuts.has(i) ? "|" : "") + line[i];
	return out;
}

/** Stress pattern as text: x unstressed, / stressed. */
export function stressPattern(s: LineSyllable[]): string {
	return s.map((x) => (x.stressed ? "/" : "x")).join("");
}

/** One sung line of a stanza: the text without metatags and the line as written. */
export interface LyricsTextLine {
	text: string;
	raw: string;
	/** Line number in the lyrics block (from 0) */
	at: number;
	/** Own-line metatags right before this line inside the stanza ([Whisper] …) */
	lead?: string[];
}

/** A stanza with the metatags on their own lines before it and its section, if one is named. */
export interface LyricsStanza {
	/** Verse 1, Chorus, Bridge … from the last section tag before (or at the start of) the stanza */
	section?: string;
	/** Sections without sung lines right before it (Intro, Interlude …): the earlier section tags */
	before?: string[];
	/** Own-line metatags before the stanza, as written */
	tags: string[];
	lines: LyricsTextLine[];
}

export interface LyricsStructure {
	stanzas: LyricsStanza[];
	/** Own-line metatags after the last stanza ([End] …) */
	end: string[];
	/** Sections without sung lines after the last stanza (Outro, Fade out …; not End) */
	after: string[];
}

const SECTION_WORD =
	/^(intro|verse|strophe|pre[- ]?chorus|chorus|post[- ]?chorus|hook|refrain|bridge|breakdown|break|drop|interlude|outro|instrumental|solo|guitar solo|spoken( word)?|rap|build([- ]?up)?|end|fade( out)?|coda)\b/i;

/** „Verse 1“ from „[Verse 1 - close-mic, soft]“; undefined when the tag names no section. */
export function sectionName(tag: string): string | undefined {
	const inner = tag.replace(/^\[|\]$/g, "").trim();
	if (!SECTION_WORD.test(inner)) return undefined;
	return inner.split(/\s+[-–—|]\s+|\s*[:|,(]\s*/)[0].trim() || undefined;
}

/**
 * The lyrics in stanzas as the lyrics card shows them, keeping the metatags. A stanza ends
 * at a section tag (Verse, Hook, Bridge …), at blank lines without any metatag, and at own-line
 * tags before a line in `starts` (sections set by hand). Other own-line tags ([Whisper], [Drums enter …]),
 * with or without blank lines around them, stay inside the stanza as `lead` of the next
 * line. Own-line tags before a stanza go to its `tags` (after the last one to `end`),
 * inline tags stay in `raw`.
 */
export function lyricsStructure(text: string, starts?: Set<string>): LyricsStructure {
	const stanzas: LyricsStanza[] = [];
	let cur: LyricsStanza | null = null;
	let gapTags: string[] = [];
	let gapBlank = false;
	let gapSection = false;
	text.replace(/\r\n?/g, "\n").split("\n").forEach((rawLine, at) => {
		const raw = rawLine.trim();
		const clean = raw.replace(/\[[^\]\n]*\]/g, "").trim();
		if (clean === "") {
			const tags = raw.match(/\[[^\]\n]*\]/g);
			if (tags) {
				gapTags.push(...tags);
				if (tags.some((t) => sectionName(t))) gapSection = true;
			} else gapBlank = true;
			return;
		}
		const text = clean.replace(/\s{2,}/g, " ");
		const line: LyricsTextLine = { text, raw, at };
		if (cur && !gapSection && !(gapBlank && !gapTags.length) && !(gapTags.length && starts?.has(text))) {
			if (gapTags.length) line.lead = gapTags;
		} else {
			if (cur) stanzas.push(cur);
			const next: LyricsStanza = { tags: gapTags, lines: [] };
			const lead = /^\s*(\[[^\]\n]*\])/.exec(raw);
			// Several section tags before a stanza: the last one is its section, the others have no sung lines (Intro → Verse 1).
			const named = [...gapTags, ...(lead ? [lead[1]] : [])].map(sectionName).filter((n): n is string => !!n);
			if (named.length) next.section = named[named.length - 1];
			if (named.length > 1) next.before = named.slice(0, -1);
			cur = next;
		}
		cur.lines.push(line);
		gapTags = [];
		gapBlank = false;
		gapSection = false;
	});
	if (cur) stanzas.push(cur);
	const after = gapTags.map(sectionName).filter((n): n is string => !!n && !/^end$/i.test(n));
	return { stanzas, end: gapTags, after };
}

/** The lyrics as Suno gets them: line breaks normalised, outer blank lines removed. */
export function lyricsForSuno(text: string): string {
	return text.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").replace(/\s+$/, "");
}

/** Fenced code blocks of a note (``` or ~~~, at least three, closing fence at least as long). */
/** Same code block content, ignoring line endings and trailing whitespace. */
export function sameBlock(a: string, b: string): boolean {
	const norm = (s: string) => s.replace(/\r\n?/g, "\n").trimEnd();
	return norm(a) === norm(b);
}

export function findCodeBlocks(note: string, lang: string): string[] {
	const out: string[] = [];
	const lines = note.replace(/\r\n?/g, "\n").split("\n");
	let fence: string | null = null;
	let mine = false;
	let pad = 0;
	let buf: string[] = [];
	for (const line of lines) {
		if (fence === null) {
			const m = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
			if (m) {
				fence = m[1];
				mine = m[2] === lang;
				pad = m[0].indexOf(m[1]);
				buf = [];
			}
			continue;
		}
		const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
		if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
			if (mine) out.push(buf.join("\n"));
			fence = null;
			continue;
		}
		// The indentation of the fence is not part of the content.
		if (mine) buf.push(line.slice(Math.min(pad, line.length - line.trimStart().length)));
	}
	return out;
}

/** First `lyrics` block of a note, or undefined. */
export function findLyrics(note: string): string | undefined {
	return findCodeBlocks(note, "lyrics")[0];
}
