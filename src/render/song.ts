/**
 * Cards for songs and personas: the persona profile (frontmatter `persona`), the
 * Suno card (code block `suno`) and the lyrics card (code block `lyrics`).
 */
import type { Issue } from "../model/check";
import { NoteRef, noteRef } from "../model/index";
import {
	Album,
	AlbumTrack,
	ImagePrompt,
	Persona,
	PersonaColor,
	ReleaseGroup,
	SunoBlock,
	Tracklist,
	isRcStatus,
	lyricsForSuno,
	lyricsPieces,
	lyricsStanzas,
	releaseLabel,
	showDate,
	sunoLimits,
	syllableText,
	wikiValue,
} from "../model/song";
import {
	AnnotatedLyrics,
	Annotation,
	AnnotationKind,
	AnnotationState,
	EMPTY_NOTES,
	LyricsNotes,
	annotateLyrics,
	lineSegments,
	soundWord,
	type SongLine,
} from "../model/annotations";
import { SongCard, SongConnection, SongRevision, versionLabel } from "../model/songcard";
import { diffLyrics, formatTime, isTimeTag, lineTime } from "../model/lyricsblock";
import { el, txt } from "./dom";
import type { RenderEnv } from "./env";
import { icon, issuesView } from "./common";

/** Where the profile stands: right of the text, across the top, or as a folded row (phone). */
export type PersonaMode = "side" | "top" | "row";

/** An image the host resolved from a wiki link. */
export interface ImageRef {
	src: string;
	/** Opens the image in Obsidian */
	target?: NoteRef;
}

/** Round button that copies `value` and shows „Kopiert“ for a moment. */
function copyButton(parent: HTMLElement, value: () => string, env: RenderEnv, label: string): HTMLElement {
	const b = el(parent, "span", { cls: "hv-sg-copy", title: label, attr: { role: "button", tabindex: "0", "aria-label": label } });
	icon(b, env, "copy", "hv-icon hv-icon-xs");
	let timer = 0;
	const run = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
		void env.copy(value()).then(() => {
			b.classList.add("is-copied");
			b.setAttribute("data-copied", "Kopiert");
			const win = b.ownerDocument.defaultView;
			if (win) {
				win.clearTimeout(timer);
				timer = win.setTimeout(() => b.classList.remove("is-copied"), 1200);
			}
		});
	};
	b.addEventListener("click", run);
	b.addEventListener("keydown", (e) => {
		if (e.key === "Enter" || e.key === " ") run(e);
	});
	return b;
}

/** Character counter `711 / 1000`, orange above the limit. */
function counter(parent: HTMLElement, n: number, limit: number): HTMLElement {
	const over = n > limit;
	return el(parent, "span", {
		cls: `hv-sg-count${over ? " is-over" : ""}`,
		text: `${n.toLocaleString("de-DE")} / ${limit.toLocaleString("de-DE")}`,
		title: over ? `${n - limit} Zeichen über der Grenze; Suno schneidet den Rest ohne Warnung ab` : "Zeichen / Grenze in Suno",
	});
}

/** Text box with a copy button in the corner. */
function copyBox(parent: HTMLElement, value: string, env: RenderEnv, label: string): HTMLElement {
	const box = el(parent, "div", "hv-sg-box");
	el(box, "div", { cls: "hv-sg-box-text", text: value });
	copyButton(box, () => value, env, label);
	return box;
}

function image(parent: HTMLElement, img: ImageRef | undefined, cls: string, alt: string, env: RenderEnv, placeholder = "user-round"): HTMLElement {
	if (!img) {
		const ph = el(parent, "div", `${cls} is-missing`);
		icon(ph, env, placeholder, "hv-icon");
		return ph;
	}
	const i = el(parent, "img", { cls, attr: { src: img.src, alt, loading: "lazy" } });
	if (img.target) env.bindOpen(i, img.target);
	return i;
}

/* --------------------------------------------------------------- persona */

function personaHead(parent: HTMLElement, p: Persona): void {
	const head = el(parent, "div", "hv-pe-head");
	const name = el(head, "div", { cls: "hv-pe-name", text: p.name });
	if (p.original) el(name, "span", { cls: "hv-pe-orig", text: p.original });
	if (p.kurz) el(head, "div", { cls: "hv-pe-kurz", text: p.kurz });
	if (p.konzept || p.status) {
		const badges = el(head, "div", "hv-pe-badges");
		if (p.konzept) el(badges, "span", { cls: "hv-badge hv-pe-konzept", text: p.konzept });
		if (p.status) el(badges, "span", { cls: "hv-badge", text: p.status });
	}
}

function personaFields(parent: HTMLElement, p: Persona, env: RenderEnv): void {
	const rows: [string, (dd: HTMLElement) => void][] = [];
	for (const [label, value] of p.lines) rows.push([label, (dd) => richText(dd, value, env)]);
	for (const [label, value] of p.stimme) rows.push([label.charAt(0).toUpperCase() + label.slice(1), (dd) => richText(dd, value, env)]);
	if (p.farben.length)
		rows.push([
			"Farben",
			(dd) => {
				const sw = el(dd, "div", "hv-pe-swatches");
				for (const f of p.farben) {
					if (f.hex) {
						const s = el(sw, "span", { cls: "hv-pe-swatch", title: f.name === f.hex ? f.hex : `${f.name} ${f.hex}`, attr: { "aria-label": f.name } });
						s.style.background = f.hex;
					} else el(sw, "span", { cls: "hv-pe-swatch-text", text: f.name });
				}
			},
		]);
	if (p.album) {
		const album = p.album;
		rows.push([
			"Album",
			(dd) => {
				const target = album.link ? env.resolveName?.(album.link) : undefined;
				if (target) env.link(dd, target, album.text);
				else txt(dd, album.text);
			},
		]);
	}
	for (const [label, value] of p.weitere) rows.push([label, (dd) => richText(dd, value, env)]);
	if (!rows.length) return;
	const dl = el(parent, "dl", "hv-pe-fields");
	for (const [label, fill] of rows) {
		el(dl, "dt", { text: label });
		fill(el(dl, "dd"));
	}
}

function personaStyle(parent: HTMLElement, p: Persona, env: RenderEnv): void {
	if (!p.sunoStyle) return;
	const style = p.sunoStyle;
	const d = el(parent, "details", { cls: "hv-sg-fold", attr: { "data-hv-key": "persona-style" } });
	const s = el(d, "summary", "hv-sg-fold-sum");
	icon(s, env, "audio-waveform", "hv-icon hv-icon-xs");
	el(s, "span", { cls: "hv-sg-fold-title", text: "Suno-Style der Persona" });
	el(s, "span", { cls: "hv-sg-count", text: `${style.length.toLocaleString("de-DE")} Z.` });
	icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	copyBox(el(d, "div", "hv-sg-fold-body"), style, env, "Style kopieren");
}

/**
 * The persona profile. `side` and `top` show everything (image above or left),
 * `row` is a folded line with a thumbnail that opens into the full profile.
 */
export function renderPersona(
	parent: HTMLElement,
	p: Persona,
	issues: Issue[],
	env: RenderEnv,
	mode: PersonaMode,
	img?: ImageRef,
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note hv-pe-root");
	const errors = issues.some((i) => i.severity === "error");
	const fill = (card: HTMLElement) => {
		image(card, img, "hv-pe-img", p.name, env);
		const body = el(card, "div", "hv-pe-body");
		const main = el(body, "div", "hv-pe-main");
		personaHead(main, p);
		personaFields(main, p, env);
		if (p.zitat) el(main, "blockquote", { cls: "hv-pe-quote", text: p.zitat });
		issuesView(main, issues, "persona", env);
		personaStyle(body, p, env);
	};
	if (mode === "row") {
		const d = el(root, "details", { cls: `hv-card hv-pe is-row${errors ? " has-errors" : ""}`, attr: { "data-hv-key": "persona" } });
		const s = el(d, "summary", "hv-pe-row");
		image(s, img, "hv-pe-thumb", p.name, env);
		const t = el(s, "div", "hv-pe-row-text");
		const n = el(t, "div", { cls: "hv-pe-row-name", text: p.name });
		if (p.original) el(n, "span", { cls: "hv-pe-orig", text: p.original });
		el(t, "div", { cls: "hv-pe-row-sub", text: ["Persona", p.konzept, p.album?.text !== p.konzept ? p.album?.text : undefined].filter(Boolean).join(" · ") });
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		fill(el(d, "div", "hv-pe-row-body"));
		return root;
	}
	const wrap = el(root, "div", "hv-pe-wrap");
	fill(el(wrap, "div", `hv-card hv-pe is-${mode}${errors ? " has-errors" : ""}`));
	return root;
}

/* ----------------------------------------------------------------- album */

function swatches(parent: HTMLElement, farben: PersonaColor[]): void {
	const sw = el(parent, "div", "hv-pe-swatches");
	for (const f of farben) {
		if (f.hex) {
			const s = el(sw, "span", { cls: "hv-pe-swatch", title: f.name === f.hex ? f.hex : `${f.name} ${f.hex}`, attr: { "aria-label": f.name } });
			s.style.background = f.hex;
		} else el(sw, "span", { cls: "hv-pe-swatch-text", text: f.name });
	}
}

/** `https://…` as a link, anything else as text. */
/**
 * Text of a free field with its links: wiki links ([[Ziel|Alias]], also with a path) open the note,
 * URLs open in the browser; the rest stays text (Tobias 23.12.: extra fields showed raw [[…]]).
 */
function richText(parent: HTMLElement, value: string, env: RenderEnv): void {
	const parts = value.split(/(!?\[\[[^\]\n]+\]\]|https?:\/\/[^\s<>"]+)/g);
	for (const part of parts) {
		if (!part) continue;
		if (/^!?\[\[/.test(part)) {
			const w = wikiValue(part);
			const target = w.link ? env.resolveName?.(w.link) : undefined;
			if (target) env.link(parent, target, w.text);
			else el(parent, "span", { cls: "hv-song-link-title is-missing", text: w.text, title: "Notiz nicht gefunden" });
		} else if (/^https?:\/\//.test(part)) {
			// Punctuation right after a URL belongs to the sentence (…/notiz, Album).
			const tail = /[.,;:!?)]+$/.exec(part)?.[0] ?? "";
			urlOrText(parent, part.slice(0, part.length - tail.length));
			if (tail) txt(parent, tail);
		} else txt(parent, part);
	}
}

/** Free fields as chips (Suno, Bild-Prompt): label, then the value with clickable links. */
function freeKnobs(row: HTMLElement, free: [string, string][], env: RenderEnv): void {
	for (const [k, v] of free) {
		const chip = el(row, "span", "hv-sg-knob is-free");
		txt(chip, `${k} `);
		richText(el(chip, "b"), v, env);
	}
}

function urlOrText(parent: HTMLElement, value: string): void {
	if (/^https?:\/\/\S+$/.test(value)) {
		let host = value;
		try {
			host = new URL(value).hostname.replace(/^www\./, "");
		} catch {
			// keep the URL as label
		}
		el(parent, "a", { cls: "external-link", text: host, attr: { href: value, target: "_blank", rel: "noopener" } });
	} else txt(parent, value);
}

function albumTrackList(parent: HTMLElement, tracks: AlbumTrack[], env: RenderEnv, folded: boolean): void {
	const d = el(parent, "details", { cls: "hv-sg-fold hv-al-tracks", attr: { "data-hv-key": "album-tracks", ...(folded ? {} : { open: "" }) } });
	const s = el(d, "summary", "hv-sg-fold-sum");
	icon(s, env, "list-music", "hv-icon hv-icon-xs");
	el(s, "span", { cls: "hv-sg-fold-title", text: "Trackliste" });
	el(s, "span", { cls: "hv-sg-count", text: tracks.length === 1 ? "1 Song" : `${tracks.length} Songs` });
	icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	const body = el(d, "div", "hv-sg-fold-body");
	if (!tracks.length) {
		el(body, "div", { cls: "hv-al-empty", text: "Keine Songnotiz mit diesem Album im Ordner." });
		return;
	}
	const ol = el(body, "ol", "hv-al-list");
	for (const tr of tracks) {
		const li = el(ol, "li", "hv-al-track");
		el(li, "span", { cls: "hv-al-nr", text: String(tr.nr).padStart(2, "0") });
		env.link(el(li, "span", "hv-al-title"), noteRef(tr.path), tr.title);
		const meta = [tr.version, tr.status && tr.status !== "entwurf" ? tr.status : undefined].filter(Boolean).join(" · ");
		if (meta) el(li, "span", { cls: "hv-al-meta", text: meta });
	}
}

/**
 * The album profile, laid out like the persona: cover, title, performer, fields and
 * the track list read from the song notes next to the album note.
 */
export function renderAlbum(
	parent: HTMLElement,
	a: Album,
	issues: Issue[],
	env: RenderEnv,
	mode: PersonaMode,
	tracks: AlbumTrack[],
	cover?: ImageRef,
	interpret?: PersonaRef,
	/** The note has its own trackliste card: the short list starts folded. */
	tracksFolded = false,
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note hv-pe-root hv-al-root");
	const kind = releaseLabel(a.typ);
	const errors = issues.some((i) => i.severity === "error");
	const performer = interpret?.name ?? a.interpret?.text;
	const fill = (card: HTMLElement) => {
		image(card, cover, "hv-pe-img hv-al-cover", a.titel, env, "disc-3");
		const body = el(card, "div", "hv-pe-body");
		const main = el(body, "div", "hv-pe-main");
		const head = el(main, "div", "hv-pe-head");
		el(head, "div", { cls: "hv-pe-name", text: a.titel });
		if (a.kurz) el(head, "div", { cls: "hv-pe-kurz", text: a.kurz });
		const badges = el(head, "div", "hv-pe-badges");
		el(badges, "span", { cls: "hv-badge hv-pe-konzept", text: kind });
		if (a.konzept) el(badges, "span", { cls: "hv-badge", text: a.konzept });
		if (a.status) el(badges, "span", { cls: "hv-badge", text: a.status });
		const rows: [string, (dd: HTMLElement) => void][] = [];
		if (interpret || a.interpret)
			rows.push([
				"Interpret",
				(dd) => {
					if (interpret) personaChip(dd, interpret, env);
					else txt(dd, a.interpret!.text);
				},
			]);
		if (a.erschienen) rows.push(["Erschienen", (dd) => txt(dd, showDate(a.erschienen!))]);
		if (a.farben.length) rows.push(["Farben", (dd) => swatches(dd, a.farben)]);
		for (const [label, value] of a.links) rows.push([label, (dd) => richText(dd, value, env)]);
		for (const [label, value] of a.weitere) rows.push([label, (dd) => richText(dd, value, env)]);
		if (rows.length) {
			const dl = el(main, "dl", "hv-pe-fields");
			for (const [label, f] of rows) {
				el(dl, "dt", { text: label });
				f(el(dl, "dd"));
			}
		}
		if (a.zitat) el(main, "blockquote", { cls: "hv-pe-quote", text: a.zitat });
		issuesView(main, issues, "albumkarte", env);
		albumTrackList(body, tracks, env, tracksFolded);
	};
	if (mode === "row") {
		const d = el(root, "details", { cls: `hv-card hv-pe hv-al is-row${errors ? " has-errors" : ""}`, attr: { "data-hv-key": "album" } });
		const s = el(d, "summary", "hv-pe-row");
		image(s, cover, "hv-pe-thumb", a.titel, env, "disc-3");
		const t = el(s, "div", "hv-pe-row-text");
		el(t, "div", { cls: "hv-pe-row-name", text: a.titel });
		el(t, "div", { cls: "hv-pe-row-sub", text: [kind, performer, `${tracks.length} Songs`].filter(Boolean).join(" · ") });
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		fill(el(d, "div", "hv-pe-row-body"));
		return root;
	}
	const wrap = el(root, "div", "hv-pe-wrap");
	fill(el(wrap, "div", `hv-card hv-pe hv-al is-${mode}${errors ? " has-errors" : ""}`));
	return root;
}

/* ------------------------------------------------------------- songkarte */

/** What the song card shows beside its own block (from the note and the vault). */
export interface SongCardContext {
	title: string;
	version?: string;
	status?: string;
	track?: string;
	album?: { text: string; target?: NoteRef };
	interpret?: PersonaRef;
	image?: ImageRef;
	revisions: (SongRevision & { aktuell: boolean; target?: NoteRef })[];
	/** Connections written in this card, link resolved */
	out: { conn: SongConnection; target?: NoteRef }[];
	/** Songs whose card names this song */
	in: { from: NoteRef; title: string; art?: string; notiz?: string }[];
}

/**
 * The song profile (frontmatter songkarte), laid out like persona and album: kind and
 * state, description, connections to other songs both ways, revisions, free rows and
 * free sections.
 */
export function renderSongCard(parent: HTMLElement, card: SongCard, issues: Issue[], env: RenderEnv, mode: PersonaMode, ctx: SongCardContext): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note hv-pe-root hv-song-root");
	const errors = issues.some((i) => i.severity === "error");
	const name = card.titel ?? ctx.title;
	const sec = (main: HTMLElement, label: string, count?: number) => {
		const s = el(main, "div", "hv-song-sec");
		const h = el(s, "div", "hv-song-sec-head");
		el(h, "span", { cls: "hv-sg-label", text: label });
		if (count !== undefined) el(h, "span", { cls: "hv-sg-count", text: String(count) });
		return s;
	};
	const fill = (box: HTMLElement) => {
		if (ctx.image) image(box, ctx.image, "hv-pe-img hv-song-img", name, env, "music");
		const main = el(box, "div", "hv-pe-main");
		const head = el(main, "div", "hv-pe-head");
		el(head, "div", { cls: "hv-pe-name", text: name });
		if (card.kurz) el(head, "div", { cls: "hv-pe-kurz", text: card.kurz });
		const badges = el(head, "div", "hv-pe-badges");
		for (const a of card.art) el(badges, "span", { cls: "hv-badge hv-pe-konzept", text: a });
		if (ctx.version) el(badges, "span", { cls: "hv-badge", text: versionLabel(ctx.version) });
		if (ctx.status) el(badges, "span", { cls: "hv-badge", text: ctx.status });
		if (!badges.firstChild) badges.remove();
		const rows: [string, (dd: HTMLElement) => void][] = [];
		if (ctx.interpret) rows.push(["Interpret", (dd) => personaChip(dd, ctx.interpret!, env)]);
		if (ctx.album)
			rows.push([
				"Album",
				(dd) => {
					if (ctx.album!.target) env.link(dd, ctx.album!.target, ctx.album!.text);
					else txt(dd, ctx.album!.text);
					if (ctx.track) txt(dd, ` · Track ${ctx.track}`);
				},
			]);
		else if (ctx.track) rows.push(["Track", (dd) => txt(dd, ctx.track!)]);
		for (const [label, value] of card.zeilen) rows.push([label, (dd) => richText(dd, value, env)]);
		if (rows.length) {
			const dl = el(main, "dl", "hv-pe-fields");
			for (const [label, f] of rows) {
				el(dl, "dt", { text: label });
				f(el(dl, "dd"));
			}
		}
		if (card.beschreibung) richText(el(main, "div", "hv-song-desc"), card.beschreibung, env);
		if (ctx.out.length || ctx.in.length) {
			const s = sec(main, "Verbindungen", ctx.out.length + ctx.in.length);
			const ul = el(s, "ul", "hv-song-links");
			const item = (dir: "out" | "in", title: string, target: NoteRef | undefined, art?: string, notiz?: string) => {
				const li = el(ul, "li", `hv-song-link is-${dir}`);
				icon(li, env, dir === "out" ? "arrow-right" : "arrow-left", "hv-icon hv-icon-xs");
				const t = el(li, "div", "hv-song-link-text");
				const line = el(t, "div", "hv-song-link-line");
				if (art) el(line, "span", { cls: "hv-song-link-art", text: art });
				if (target) env.link(el(line, "span", "hv-song-link-title"), target, title);
				else el(line, "span", { cls: "hv-song-link-title is-missing", text: title, title: "Notiz nicht gefunden" });
				if (dir === "in") el(line, "span", { cls: "hv-song-link-dir", text: "verweist hierher" });
				if (notiz) el(t, "div", { cls: "hv-song-link-note", text: notiz });
			};
			for (const o of ctx.out) item("out", o.target?.name && !o.conn.song.text ? o.target.name : o.conn.song.text, o.target, o.conn.art, o.conn.notiz);
			for (const i of ctx.in) item("in", i.title, i.from, i.art, i.notiz);
		}
		if (ctx.revisions.length) {
			// All versions side by side in one wrapping row (current one highlighted, older ones as links);
			// only versions with a date or a note get a line of their own below (Tobias 23.12.).
			const s = sec(main, "Revisionen", ctx.revisions.length);
			const row = el(s, "div", "hv-song-revs-row");
			for (const r of ctx.revisions) {
				const chip = el(row, "span", `hv-song-rev-chip${r.aktuell ? " is-current" : ""}`);
				if (r.target && !r.aktuell) env.link(chip, r.target, r.version);
				else txt(chip, r.version);
				if (r.aktuell) el(chip, "span", { cls: "hv-song-rev-meta", text: " aktuell" });
				const hint = [r.datum ? showDate(r.datum) : "", r.notiz ?? ""].filter(Boolean).join(" · ");
				if (hint) chip.title = hint;
			}
			const told = ctx.revisions.filter((r) => r.notiz || r.datum);
			if (told.length) {
				const ol = el(s, "ol", "hv-song-revs");
				for (const r of told) {
					const li = el(ol, "li", `hv-song-rev${r.aktuell ? " is-current" : ""}`);
					el(li, "span", { cls: "hv-song-rev-v", text: r.version });
					const t = el(li, "div", "hv-song-rev-text");
					if (r.datum) el(t, "span", { cls: "hv-song-rev-meta", text: showDate(r.datum) });
					if (r.notiz) el(t, "div", { cls: "hv-song-rev-note", text: r.notiz });
				}
			}
		}
		if (card.notizen.length) {
			const s = sec(main, "Notizen");
			const ul = el(s, "ul", "hv-song-notes");
			for (const n of card.notizen) richText(el(ul, "li"), n, env);
		}
		for (const [title, value] of card.abschnitte) {
			const s = sec(main, title);
			richText(el(s, "div", "hv-song-desc"), value, env);
		}
		issuesView(main, issues, "songkarte", env);
	};
	if (mode === "row") {
		const d = el(root, "details", { cls: `hv-card hv-pe hv-song is-row${errors ? " has-errors" : ""}`, attr: { "data-hv-key": "song" } });
		const s = el(d, "summary", "hv-pe-row");
		image(s, ctx.image, "hv-pe-thumb", name, env, "music");
		const t = el(s, "div", "hv-pe-row-text");
		el(t, "div", { cls: "hv-pe-row-name", text: name });
		el(t, "div", { cls: "hv-pe-row-sub", text: [card.art.join(", "), ctx.version ? versionLabel(ctx.version) : "", ctx.interpret?.name].filter(Boolean).join(" · ") });
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		fill(el(d, "div", "hv-pe-row-body"));
		return root;
	}
	const wrap = el(root, "div", "hv-pe-wrap");
	fill(el(wrap, "div", `hv-card hv-pe hv-song is-${mode}${ctx.image ? "" : " no-img"}${errors ? " has-errors" : ""}`));
	return root;
}

/* ----------------------------------------------------------- diskografie */

export interface DiscographyItem {
	target: NoteRef;
	cover?: ImageRef;
}

/** All releases of a performer, grouped by kind (Alben, EPs, Singles …). */
export function renderDiscography(
	parent: HTMLElement,
	performer: string,
	groups: ReleaseGroup[],
	resolve: (path: string) => DiscographyItem,
	issues: Issue[],
	env: RenderEnv,
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const card = el(root, "div", `hv-card hv-sg hv-disco${issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-sg-head");
	icon(el(head, "span", "hv-sg-logo"), env, "library", "hv-icon");
	const ht = el(head, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: "Diskografie" });
	const total = groups.reduce((n, g) => n + g.releases.length, 0);
	el(ht, "div", { cls: "hv-sg-sub", text: `${performer} · ${total === 1 ? "1 Veröffentlichung" : `${total} Veröffentlichungen`}` });
	if (!total) el(card, "div", { cls: "hv-al-empty hv-disco-empty", text: `Noch keine Notiz mit albumkarte und interpret ${performer}.` });
	for (const g of groups) {
		const sec = el(card, "div", "hv-sg-sec hv-disco-group");
		const line = el(sec, "div", "hv-sg-sec-head");
		el(line, "span", { cls: "hv-sg-label", text: g.label });
		el(line, "span", { cls: "hv-sg-count", text: String(g.releases.length) });
		const grid = el(sec, "div", "hv-disco-grid");
		for (const r of g.releases) {
			const { target, cover } = resolve(r.path);
			const item = el(grid, "div", "hv-disco-item");
			const img = image(item, cover, "hv-disco-cover", r.album.titel, env, "disc-3");
			env.bindOpen(img, target);
			const t = el(item, "div", "hv-disco-text");
			env.link(el(t, "div", "hv-disco-title"), target, r.album.titel);
			const meta = [r.album.erschienen ? showDate(r.album.erschienen) : undefined, r.songs === 1 ? "1 Song" : `${r.songs} Songs`, r.album.status]
				.filter(Boolean)
				.join(" · ");
			el(t, "div", { cls: "hv-disco-meta", text: meta });
			if (r.album.kurz) el(t, "div", { cls: "hv-disco-kurz", text: r.album.kurz });
		}
	}
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);
	return root;
}

/* ------------------------------------------------------------ trackliste */

/** The fixed RC column of the track list (since 1.31.0): reads and toggles `status` in the song note. */
export interface TracklistRc {
	/** Current status of the song note */
	status(target: NoteRef): string | undefined;
	/** Marks the note as RC or takes the mark back */
	toggle(target: NoteRef): void;
}

/** The track list of a release with freely chosen columns and section rows. */
export function renderTracklist(
	parent: HTMLElement,
	list: Tracklist,
	title: string,
	resolve: (link: string) => NoteRef | undefined,
	issues: Issue[],
	env: RenderEnv,
	rc?: TracklistRc,
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const card = el(root, "div", `hv-card hv-sg hv-trk${issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-sg-head");
	icon(el(head, "span", "hv-sg-logo"), env, "list-music", "hv-icon");
	const ht = el(head, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: "Trackliste" });
	const songs = list.rows.filter((r) => r.kind === "song").length;
	el(ht, "div", { cls: "hv-sg-sub", text: [list.titel ?? title, songs === 1 ? "1 Song" : `${songs} Songs`].join(" · ") });

	const table = el(el(card, "div", "hv-trk-wrap"), "table", "hv-trk-table");
	const hr = el(el(table, "thead"), "tr");
	el(hr, "th", { cls: "hv-trk-nr", text: "#" });
	el(hr, "th", { text: "Song" });
	for (const col of list.spalten) el(hr, "th", { text: col });
	if (rc) el(hr, "th", { cls: "hv-trk-rc", text: "RC", title: "Release Candidate: Klick setzt den Status der Songnotiz" });
	const cols = list.spalten.length + 2 + (rc ? 1 : 0);
	const tbody = el(table, "tbody");
	for (const row of list.rows) {
		const tr = el(tbody, "tr", row.kind === "abschnitt" ? "hv-trk-section" : "hv-trk-song");
		if (row.kind === "abschnitt") {
			const td = el(tr, "td", { attr: { colspan: String(cols) } });
			el(td, "span", { cls: "hv-trk-section-title", text: row.text });
			if (row.extra) el(td, "span", { cls: "hv-trk-section-text", text: row.extra });
			continue;
		}
		el(tr, "td", { cls: "hv-trk-nr", text: /^\d+$/.test(row.nr) ? row.nr.padStart(2, "0") : row.nr });
		const song = el(tr, "td", "hv-trk-title");
		const target = row.link ? resolve(row.link) : undefined;
		if (target) env.link(song, target, row.title);
		else el(song, "span", { cls: row.link ? "hv-trk-missing" : "", text: row.title, title: row.link ? `Notiz nicht gefunden: ${row.link}` : "" });
		for (const col of list.spalten) {
			const v = row.cells[col];
			const td = el(tr, "td", { cls: v ? "" : "is-empty", attr: { "data-label": col } });
			if (v) richText(td, v, env);
		}
		if (rc) {
			const td = el(tr, "td", "hv-trk-rc");
			if (target) {
				const status = rc.status(target);
				const on = isRcStatus(status);
				const b = el(td, "span", { cls: `hv-trk-rc-mark${on ? " is-on" : ""}`, text: "RC", attr: { "aria-pressed": String(on) } });
				clickable(b, on ? "RC zurücknehmen" : `Als Release Candidate markieren${status ? ` (jetzt: ${status})` : ""}`, () => rc.toggle(target));
			}
		}
	}
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);
	return root;
}

/* ------------------------------------------------------------------ suno */

export interface LyricsSource {
	/** The lyrics text with metatags (undefined = not found) */
	text?: string;
	/** Note the text comes from when it is not this note */
	from?: NoteRef;
	/** Why there is no text */
	problem?: string;
	/** The text is the suno block's own `text` (since 1.28.0), not the lyrics block */
	own?: boolean;
}

/** Comments and suggestions on the prompt text (Suno card); suggestions change only the prompt. */
export interface PromptNotes {
	notes: LyricsNotes;
	issues: Issue[];
	edit?: LyricsEdit;
	view?: Partial<LyricsView>;
	onView?: (view: LyricsView) => void;
}

const STAND_LABEL: Record<string, string> = { generiert: "Generierungseingabe", überarbeitet: "überarbeitet, noch nicht generiert", unklar: "Herkunft unklar" };

export interface PersonaRef {
	name: string;
	target?: NoteRef;
	thumb?: ImageRef;
}

function personaChip(parent: HTMLElement, p: PersonaRef, env: RenderEnv): void {
	const chip = el(parent, p.target ? "a" : "span", "hv-sg-chip");
	if (p.thumb) el(chip, "img", { cls: "hv-sg-chip-img", attr: { src: p.thumb.src, alt: "" } });
	else icon(chip, env, "user-round", "hv-icon hv-icon-xs");
	el(chip, "span", { text: p.name });
	if (p.target) env.bindOpen(chip, p.target);
}

function lyricsRaw(parent: HTMLElement, text: string): void {
	const pre = el(parent, "div", "hv-sg-raw");
	for (const piece of lyricsPieces(text)) {
		if (piece.tag) el(pre, "span", { cls: "hv-sg-tag", text: piece.text });
		else txt(pre, piece.text);
	}
}

/** The Suno card: style, exclude, sliders and the shared lyrics (folded, with metatags). */
export function renderSuno(
	parent: HTMLElement,
	block: SunoBlock,
	issues: Issue[],
	title: string,
	lyrics: LyricsSource,
	env: RenderEnv,
	persona?: PersonaRef,
	prompt?: PromptNotes,
	referenz?: { target?: NoteRef; url?: string },
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const card = el(root, "div", `hv-card hv-sg hv-suno${issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const limits = sunoLimits(block.model);

	const head = el(card, "div", "hv-sg-head");
	icon(el(head, "span", "hv-sg-logo"), env, "audio-waveform", "hv-icon");
	const ht = el(head, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: "Suno-Prompt" });
	el(ht, "div", { cls: "hv-sg-sub", text: [block.title ?? title, block.model].filter(Boolean).join(" · ") });
	if (persona) personaChip(head, persona, env);

	const field = (label: string, value: string, limit: number) => {
		const sec = el(card, "div", "hv-sg-sec");
		const line = el(sec, "div", "hv-sg-sec-head");
		el(line, "span", { cls: "hv-sg-label", text: label });
		counter(line, value.length, limit);
		copyBox(sec, value, env, `${label} kopieren`);
	};
	if (block.style) field("Style", block.style, limits.style);
	if (block.exclude) field("Exclude Styles", block.exclude, limits.exclude);

	const knobs: [string, string][] = [];
	if (block.vocal) knobs.push(["Vocal Gender", block.vocal.charAt(0).toUpperCase() + block.vocal.slice(1).toLowerCase()]);
	if (block.weirdness !== undefined) knobs.push(["Weirdness", `${block.weirdness} %`]);
	if (block.styleInfluence !== undefined) knobs.push(["Style Influence", `${block.styleInfluence} %`]);
	if (block.audioInfluence !== undefined) knobs.push(["Audio Influence", `${block.audioInfluence} %`]);
	if (block.title) knobs.push(["Title", block.title]);
	if (block.voiceId) knobs.push(["Voice-ID", block.voiceId]);
	if (block.takeId) knobs.push(["Take", block.takeId]);
	const free = block.weitere ?? [];
	if (knobs.length || block.referenz || free.length) {
		const row = el(card, "div", "hv-sg-knobs");
		for (const [k, v] of knobs) {
			const chip = el(row, "span", "hv-sg-knob");
			txt(chip, `${k} `);
			el(chip, "b", { text: v });
		}
		if (block.referenz) {
			const chip = el(row, referenz?.url ? "a" : "span", "hv-sg-knob");
			txt(chip, "Referenz ");
			const plain = block.referenz.replace(/^\[\[|\]\]$/g, "").replace(/^https?:\/\/(www\.)?/i, "");
			const name = referenz?.target?.name ?? (plain.length > 36 ? `${plain.slice(0, 35)}…` : plain);
			if (referenz?.url) {
				chip.setAttribute("href", referenz.url);
				chip.setAttribute("target", "_blank");
				chip.setAttribute("rel", "noopener");
				el(chip, "b", { text: name });
			} else if (referenz?.target) env.link(chip, referenz.target, name);
			else el(chip, "b", { text: name });
		}
		freeKnobs(row, free, env);
	}
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);

	const d = el(card, "details", { cls: "hv-sg-fold hv-sg-lyrics", attr: { "data-hv-key": "suno-lyrics" } });
	const s = el(d, "summary", "hv-sg-fold-sum");
	icon(s, env, "align-left", "hv-icon hv-icon-xs");
	const t = el(s, "span", "hv-sg-fold-title");
	txt(t, "Lyrics ");
	el(t, "span", { cls: "hv-faint", text: lyrics.from ? `aus ${lyrics.from.name}` : lyrics.own ? "Prompt mit Metatags" : "mit Metatags, aus dem lyrics-Block" });
	if (lyrics.own && block.textStand) el(t, "span", { cls: `hv-sg-stand is-${block.textStand === "überarbeitet" ? "ueberarbeitet" : block.textStand}`, text: STAND_LABEL[block.textStand] ?? block.textStand });
	if (lyrics.text !== undefined) {
		const text = lyricsForSuno(lyrics.text);
		const open = prompt?.notes.anmerkungen.filter((a) => a.status === "offen").length ?? 0;
		if (open) el(s, "span", { cls: "hv-lyr-toggle-count", text: String(open), title: `${open} offene Anmerkungen zum Prompt` });
		counter(s, text.length, limits.lyrics);
		copyButton(s, () => text, env, "Lyrics mit Metatags kopieren");
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		const fb = el(d, "div", "hv-sg-fold-body");
		if (lyrics.own && prompt) renderLyrics(fb, text, title, env, undefined, prompt.view, prompt.onView, prompt.notes, prompt.edit, prompt.issues, { mode: "prompt" });
		else {
			lyricsRaw(fb, text);
			if (!lyrics.own && !lyrics.from) el(fb, "div", { cls: "hv-faint hv-sg-hint", text: "Der Prompt steht noch im lyrics-Block. Seit 1.28.0 gehört er als text: in den suno-Block; dann zeigt die Lyrics-Karte die gesungene Fassung." });
		}
	} else {
		el(s, "span", { cls: "hv-sg-count is-over", text: "fehlt" });
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		el(el(d, "div", "hv-sg-fold-body"), "div", { cls: "hv-empty", text: lyrics.problem ?? "Kein lyrics-Block in dieser Notiz." });
	}
	return root;
}

/* ---------------------------------------------------------------- lyrics */

/** What the lyrics card shows besides the text (toggles in its head, remembered by the host). */
export interface LyricsView {
	gliederung: boolean;
	metatags: boolean;
	reim: boolean;
	silben: boolean;
	anmerkungen: boolean;
	klang: boolean;
	betonung: boolean;
	zeiten: boolean;
	abweichungen: boolean;
}

export const LYRICS_VIEW_OFF: LyricsView = { gliederung: false, metatags: false, reim: false, silben: false, anmerkungen: false, klang: false, betonung: false, zeiten: false, abweichungen: false };

/** One-off actions of the lyrics card (the host writes the note); missing ones are not offered. */
export interface LyricsActions {
	/** Copy the Suno prompt into the sung version (once, with or without metatags) */
	fromPrompt?: () => void;
	/** Make the sung version the next prompt version (old note to _archive) */
	toPrompt?: () => void;
	importLrc?: () => void;
	exportLrc?: () => void;
	/** Start a new sung version for the take chosen in the suno block */
	newTake?: () => void;
	/** Assign this version (that has no take yet) to the chosen take */
	assignTake?: () => void;
	/** Tapped times, by written line (`at`) */
	saveTimes?: (times: Map<number, number>) => void;
}

/** What the lyrics card needs besides the text since 1.28.0. */
export interface LyricsExtra {
	/** prompt: the prompt text inside the Suno card (metatags always shown, only comments and suggestions) */
	mode?: "lyrics" | "prompt";
	/** The Suno prompt, for „Abweichungen“ */
	prompt?: string;
	/** Take of this sung version, and the take chosen in the suno block */
	take?: string;
	chosenTake?: string;
	actions?: LyricsActions;
	/** Playable URL of the recording (for tapping times) */
	audioUrl?: string;
	/** Name of the recording file */
	audioName?: string;
}

/** The analysis layers under „Analyse ▾“. */
const ANALYSIS: [keyof LyricsView, string, string][] = [
	["reim", "Reim", "Endreime: gleicher Buchstabe = reiner Reim, A′ = unreiner Reim (Schätzung nach der Schreibweise)"],
	["silben", "Silben", "Silbenzahl je Zeile (Begleitstimmen in Klammern zählen nicht)"],
	["klang", "Klang", "Wörter, die klanglich zusammengehören (Binnenreim, Assonanz, Alliteration …), farbig verbunden"],
	["betonung", "Betonung", "Betonte Silben und das Betonungsmuster je Zeile (Vorschlag nach einfachen Regeln, per Klick korrigierbar)"],
	["abweichungen", "Abweichungen zum Prompt", "Was gesungen anders ist als im Suno-Prompt: wiederholte, neue und ausgelassene Zeilen (Metatags zählen nicht)"],
];

/**
 * What the reader can change from the lyrics card; the host writes it to the note (the
 * `annotationen` block, a suggestion also into the lyrics block). Line indexes are those
 * of songLines; ranges are in the line text without metatags.
 */
export interface LyricsEdit {
	/** A new annotation; for a stilmittel over several lines `toIndex` is the last line */
	annotate(index: number, start: number, end: number, art: AnnotationKind, toIndex?: number): void;
	edit(id: string): void;
	accept(id: string): void;
	setStatus(id: string, status: AnnotationState): void;
	remove(id: string): void;
	/** Section of a stanza set by hand, with the sections without sung lines before it */
	section(index: number, current: string | undefined, manual: boolean, before?: string[], manualBefore?: boolean): void;
	rhyme(index: number, current: string, manual: boolean): void;
	/** Put a passage into a sound group */
	connect(index: number, start: number, end: number): void;
	/** Change a sound group; with `passage` that passage was clicked */
	sound(group: string, passage?: number): void;
	/** Flip the stress of one syllable of a line */
	stress(index: number, syllable: number, meter: string): void;
	/** Split or join the syllables of a line by hand (T|V, I've) and set its stress pattern */
	syllables(index: number, shownSplit: string, meter: string, manual: boolean): void;
}

/** Small toggle chip in a card head; does not open or close the card. */
function toggleChip(parent: HTMLElement, label: string, title: string, on: boolean, flip: (on: boolean) => void): HTMLElement {
	const b = el(parent, "span", { cls: `hv-lyr-toggle${on ? " is-on" : ""}`, text: label, title, attr: { role: "button", tabindex: "0", "aria-pressed": String(on) } });
	const run = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
		const next = !b.classList.contains("is-on");
		b.classList.toggle("is-on", next);
		b.setAttribute("aria-pressed", String(next));
		flip(next);
	};
	b.addEventListener("click", run);
	b.addEventListener("keydown", (e) => {
		if (e.key === "Enter" || e.key === " ") run(e);
	});
	return b;
}

/** Makes an element act as a button (click, Enter, Space). */
function clickable(e: HTMLElement, title: string, run: () => void) {
	e.classList.add("is-clickable");
	e.setAttribute("role", "button");
	e.setAttribute("tabindex", "0");
	e.title = title;
	e.addEventListener("click", (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		run();
	});
	e.addEventListener("keydown", (ev) => {
		if (ev.key === "Enter" || ev.key === " ") {
			ev.preventDefault();
			run();
		}
	});
}

const STATE_LABEL: Record<AnnotationState, string> = { offen: "offen", übernommen: "übernommen", erledigt: "erledigt", verworfen: "verworfen" };

/** Place in the clean line text of a DOM position inside a line's text element. */
function cleanOffset(textEl: HTMLElement, node: Node, offset: number, len: number): number {
	let seg: HTMLElement | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement);
	if (seg === textEl) {
		const child = textEl.childNodes[offset] as HTMLElement | undefined;
		return child?.dataset?.c !== undefined ? Number(child.dataset.c) : len;
	}
	while (seg && seg.parentElement !== textEl && seg !== textEl) seg = seg.parentElement;
	if (!seg || seg === textEl || seg.dataset.c === undefined) return len;
	const c = Number(seg.dataset.c);
	return seg.dataset.kind === "c" && node.nodeType === Node.TEXT_NODE ? c + offset : c;
}

/** The annotation list under the lyrics: open ones with their actions, stilmittel, the rest folded. */
function annotationList(parent: HTMLElement, notes: LyricsNotes, view: AnnotatedLyrics, issues: Issue[], env: RenderEnv, edit?: LyricsEdit, prompt = false) {
	const box = el(parent, "div", "hv-lyr-notes");
	const isDevice = (a: Annotation) => a.art === "stilmittel";
	const open = notes.anmerkungen.filter((a) => a.status === "offen" && !isDevice(a));
	const done = notes.anmerkungen.filter((a) => a.status !== "offen" && !isDevice(a));
	const devices = notes.anmerkungen.filter(isDevice);
	const head = el(box, "div", "hv-lyr-notes-head");
	el(head, "span", { cls: "hv-sg-label", text: open.length ? `Anmerkungen (${open.length} offen)` : "Anmerkungen" });
	if (edit) el(head, "span", { cls: "hv-lyr-notes-hint", text: prompt ? "Text markieren → Kommentar oder Vorschlag; Übernehmen ändert nur den Prompt" : "Text markieren → Kommentar, Vorschlag oder Stilmittel (auch über mehrere Zeilen); Übernehmen ändert nur die gesungene Fassung" });
	const card = () => parent.closest(".hv-lyr");
	const hot = (id: string, on: boolean) => {
		card()?.querySelectorAll(`.hv-lyr-mark[data-ann~="${id}"]`).forEach((m) => m.classList.toggle("is-hot", on));
		const span = view.devices.find((x) => x.id === id);
		if (span)
			for (let i = span.from; i <= span.to; i++) card()?.querySelector(`.hv-lyr-line[data-line="${i}"]`)?.classList.toggle("is-device-hot", on);
	};
	const buttons = (row: HTMLElement) => {
		const acts = el(row, "div", "hv-lyr-note-acts");
		return (label: string, run: () => void, cls = "") => {
			const b = el(acts, "button", { cls: `hv-lyr-note-btn${cls ? ` ${cls}` : ""}`, text: label });
			b.addEventListener("click", (e) => {
				e.preventDefault();
				run();
			});
		};
	};
	const item = (parent: HTMLElement, a: Annotation) => {
		const row = el(parent, "div", { cls: `hv-lyr-note is-${a.art} is-${a.status === "übernommen" ? "uebernommen" : a.status}`, attr: { "data-ann": a.id } });
		const top = el(row, "div", "hv-lyr-note-top");
		el(top, "span", { cls: "hv-lyr-note-kind", text: a.art === "vorschlag" ? "Vorschlag" : a.art === "stilmittel" ? a.typ ?? "Stilmittel" : "Kommentar" });
		const quote = el(top, "span", "hv-lyr-note-quote");
		el(quote, "span", { cls: "hv-lyr-note-old", text: a.bis ? `„${a.zeile}“ … „${a.bis}“` : `„${a.stelle ?? a.zeile}“` });
		if (a.art === "vorschlag" && a.ersatz !== undefined) {
			txt(quote, " → ");
			el(quote, "span", { cls: "hv-lyr-note-new", text: a.ersatz ? `„${a.ersatz}“` : "(streichen)" });
		}
		if (a.notiz) el(row, "div", { cls: "hv-lyr-note-text", text: a.notiz });
		const meta = el(row, "div", "hv-lyr-note-meta");
		const where = a.stelle ? `Zeile „${a.zeile}“${a.nr ? ` (${a.nr}.)` : ""}` : a.nr ? `${a.nr}. Vorkommen` : "";
		const bits = [where, a.status !== "offen" ? STATE_LABEL[a.status] : "", a.datum ? showDateShort(a.datum) : "", a.von ? `von ${a.von}` : ""].filter(Boolean);
		if (view.orphans.includes(a.id)) bits.unshift(a.nr === 0 ? "Zeile wurde gestrichen" : "Zeile steht nicht mehr im Text");
		txt(meta, bits.join(" · "));
		row.addEventListener("mouseenter", () => hot(a.id, true));
		row.addEventListener("mouseleave", () => hot(a.id, false));
		if (!edit) return;
		const btn = buttons(row);
		if (a.art === "stilmittel") {
			btn("Bearbeiten", () => edit.edit(a.id));
			btn("Entfernen", () => edit.remove(a.id));
		} else if (a.status === "offen") {
			if (a.art === "vorschlag") btn("Übernehmen", () => edit.accept(a.id), "mod-cta");
			btn(a.art === "vorschlag" ? "Verwerfen" : "Erledigt", () => edit.setStatus(a.id, a.art === "vorschlag" ? "verworfen" : "erledigt"));
			btn("Bearbeiten", () => edit.edit(a.id));
		} else if (a.status !== "übernommen") btn("Wieder öffnen", () => edit.setStatus(a.id, "offen"));
	};
	if (!open.length && !devices.length && !done.length) el(box, "div", { cls: "hv-empty", text: edit ? "Noch keine Anmerkungen. Markiere Text in den Lyrics." : "Keine Anmerkungen." });
	for (const a of open) item(box, a);
	if (devices.length) {
		const h = el(box, "div", "hv-lyr-notes-head hv-lyr-devices-head");
		el(h, "span", { cls: "hv-sg-label", text: `Stilmittel (${devices.length})` });
		// By stanza, in the order of the text.
		const lineOf = (a: Annotation) => view.devices.find((x) => x.id === a.id)?.from ?? Number.MAX_SAFE_INTEGER;
		let stanza = -2;
		for (const a of [...devices].sort((x, y) => lineOf(x) - lineOf(y))) {
			const from = lineOf(a);
			const st = from === Number.MAX_SAFE_INTEGER ? -1 : view.lines[from].stanza;
			if (st !== stanza) {
				stanza = st;
				const name = st >= 0 ? view.stanzas[st].section ?? `Strophe ${st + 1}` : "Ohne Zeile";
				el(box, "div", { cls: "hv-lyr-devices-stanza", text: name });
			}
			item(box, a);
		}
	}
	if (done.length) {
		const d = el(box, "details", { cls: "hv-lyr-notes-done", attr: { "data-hv-key": "lyrics-notes-done" } });
		el(d, "summary", { text: `Erledigt (${done.length})` });
		for (const a of done) item(d, a);
	}
	const manual = notes.gliederung.length + notes.reime.length + notes.betonung.length;
	if (manual)
		el(box, "div", {
			cls: "hv-lyr-notes-manual",
			text: `Von Hand gesetzt: ${[
				notes.gliederung.length ? `${notes.gliederung.length}× Gliederung` : "",
				notes.reime.length ? `${notes.reime.length}× Reim` : "",
				notes.betonung.length ? `${notes.betonung.length}× Betonung` : "",
			]
				.filter(Boolean)
				.join(", ")}`,
		});
	if (issues.length) issuesView(el(box, "div", "hv-lyr-notes-issues"), issues, "", env);
}

/** Obsidian colour of each sound group slot (hv-klang-0 … 6). Pink belongs to Betonung and never stands for a sound group (Tobias 18.12.). */
const KLANG_COLORS = ["cyan", "orange", "green", "purple", "yellow", "blue", "red"];

/** Class of the n-th sound group: its own colour; from the 8th group on the colours repeat with a dashed, then dotted underline. */
function klangClass(n: number): string {
	const round = Math.floor(n / KLANG_COLORS.length) % 3;
	return `hv-klang-${n % KLANG_COLORS.length}${round ? ` is-round-${round}` : ""}`;
}

/** Legend of the sound groups (shown with „Klang“): colour, kind, sound, words (marked part in bold). */
function soundLegend(parent: HTMLElement, notes: LyricsNotes, edit?: LyricsEdit, lines: SongLine[] = []) {
	const box = el(parent, "div", "hv-lyr-klang");
	const head = el(box, "div", "hv-lyr-notes-head");
	el(head, "span", { cls: "hv-sg-label", text: "Klang" });
	if (edit) el(head, "span", { cls: "hv-lyr-notes-hint", text: "Wort, Silbe oder Buchstaben markieren → Verbinden; ein Wort kann in mehreren Gruppen stehen" });
	if (!notes.klang.length) {
		el(box, "div", { cls: "hv-empty", text: edit ? "Noch keine Klanggruppen. Markiere ein Wort und wähle „Verbinden“." : "Keine Klanggruppen." });
		return;
	}
	const list = el(box, "div", "hv-lyr-klang-list");
	notes.klang.forEach((g, i) => {
		const chip = el(list, "span", `hv-lyr-klang-chip ${klangClass(i)}`);
		el(chip, "b", { text: g.art });
		if (g.laut) txt(chip, ` ${g.laut}`);
		const words = el(chip, "span", { cls: "hv-lyr-klang-words" });
		g.stellen.forEach((p, n) => {
			txt(words, n ? " / " : " ");
			// Part of a word (syllable, letters): show the word with the part in bold.
			const w = soundWord(lines, p);
			if (w && (w.before || w.after)) {
				txt(words, w.before);
				el(words, "b", { cls: "hv-lyr-klang-part", text: w.part });
				txt(words, w.after);
			} else txt(words, p.stelle);
		});
		chip.addEventListener("mouseenter", () => parent.closest(".hv-lyr")?.querySelectorAll(`[data-group~="${g.id}"]`).forEach((m) => m.classList.add("is-hot")));
		chip.addEventListener("mouseleave", () => parent.closest(".hv-lyr")?.querySelectorAll(`[data-group~="${g.id}"]`).forEach((m) => m.classList.remove("is-hot")));
		if (edit) clickable(chip, "Gruppe bearbeiten", () => edit.sound(g.id));
	});
}

function showDateShort(v: string): string {
	return /^\d{4}-\d{2}-\d{2}/.test(v) ? showDate(v.slice(0, 10)) : v;
}

/** The lyrics card: the shared text without metatags, open by default, copy without tags. */
export function renderLyrics(
	parent: HTMLElement,
	text: string,
	title: string,
	env: RenderEnv,
	persona?: string,
	view: Partial<LyricsView> = LYRICS_VIEW_OFF,
	onView?: (view: LyricsView) => void,
	notes: LyricsNotes = EMPTY_NOTES,
	edit?: LyricsEdit,
	noteIssues: Issue[] = [],
	extra: LyricsExtra = {},
): HTMLElement {
	const promptMode = extra.mode === "prompt";
	const root = el(parent, "div", promptMode ? "hv-lyr-embed" : "hv-root hv-note");
	const d = promptMode
		? el(root, "div", `hv-lyr is-prompt${edit ? " is-editable" : ""}`)
		: el(root, "details", { cls: `hv-card hv-sg hv-lyr${edit ? " is-editable" : ""}`, attr: { "data-hv-key": "lyrics", open: "" } });
	const state: LyricsView = promptMode ? { ...LYRICS_VIEW_OFF, metatags: true, anmerkungen: view.anmerkungen === true } : { ...LYRICS_VIEW_OFF, ...view };
	if (extra.prompt === undefined) state.abweichungen = false;
	const apply = () => {
		for (const k of Object.keys(LYRICS_VIEW_OFF) as (keyof LyricsView)[]) d.classList.toggle(`show-${k}`, state[k]);
	};
	apply();
	const s = el(d, promptMode ? "div" : "summary", promptMode ? "hv-lyr-bar" : "hv-sg-head");
	if (!promptMode) {
		icon(el(s, "span", "hv-sg-logo"), env, "mic-vocal", "hv-icon");
		const ht = el(s, "div", "hv-sg-head-text");
		el(ht, "div", { cls: "hv-sg-title", text: title });
		el(ht, "div", { cls: "hv-sg-sub", text: [persona, "Lyrics", extra.take ? `Take ${extra.take}` : ""].filter(Boolean).join(" · ") });
	}
	const stanzas = lyricsStanzas(text);
	const actions = el(s, "span", "hv-sg-actions");
	let lvRef: AnnotatedLyrics = annotateLyrics("", notes);
	const hasTimes = text.split("\n").some((l) => lineTime(l) !== undefined);
	function takeButton(p: HTMLElement, label: string, run: () => void) {
		const b = el(p, "button", { cls: "hv-lyr-note-btn", text: label });
		b.addEventListener("click", (e) => {
			e.preventDefault();
			run();
		});
	}
	/** ⋯ in the head: the one-off actions (prompt, LRC, tapping times). */
	/** A small menu at a word: one row per sound group it belongs to. */
	function chooser(at: HTMLElement, items: [string, string, () => void, number][]) {
		d.querySelector(".hv-lyr-choose")?.remove();
		const pop = el(d, "div", "hv-lyr-pop hv-lyr-choose is-open");
		const close = (e?: Event) => {
			if (e && pop.contains(e.target as Node)) return;
			pop.remove();
			d.ownerDocument.removeEventListener("pointerdown", close, true);
		};
		for (const [label, hint, run, color] of items) {
			const row = el(pop, "button", { cls: `hv-lyr-pop-item ${klangClass(color)}`, title: hint });
			el(row, "span", { cls: "hv-lyr-choose-dot" });
			txt(row, label);
			row.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				close();
				run();
			});
		}
		const box = d.getBoundingClientRect();
		const r = at.getBoundingClientRect();
		pop.style.top = `${r.bottom - box.top + 6}px`;
		pop.style.left = `${Math.max(8, r.left - box.left)}px`;
		d.ownerDocument.addEventListener("pointerdown", close, true);
	}

	function moreMenu(where: HTMLElement) {
		const a = extra.actions ?? {};
		const items: [string, string, () => void][] = [];
		if (a.fromPrompt) items.push(["Aus Suno-Prompt übernehmen", "Den Prompt-Text einmalig als gesungene Fassung übernehmen (mit oder ohne Metatags)", a.fromPrompt]);
		if (a.toPrompt) items.push(["Als neue Prompt-Version übernehmen", "Die gesungene Fassung wird der nächste Prompt; die alte Notiz kommt als (vN) nach _archive", a.toPrompt]);
		if (a.importLrc) items.push(["LRC importieren", "Gesungene Fassung mit Zeitstempeln aus einer LRC-Datei", a.importLrc]);
		if (a.exportLrc && hasTimes) items.push(["LRC exportieren", "Zeitstempel als LRC in die Zwischenablage und als Datei", a.exportLrc]);
		if (a.saveTimes && extra.audioUrl) items.push(["Zeiten mitklopfen", `Aufnahme abspielen und je Zeile tippen (${extra.audioName ?? "Audio"})`, () => startTap()]);
		if (!items.length) return;
		const btn = el(where, "span", { cls: "hv-lyr-toggle hv-lyr-more", text: "⋯", attr: { role: "button", tabindex: "0", "aria-haspopup": "true", title: "Weitere Aktionen" } });
		const pop = el(d, "div", "hv-lyr-pop hv-lyr-more-pop");
		const close = (e?: Event) => {
			if (e && (pop.contains(e.target as Node) || btn.contains(e.target as Node))) return;
			pop.classList.remove("is-open");
			d.ownerDocument.removeEventListener("pointerdown", close, true);
		};
		for (const [label, hint, run] of items) {
			const row = el(pop, "button", { cls: "hv-lyr-pop-item", text: label, title: hint });
			row.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				close();
				run();
			});
		}
		const open = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			if (pop.classList.contains("is-open")) return close();
			const box = d.getBoundingClientRect();
			const r = btn.getBoundingClientRect();
			pop.style.top = `${r.bottom - box.top + 4}px`;
			pop.style.right = `${Math.max(8, box.right - r.right)}px`;
			pop.classList.add("is-open");
			d.ownerDocument.addEventListener("pointerdown", close, true);
		};
		btn.addEventListener("click", open);
		btn.addEventListener("keydown", (e) => {
			if (e.key === "Enter" || e.key === " ") open(e);
		});
	}
	/** Tapping times: play the recording, each tap gives the next sung line its time; one write at the end. */
	function startTap() {
		if (!extra.audioUrl || !extra.actions?.saveTimes) return;
		const order = lyricsStructureLines();
		if (!order.length) return;
		(d as HTMLDetailsElement).open = true;
		tapBar.textContent = "";
		tapBar.classList.add("is-on");
		const times = new Map<number, number>();
		let next = 0;
		const audio = el(tapBar, "audio", { attr: { controls: "", preload: "auto", src: extra.audioUrl } }) as HTMLAudioElement;
		const info = el(tapBar, "div", "hv-lyr-tap-info");
		const row = el(tapBar, "div", "hv-lyr-tap-row");
		const tap = el(row, "button", { cls: "mod-cta hv-lyr-tap-btn", text: "Zeile ⏎" });
		const back = el(row, "button", { cls: "hv-lyr-note-btn", text: "Zurück" });
		const save = el(row, "button", { cls: "hv-lyr-note-btn", text: "Speichern" });
		const cancel = el(row, "button", { cls: "hv-lyr-note-btn", text: "Abbrechen" });
		const show = () => {
			d.querySelectorAll(".hv-lyr-line.is-tap-next").forEach((x) => x.classList.remove("is-tap-next"));
			const l = order[next];
			info.textContent = l ? `Nächste Zeile (${next + 1}/${order.length}): ${l.text}` : `Alle ${order.length} Zeilen gesetzt. Speichern schreibt die Zeiten.`;
			if (l) d.querySelector(`.hv-lyr-line[data-line="${l.index}"]`)?.classList.add("is-tap-next");
		};
		const hit = () => {
			const l = order[next];
			if (!l) return;
			times.set(l.at, audio.currentTime);
			const t = d.querySelector(`.hv-lyr-line[data-line="${l.index}"] .hv-lyr-time`);
			if (t) t.textContent = formatTime(audio.currentTime);
			next++;
			show();
		};
		const stop = () => {
			audio.pause();
			tapBar.textContent = "";
			tapBar.classList.remove("is-on");
			d.ownerDocument.removeEventListener("keydown", key, true);
			d.querySelectorAll(".hv-lyr-line.is-tap-next").forEach((x) => x.classList.remove("is-tap-next"));
		};
		const key = (e: KeyboardEvent) => {
			if (!d.isConnected) return stop();
			if (e.key === " " || e.key === "Enter") {
				e.preventDefault();
				hit();
			}
		};
		tap.addEventListener("click", (e) => {
			e.preventDefault();
			hit();
		});
		back.addEventListener("click", (e) => {
			e.preventDefault();
			if (next > 0) next--;
			show();
		});
		save.addEventListener("click", (e) => {
			e.preventDefault();
			stop();
			if (times.size) extra.actions?.saveTimes?.(times);
		});
		cancel.addEventListener("click", (e) => {
			e.preventDefault();
			stop();
		});
		d.ownerDocument.addEventListener("keydown", key, true);
		state.zeiten = true;
		apply();
		show();
	}
	function lyricsStructureLines(): { index: number; at: number; text: string }[] {
		const out: { index: number; at: number; text: string }[] = [];
		let index = 0;
		for (const st of lvRef.structure.stanzas) for (const l of st.lines) out.push({ index: index++, at: l.at, text: l.text });
		return out;
	}
	const set = (key: keyof LyricsView, on: boolean) => {
		state[key] = on;
		apply();
		if (!state.anmerkungen && !state.klang) hideMenu();
		onView?.({ ...state });
	};
	const openCount = notes.anmerkungen.filter((a) => a.status === "offen" && a.art !== "stilmittel").length;
	if (promptMode) {
		const chip = toggleChip(actions, "Anmerkungen", "Kommentare und Vorschläge zum Prompt ein- oder ausblenden; Vorschläge ändern nur den Prompt", state.anmerkungen, (on) => set("anmerkungen", on));
		if (openCount) el(chip, "span", { cls: "hv-lyr-toggle-count", text: String(openCount) });
	}
	if (!promptMode) toggleChip(actions, "Gliederung", "Teile (Verse, Chorus, Bridge …) über den Strophen ein- oder ausblenden", state.gliederung, (on) => set("gliederung", on));
	if (!promptMode) {
		toggleChip(actions, "Metatags", "Metatags an ihrer Stelle im Text ein- oder ausblenden", state.metatags, (on) => set("metatags", on));
		const annChip = toggleChip(actions, "Anmerkungen", "Anmerkungen (Kommentare, Vorschläge, Stilmittel) im Text und als Liste ein- oder ausblenden", state.anmerkungen, (on) => set("anmerkungen", on));
		if (openCount) el(annChip, "span", { cls: "hv-lyr-toggle-count", text: String(openCount) });
		// Analyse ▾: the analysis layers as check boxes in a small menu.
		const layers = ANALYSIS.filter(([k]) => k !== "abweichungen" || extra.prompt !== undefined);
		const analysisOn = () => layers.filter(([k]) => state[k]).length;
		const ana = el(actions, "span", { cls: "hv-lyr-toggle hv-lyr-ana", attr: { role: "button", tabindex: "0", "aria-haspopup": "true", title: "Analyse-Ebenen: Reim, Silben, Klang, Betonung" } });
		const anaLabel = () => {
			ana.textContent = "";
			txt(ana, "Analyse");
			const n = analysisOn();
			if (n) el(ana, "span", { cls: "hv-lyr-ana-count", text: String(n) });
			txt(ana, " ▾");
			ana.classList.toggle("is-on", n > 0);
		};
		anaLabel();
		const pop = el(d, "div", "hv-lyr-pop");
		for (const [key, label, hint] of layers) {
			const row = el(pop, "label", { cls: "hv-lyr-pop-row", title: hint });
			const cb = el(row, "input", { attr: { type: "checkbox" } }) as HTMLInputElement;
			cb.checked = state[key];
			txt(row, ` ${label}`);
			cb.addEventListener("change", () => {
				set(key, cb.checked);
				anaLabel();
			});
		}
		const closePop = (e?: Event) => {
			if (e && (pop.contains(e.target as Node) || ana.contains(e.target as Node))) return;
			pop.classList.remove("is-open");
			d.ownerDocument.removeEventListener("pointerdown", closePop, true);
		};
		const openPop = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			if (pop.classList.contains("is-open")) return closePop();
			const box = d.getBoundingClientRect();
			const r = ana.getBoundingClientRect();
			pop.style.top = `${r.bottom - box.top + 4}px`;
			pop.style.right = `${Math.max(8, box.right - r.right)}px`;
			pop.classList.add("is-open");
			d.ownerDocument.addEventListener("pointerdown", closePop, true);
		};
		ana.addEventListener("click", openPop);
		ana.addEventListener("keydown", (e) => {
			if (e.key === "Enter" || e.key === " ") openPop(e);
		});
		if (hasTimes) toggleChip(actions, "Zeiten", "Zeitstempel (LRC) am Rand ein- oder ausblenden", state.zeiten, (on) => set("zeiten", on));
		moreMenu(actions);
		copyButton(actions, () => stanzas.join("\n\n"), env, "Text ohne Metatags kopieren");
		icon(actions, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	}
	const body = el(d, "div", "hv-lyr-body");
	// The take this version belongs to: analysis and times never move to another take unnoticed.
	const acts = extra.actions ?? {};
	if (!promptMode && extra.chosenTake && extra.take !== extra.chosenTake) {
		const banner = el(body, "div", "hv-lyr-take");
		if (extra.take) {
			txt(banner, `Diese Fassung gehört zu Take ${extra.take}, im Suno-Block ist Take ${extra.chosenTake} gewählt. Analyse und Zeitstempel gelten nur für Take ${extra.take}.`);
			if (acts.newTake) takeButton(banner, `Neue Fassung für Take ${extra.chosenTake} anlegen`, acts.newTake);
		} else {
			txt(banner, `Diese Fassung ist noch keinem Take zugeordnet; im Suno-Block ist Take ${extra.chosenTake} gewählt.`);
			if (acts.assignTake) takeButton(banner, `Take ${extra.chosenTake} zuordnen`, acts.assignTake);
			if (acts.newTake) takeButton(banner, "Neue Fassung anlegen", acts.newTake);
		}
	}
	const tapBar = el(body, "div", "hv-lyr-tap");
	if (!stanzas.length) el(body, "div", { cls: "hv-empty", text: promptMode ? "Kein Prompt-Text." : "Der lyrics-Block ist leer." });
	const cols = el(body, "div", "hv-lyr-cols");
	const lv = annotateLyrics(text, notes);
	lvRef = lv;
	const diff = extra.prompt !== undefined ? diffLyrics(extra.prompt, text) : undefined;
	const ghost = (p: HTMLElement, t: string) => el(p, "span", { cls: "hv-lyr-line hv-lyr-ghost", text: t, title: "Steht im Prompt, wird aber nicht gesungen" });
	const DIFF_LABEL: Record<string, string> = { wiederholung: "Wiederholung", neu: "nicht im Prompt" };
	const byId = new Map(notes.anmerkungen.map((a) => [a.id, a]));
	const groupOf = new Map(notes.klang.map((g, i) => [g.id, { g, color: i }]));
	const tagLine = (p: HTMLElement, tag: string) => el(p, "span", { cls: "hv-lyr-tag", text: tag });
	lv.stanzas.forEach((st, i) => {
		const src = lv.structure.stanzas[i];
		const p = el(cols, "div", "hv-lyr-stanza");
		const firstIndex = st.lines[0]?.index ?? 0;
		// Sections without sung lines before the stanza (Intro, Instrumental …): own labels, dashed.
		const open = () => edit?.section(firstIndex, st.section, st.manualSection, st.before, st.manualBefore);
		for (const name of st.before) {
			const b = el(p, "span", { cls: `hv-lyr-section is-instrumental${st.manualBefore ? " is-manual" : ""}`, text: name, title: "ohne Gesang", attr: { "aria-hidden": "true" } });
			if (edit) clickable(b, "Teil ohne Gesang; klicken zum Ändern", open);
		}
		if (st.section || edit) {
			const sec = el(p, "span", {
				cls: `hv-lyr-section${st.section ? "" : " is-empty"}${st.manualSection ? " is-manual" : ""}`,
				text: st.section ?? "+ Teil",
				attr: { "aria-hidden": "true" },
			});
			if (edit) clickable(sec, st.manualSection ? "Von Hand gesetzt; klicken zum Ändern" : "Teil von Hand setzen (landet nicht in den Metatags)", open);
		}
		for (const tag of src.tags) tagLine(p, tag);
		st.lines.forEach((l, j) => {
			// Direction tags inside the stanza ([Whisper] …): only shown with „Metatags“, no gap otherwise.
			const lead = src.lines[j].lead;
			if (lead) for (const tag of lead) tagLine(p, tag);
			for (const g of diff?.missing.filter((x) => x.before === l.index) ?? []) ghost(p, g.text);
			const ds = diff?.sung[l.index];
			const line = el(p, "span", { cls: `hv-lyr-line${ds && ds !== "gleich" ? ` is-diff-${ds}` : ""}`, attr: { "data-line": String(l.index) } });
			if (ds && ds !== "gleich") line.dataset.diff = DIFF_LABEL[ds];
			const time = lineTime(src.lines[j].raw);
			el(line, "span", { cls: `hv-lyr-time${time === undefined ? " is-empty" : ""}`, text: time === undefined ? "" : formatTime(time), attr: { "aria-hidden": "true" } });
			const rh = el(line, "span", {
				cls: `hv-lyr-rhyme${l.rhymed ? ` is-rhymed hv-rhyme-${(l.rhyme.charCodeAt(0) - 65) % 6}` : ""}${l.manualRhyme ? " is-manual" : ""}${l.rhyme.endsWith("′") ? " is-impure" : ""}`,
				text: l.rhyme === "-" ? "–" : l.rhyme,
				attr: { "aria-hidden": "true" },
			});
			if (edit) clickable(rh, l.manualRhyme ? "Von Hand gesetzt; klicken zum Ändern" : "Reim von Hand setzen", () => edit.rhyme(l.index, l.rhyme, l.manualRhyme));
			const t = el(line, "span", { cls: "hv-lyr-text", attr: { "data-len": String(l.text.length) } });
			// After direction tags inside a stanza: start a new section here (inline, takes no extra line).
			if (lead && edit) {
				const split = el(line, "span", { cls: "hv-lyr-split", text: "+ Teil", attr: { "aria-hidden": "true" } });
				clickable(split, "Hier einen neuen Teil beginnen (landet nicht in den Metatags)", () => edit.section(l.index, undefined, false));
			}
			// Words, inline metatags (shown with the toggle), marked passages, sound groups, stress.
			const stressMarks = l.stress.map((sy, n) => ({ id: `~${n}${sy.stressed ? "!" : ""}`, start: sy.start, end: sy.end }));
			const segs = lineSegments(src.lines[j].raw, [...l.marks, ...l.sound, ...stressMarks]);
			let c = 0;
			segs.forEach((seg, k) => {
				// Time tags stand in the margin (with „Zeiten“), not in the text.
				if (seg.tag && isTimeTag(seg.text)) return;
				const kind = seg.tag ? "t" : seg.start !== undefined ? "c" : "d";
				if (kind === "c") c = seg.start!;
				const ann = seg.marks.filter((m) => byId.has(m));
				const snd = seg.marks.filter((m) => m.includes("#"));
				const syl = seg.marks.find((m) => m.startsWith("~"));
				const cls = [seg.tag ? "hv-lyr-itag" : "hv-lyr-seg"];
				if (ann.length) cls.push("hv-lyr-mark", `is-${byId.get(ann[0])?.art ?? "kommentar"}`);
				// A word (or part of it) can belong to several sound groups: one underline per group.
				const sndGroups = [...new Set(snd.map((m) => m.split("#")[0]))];
				if (snd.length) {
					const g = groupOf.get(sndGroups[0]);
					cls.push("hv-lyr-snd", ...klangClass(g?.color ?? 0).split(" "));
					if (sndGroups.length > 1) cls.push("is-multi");
				}
				if (syl?.endsWith("!")) cls.push("hv-lyr-stress");
				const span = el(t, "span", { cls: cls.join(" "), text: seg.text, attr: { "data-c": String(c), "data-kind": kind } });
				if (syl) span.dataset.syl = syl.slice(1).replace("!", "");
				if (kind === "c") c += seg.text.length;
				if (ann.length) {
					span.dataset.ann = ann.join(" ");
					span.title = ann
						.map((id) => byId.get(id))
						.map((a) => (a?.art === "vorschlag" ? `→ ${a.ersatz || "(streichen)"}${a.notiz ? ` (${a.notiz})` : ""}` : a?.notiz ?? "Kommentar"))
						.join("\n");
				}
				if (snd.length) {
					span.dataset.group = sndGroups.join(" ");
					if (sndGroups.length > 1)
						span.style.setProperty(
							"--hv-k-more",
							sndGroups
								.slice(1, 4)
								.map((id, n) => `0 ${2 * (n + 1)}px 0 rgb(var(--color-${KLANG_COLORS[(groupOf.get(id)?.color ?? 0) % KLANG_COLORS.length]}-rgb))`)
								.join(", "),
						);
					if (!span.title)
						span.title = sndGroups
							.map((id) => groupOf.get(id)?.g)
							.filter((g): g is NonNullable<typeof g> => !!g)
							.map((g) => `${g.art}${g.laut ? ` ${g.laut}` : ""}: ${g.stellen.map((x) => x.stelle).join(" / ")}`)
							.join("\n");
				}
				if (ann.length || snd.length)
					span.addEventListener("click", (e) => {
						// With „Betonung“ on, a click on a word flips the stress instead.
						if (state.betonung && edit) return;
						const sel = d.ownerDocument.getSelection();
						if (sel && !sel.isCollapsed) return;
						if (snd.length && state.klang && edit) {
							e.stopPropagation();
							// Several groups here: pick the one to change.
							const byGroup = new Map(snd.map((m) => [m.split("#")[0], Number(m.split("#")[1])]));
							if (byGroup.size === 1) {
								const [g, n] = [...byGroup][0];
								edit.sound(g, n);
								return;
							}
							chooser(
								span,
								[...byGroup].map(([g, n]) => {
									const grp = groupOf.get(g);
									return [`${grp?.g.art ?? g}${grp?.g.laut ? ` ${grp.g.laut}` : ""}`, grp?.g.stellen.map((x) => x.stelle).join(" / ") ?? "", () => edit.sound(g, n), grp?.color ?? 0];
								}),
							);
							return;
						}
						if (ann.length && state.anmerkungen) {
							const row = d.querySelector<HTMLElement>(`.hv-lyr-note[data-ann="${ann[0]}"]`);
							row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
							row?.classList.add("is-flash");
							window.setTimeout(() => row?.classList.remove("is-flash"), 1200);
						}
					});
				// A suggestion shows its replacement right after the marked passage.
				const next = segs[k + 1];
				for (const id of ann) {
					const a = byId.get(id);
					if (a?.art === "vorschlag" && a.ersatz !== undefined && !next?.marks.includes(id))
						el(t, "span", { cls: "hv-lyr-sugg", text: a.ersatz ? ` → ${a.ersatz}` : " → (streichen)", attr: { "data-c": String(c), "data-kind": "s" } });
				}
			});
			if (edit)
				t.addEventListener("click", (e) => {
					if (!state.betonung) return;
					const sel = d.ownerDocument.getSelection();
					if (sel && !sel.isCollapsed) return;
					const seg = (e.target as HTMLElement).closest<HTMLElement>("[data-syl]");
					if (!seg || !t.contains(seg)) return;
					e.stopPropagation();
					edit.stress(l.index, Number(seg.dataset.syl), l.meter);
				});
			const count = new Set(l.marks.map((m) => m.id)).size;
			if (count) el(line, "span", { cls: "hv-lyr-ann", text: String(count), attr: { "aria-hidden": "true" } });
			const meter = el(line, "span", {
				cls: `hv-lyr-meter${l.meterGroup !== undefined ? " is-same" : ""}${l.manualStress || l.manualSplit ? " is-manual" : ""}${l.staleStress ? " is-stale" : ""}`,
				text: l.meter.replace(/x/g, "·").replace(/\//g, "—"),
				title: `${l.meter}${l.manualStress ? " (von Hand)" : " (Vorschlag)"}${l.manualSplit ? ", Silben von Hand getrennt" : ""}${l.staleStress ? "; das gesetzte Muster passt nicht mehr zu den Silben" : ""}`,
				attr: { "aria-hidden": "true", ...(l.meterGroup !== undefined && (l.meterGroups ?? 0) > 1 ? { "data-group": String(l.meterGroup + 1) } : {}) },
			});
			if (edit) clickable(meter, "Silben trennen oder zusammenfassen, Betonung setzen", () => edit.syllables(l.index, syllableText(l.text, l.stress), l.meter, l.manualStress));
			el(line, "span", { cls: "hv-lyr-syl", text: String(l.syllables), attr: { "aria-hidden": "true" } });
		});
	});
	const tail = diff?.missing.filter((x) => x.before >= lv.lines.length) ?? [];
	if (tail.length) {
		const p = el(cols, "div", "hv-lyr-stanza hv-lyr-ghosts");
		for (const g of tail) ghost(p, g.text);
	}
	if (lv.structure.end.length) {
		const p = el(cols, "div", `hv-lyr-stanza hv-lyr-end${lv.structure.after.length ? " has-sections" : ""}`);
		for (const name of lv.structure.after) el(p, "span", { cls: "hv-lyr-section is-instrumental", text: name, title: "ohne Gesang", attr: { "aria-hidden": "true" } });
		for (const tag of lv.structure.end) tagLine(p, tag);
	}
	if (!promptMode) soundLegend(body, notes, edit, lv.lines);
	annotationList(body, notes, lv, noteIssues, env, edit, promptMode);

	// Selecting text offers comment, suggestion, stilmittel (with „Anmerkungen“) and connect (with „Klang“).
	const menu = el(d, "div", "hv-lyr-menu");
	let pick: { index: number; start: number; end: number; toIndex?: number } | undefined;
	const hideMenu = () => {
		menu.classList.remove("is-open");
		pick = undefined;
	};
	if (edit) {
		const btns: [string, string, () => void][] = [
			["Kommentar", "one ann", () => pick && edit.annotate(pick.index, pick.start, pick.end, "kommentar")],
			["Vorschlag", "one ann", () => pick && edit.annotate(pick.index, pick.start, pick.end, "vorschlag")],
			["Stilmittel", "many ann", () => pick && edit.annotate(pick.index, pick.start, pick.end, "stilmittel", pick.toIndex)],
			["Verbinden", "one klang", () => pick && edit.connect(pick.index, pick.start, pick.end)],
		].filter(([label]) => !promptMode || label === "Kommentar" || label === "Vorschlag") as [string, string, () => void][];
		for (const [label, cls, run] of btns) {
			const b = el(menu, "button", { cls: `hv-lyr-menu-btn ${cls.split(" ").map((x) => `for-${x}`).join(" ")}`, text: label });
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				const p = pick;
				hideMenu();
				if (!p) return;
				pick = p;
				d.ownerDocument.getSelection()?.removeAllRanges();
				run();
				pick = undefined;
			});
		}
		const textOf = (n: Node) => (n.nodeType === Node.TEXT_NODE ? n.parentElement : (n as HTMLElement))?.closest<HTMLElement>(".hv-lyr-text");
		const check = () => {
			if (!d.isConnected) {
				d.ownerDocument.removeEventListener("selectionchange", onChange);
				return;
			}
			const sel = d.ownerDocument.getSelection();
			if ((!state.anmerkungen && !state.klang) || !sel || sel.isCollapsed || !sel.rangeCount) return hideMenu();
			const r = sel.getRangeAt(0);
			const el1 = textOf(r.startContainer);
			const el2 = textOf(r.endContainer);
			if (!el1 || !el2 || !d.contains(el1) || !d.contains(el2)) return hideMenu();
			const i1 = Number(el1.parentElement?.dataset.line ?? 0);
			const i2 = Number(el2.parentElement?.dataset.line ?? 0);
			const start = cleanOffset(el1, r.startContainer, r.startOffset, Number(el1.dataset.len ?? 0));
			const end = cleanOffset(el2, r.endContainer, r.endOffset, Number(el2.dataset.len ?? 0));
			const one = el1 === el2;
			if (one && end <= start) return hideMenu();
			if (!one && (!state.anmerkungen || promptMode)) return hideMenu();
			pick = one ? { index: i1, start, end } : { index: Math.min(i1, i2), start: 0, end: 0, toIndex: Math.max(i1, i2) };
			menu.classList.toggle("is-one", one);
			menu.classList.toggle("is-many", !one);
			const box = d.getBoundingClientRect();
			const rect = r.getBoundingClientRect();
			menu.style.left = `${Math.max(8, rect.left - box.left)}px`;
			menu.style.top = `${rect.bottom - box.top + 6}px`;
			menu.classList.add("is-open");
		};
		let timer = 0;
		const onChange = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(check, 200);
		};
		d.ownerDocument.addEventListener("selectionchange", onChange);
	}
	return root;
}

/** The annotationen block itself: a short summary; the work happens in the lyrics card. */
export function renderAnnotationsBlock(parent: HTMLElement, notes: LyricsNotes, issues: Issue[], hasLyrics: boolean, env: RenderEnv): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const card = el(root, "div", `hv-card hv-sg hv-lyr-annsum${issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-sg-head");
	icon(el(head, "span", "hv-sg-logo"), env, "message-square-text", "hv-icon");
	const ht = el(head, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: "Anmerkungen zu den Lyrics" });
	const count = (st: AnnotationState) => notes.anmerkungen.filter((a) => a.status === st).length;
	const parts = [
		`${count("offen")} offen`,
		count("übernommen") ? `${count("übernommen")} übernommen` : "",
		count("erledigt") ? `${count("erledigt")} erledigt` : "",
		count("verworfen") ? `${count("verworfen")} verworfen` : "",
		notes.gliederung.length ? `${notes.gliederung.length}× Gliederung von Hand` : "",
		notes.reime.length ? `${notes.reime.length}× Reim von Hand` : "",
	].filter(Boolean);
	el(ht, "div", { cls: "hv-sg-sub", text: parts.join(" · ") });
	const open = notes.anmerkungen.filter((a) => a.status === "offen");
	if (open.length) {
		const list = el(card, "div", "hv-sg-sec hv-lyr-annsum-list");
		for (const a of open) {
			const row = el(list, "div", `hv-lyr-annsum-row is-${a.art}`);
			el(row, "span", { cls: "hv-lyr-note-kind", text: a.art === "vorschlag" ? "Vorschlag" : "Kommentar" });
			txt(row, ` „${a.stelle ?? a.zeile}“${a.art === "vorschlag" && a.ersatz !== undefined ? (a.ersatz ? ` → „${a.ersatz}“` : " → (streichen)") : ""}${a.notiz ? `: ${a.notiz}` : ""}`);
		}
	}
	el(card, "div", {
		cls: "hv-sg-sec hv-lyr-annsum-hint",
		text: hasLyrics
			? "Bearbeiten in der Lyrics-Karte: Schalter „Anmerkungen“, dann Text markieren. Gliederung und Reim per Klick auf Teil bzw. Buchstaben."
			: "Kein lyrics-Block in dieser Notiz.",
	});
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);
	return root;
}

/* ------------------------------------------------------------ bildprompt */

/** The image prompt card: prompt and negative prompt with copy buttons, settings as chips, results as thumbnails. */
export function renderImagePrompt(
	parent: HTMLElement,
	block: ImagePrompt,
	issues: Issue[],
	title: string,
	env: RenderEnv,
	persona?: PersonaRef,
	images: { link: string; img?: ImageRef }[] = [],
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const card = el(root, "div", `hv-card hv-sg hv-imgp${issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-sg-head");
	icon(el(head, "span", "hv-sg-logo"), env, "image", "hv-icon");
	const ht = el(head, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: "Bild-Prompt" });
	el(ht, "div", { cls: "hv-sg-sub", text: [block.titel ?? title, block.zweck].filter(Boolean).join(" · ") });
	if (persona) personaChip(head, persona, env);

	const field = (label: string, value: string) => {
		const sec = el(card, "div", "hv-sg-sec");
		const line = el(sec, "div", "hv-sg-sec-head");
		el(line, "span", { cls: "hv-sg-label", text: label });
		el(line, "span", { cls: "hv-sg-count", text: `${value.length.toLocaleString("de-DE")} Z.`, title: "Zeichen" });
		copyBox(sec, value, env, `${label} kopieren`);
	};
	if (block.prompt) field("Prompt", block.prompt);
	if (block.negativ) field("Negativ", block.negativ);

	const knobs: [string, string][] = [];
	if (block.format) knobs.push(["Format", block.format]);
	if (block.werkzeug) knobs.push(["Werkzeug", block.werkzeug]);
	if (block.status) knobs.push(["Status", block.status]);
	const free = block.weitere ?? [];
	if (knobs.length || free.length) {
		const row = el(card, "div", "hv-sg-knobs");
		for (const [k, v] of knobs) {
			const chip = el(row, "span", "hv-sg-knob");
			txt(chip, `${k} `);
			el(chip, "b", { text: v });
		}
		freeKnobs(row, free, env);
	}
	if (images.length) {
		const sec = el(card, "div", "hv-sg-sec");
		el(el(sec, "div", "hv-sg-sec-head"), "span", { cls: "hv-sg-label", text: images.length === 1 ? "Ergebnis" : `Ergebnisse (${images.length})` });
		const grid = el(sec, "div", "hv-imgp-grid");
		for (const im of images) {
			if (im.img) image(grid, im.img, "hv-imgp-thumb", im.link, env, "image");
			else el(grid, "div", { cls: "hv-imgp-missing", text: `Bild nicht gefunden: ${im.link}` });
		}
	}
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);
	return root;
}
