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
	lyricsForSuno,
	lyricsPieces,
	lyricsStanzas,
	releaseLabel,
	showDate,
	sunoLimits,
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
} from "../model/annotations";
import { SongCard, SongConnection, SongRevision, versionLabel } from "../model/songcard";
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
	for (const [label, value] of p.lines) rows.push([label, (dd) => txt(dd, value)]);
	for (const [label, value] of p.stimme) rows.push([label.charAt(0).toUpperCase() + label.slice(1), (dd) => txt(dd, value)]);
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
	for (const [label, value] of p.weitere) rows.push([label, (dd) => txt(dd, value)]);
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
		for (const [label, value] of a.links) rows.push([label, (dd) => urlOrText(dd, value)]);
		for (const [label, value] of a.weitere) rows.push([label, (dd) => txt(dd, value)]);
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
		for (const [label, value] of card.zeilen) rows.push([label, (dd) => urlOrText(dd, value)]);
		if (rows.length) {
			const dl = el(main, "dl", "hv-pe-fields");
			for (const [label, f] of rows) {
				el(dl, "dt", { text: label });
				f(el(dl, "dd"));
			}
		}
		if (card.beschreibung) el(main, "div", { cls: "hv-song-desc", text: card.beschreibung });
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
			const s = sec(main, "Revisionen", ctx.revisions.length);
			const ol = el(s, "ol", "hv-song-revs");
			for (const r of ctx.revisions) {
				const li = el(ol, "li", `hv-song-rev${r.aktuell ? " is-current" : ""}`);
				const v = el(li, "span", "hv-song-rev-v");
				if (r.target && !r.aktuell) env.link(v, r.target, r.version);
				else txt(v, r.version);
				const t = el(li, "div", "hv-song-rev-text");
				const meta = [r.aktuell ? "aktuell" : "", r.datum ? showDate(r.datum) : ""].filter(Boolean).join(" · ");
				if (meta) el(t, "span", { cls: "hv-song-rev-meta", text: meta });
				if (r.notiz) el(t, "div", { cls: "hv-song-rev-note", text: r.notiz });
			}
		}
		if (card.notizen.length) {
			const s = sec(main, "Notizen");
			const ul = el(s, "ul", "hv-song-notes");
			for (const n of card.notizen) el(ul, "li", { text: n });
		}
		for (const [title, value] of card.abschnitte) {
			const s = sec(main, title);
			el(s, "div", { cls: "hv-song-desc", text: value });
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

/** The track list of a release with freely chosen columns and section rows. */
export function renderTracklist(
	parent: HTMLElement,
	list: Tracklist,
	title: string,
	resolve: (link: string) => NoteRef | undefined,
	issues: Issue[],
	env: RenderEnv,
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
	const tbody = el(table, "tbody");
	for (const row of list.rows) {
		const tr = el(tbody, "tr", row.kind === "abschnitt" ? "hv-trk-section" : "hv-trk-song");
		if (row.kind === "abschnitt") {
			const td = el(tr, "td", { attr: { colspan: String(list.spalten.length + 2) } });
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
			el(tr, "td", { cls: v ? "" : "is-empty", text: v ?? "", attr: { "data-label": col } });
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
}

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
	if (knobs.length) {
		const row = el(card, "div", "hv-sg-knobs");
		for (const [k, v] of knobs) {
			const chip = el(row, "span", "hv-sg-knob");
			txt(chip, `${k} `);
			el(chip, "b", { text: v });
		}
	}
	if (issues.length) issuesView(el(card, "div", "hv-sg-sec"), issues, "", env);

	const d = el(card, "details", { cls: "hv-sg-fold hv-sg-lyrics", attr: { "data-hv-key": "suno-lyrics" } });
	const s = el(d, "summary", "hv-sg-fold-sum");
	icon(s, env, "align-left", "hv-icon hv-icon-xs");
	const t = el(s, "span", "hv-sg-fold-title");
	txt(t, "Lyrics ");
	el(t, "span", { cls: "hv-faint", text: lyrics.from ? `aus ${lyrics.from.name}` : "mit Metatags" });
	if (lyrics.text !== undefined) {
		const text = lyricsForSuno(lyrics.text);
		counter(s, text.length, limits.lyrics);
		copyButton(s, () => text, env, "Lyrics mit Metatags kopieren");
		icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
		lyricsRaw(el(d, "div", "hv-sg-fold-body"), text);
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
}

export const LYRICS_VIEW_OFF: LyricsView = { gliederung: false, metatags: false, reim: false, silben: false, anmerkungen: false };

/**
 * What the reader can change from the lyrics card; the host writes it to the note (the
 * `annotationen` block, a suggestion also into the lyrics block). Line indexes are those
 * of songLines; ranges are in the line text without metatags.
 */
export interface LyricsEdit {
	annotate(index: number, start: number, end: number, art: AnnotationKind): void;
	edit(id: string): void;
	accept(id: string): void;
	setStatus(id: string, status: AnnotationState): void;
	section(index: number, current: string | undefined, manual: boolean): void;
	rhyme(index: number, current: string, manual: boolean): void;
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

/** The annotation list under the lyrics: open ones with their actions, the rest folded. */
function annotationList(parent: HTMLElement, notes: LyricsNotes, view: AnnotatedLyrics, issues: Issue[], env: RenderEnv, edit?: LyricsEdit) {
	const box = el(parent, "div", "hv-lyr-notes");
	const open = notes.anmerkungen.filter((a) => a.status === "offen");
	const done = notes.anmerkungen.filter((a) => a.status !== "offen");
	const head = el(box, "div", "hv-lyr-notes-head");
	el(head, "span", { cls: "hv-sg-label", text: open.length ? `Anmerkungen (${open.length} offen)` : "Anmerkungen" });
	if (edit) el(head, "span", { cls: "hv-lyr-notes-hint", text: "Text markieren → Kommentar oder Vorschlag" });
	const item = (parent: HTMLElement, a: Annotation) => {
		const row = el(parent, "div", { cls: `hv-lyr-note is-${a.art} is-${a.status === "übernommen" ? "uebernommen" : a.status}`, attr: { "data-ann": a.id } });
		const top = el(row, "div", "hv-lyr-note-top");
		el(top, "span", { cls: "hv-lyr-note-kind", text: a.art === "vorschlag" ? "Vorschlag" : "Kommentar" });
		const quote = el(top, "span", "hv-lyr-note-quote");
		el(quote, "span", { cls: "hv-lyr-note-old", text: `„${a.stelle ?? a.zeile}“` });
		if (a.art === "vorschlag" && a.ersatz !== undefined) {
			txt(quote, " → ");
			el(quote, "span", { cls: "hv-lyr-note-new", text: a.ersatz ? `„${a.ersatz}“` : "(streichen)" });
		}
		if (a.notiz) el(row, "div", { cls: "hv-lyr-note-text", text: a.notiz });
		const meta = el(row, "div", "hv-lyr-note-meta");
		const where = a.stelle ? `Zeile „${a.zeile}“${a.nr ? ` (${a.nr}.)` : ""}` : a.nr ? `${a.nr}. Vorkommen` : "";
		const bits = [where, a.status !== "offen" ? STATE_LABEL[a.status] : "", a.datum ? showDateShort(a.datum) : "", a.von ? `von ${a.von}` : ""].filter(Boolean);
		if (view.orphans.includes(a.id)) bits.unshift("Zeile steht nicht mehr im Text");
		txt(meta, bits.join(" · "));
		if (!edit) return;
		const acts = el(row, "div", "hv-lyr-note-acts");
		const btn = (label: string, run: () => void, cls = "") => {
			const b = el(acts, "button", { cls: `hv-lyr-note-btn${cls ? ` ${cls}` : ""}`, text: label });
			b.addEventListener("click", (e) => {
				e.preventDefault();
				run();
			});
		};
		if (a.status === "offen") {
			if (a.art === "vorschlag") btn("Übernehmen", () => edit.accept(a.id), "mod-cta");
			btn(a.art === "vorschlag" ? "Verwerfen" : "Erledigt", () => edit.setStatus(a.id, a.art === "vorschlag" ? "verworfen" : "erledigt"));
			btn("Bearbeiten", () => edit.edit(a.id));
		} else if (a.status !== "übernommen") btn("Wieder öffnen", () => edit.setStatus(a.id, "offen"));
		row.addEventListener("mouseenter", () => hot(a.id, true));
		row.addEventListener("mouseleave", () => hot(a.id, false));
	};
	const hot = (id: string, on: boolean) =>
		parent.closest(".hv-lyr")?.querySelectorAll(`.hv-lyr-mark[data-ann~="${id}"]`).forEach((m) => m.classList.toggle("is-hot", on));
	if (!notes.anmerkungen.length) el(box, "div", { cls: "hv-empty", text: edit ? "Noch keine Anmerkungen. Markiere Text in den Lyrics." : "Keine Anmerkungen." });
	for (const a of open) item(box, a);
	if (done.length) {
		const d = el(box, "details", { cls: "hv-lyr-notes-done", attr: { "data-hv-key": "lyrics-notes-done" } });
		el(d, "summary", { text: `Erledigt (${done.length})` });
		for (const a of done) item(d, a);
	}
	const manual = notes.gliederung.length + notes.reime.length;
	if (manual)
		el(box, "div", {
			cls: "hv-lyr-notes-manual",
			text: `Von Hand gesetzt: ${[notes.gliederung.length ? `${notes.gliederung.length}× Gliederung` : "", notes.reime.length ? `${notes.reime.length}× Reim` : ""].filter(Boolean).join(", ")}`,
		});
	if (issues.length) issuesView(el(box, "div", "hv-lyr-notes-issues"), issues, "", env);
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
	view: LyricsView = LYRICS_VIEW_OFF,
	onView?: (view: LyricsView) => void,
	notes: LyricsNotes = EMPTY_NOTES,
	edit?: LyricsEdit,
	noteIssues: Issue[] = [],
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const d = el(root, "details", { cls: `hv-card hv-sg hv-lyr${edit ? " is-editable" : ""}`, attr: { "data-hv-key": "lyrics", open: "" } });
	const state = { ...LYRICS_VIEW_OFF, ...view };
	const apply = () => {
		for (const k of Object.keys(LYRICS_VIEW_OFF) as (keyof LyricsView)[]) d.classList.toggle(`show-${k}`, state[k]);
	};
	apply();
	const s = el(d, "summary", "hv-sg-head");
	icon(el(s, "span", "hv-sg-logo"), env, "mic-vocal", "hv-icon");
	const ht = el(s, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: title });
	el(ht, "div", { cls: "hv-sg-sub", text: [persona, "Lyrics"].filter(Boolean).join(" · ") });
	const stanzas = lyricsStanzas(text);
	const actions = el(s, "span", "hv-sg-actions");
	const flip = (key: keyof LyricsView) => (on: boolean) => {
		state[key] = on;
		apply();
		if (!on) hideMenu();
		onView?.({ ...state });
	};
	const openCount = notes.anmerkungen.filter((a) => a.status === "offen").length;
	toggleChip(actions, "Gliederung", "Teile (Verse, Chorus, Bridge …) über den Strophen ein- oder ausblenden", state.gliederung, flip("gliederung"));
	toggleChip(actions, "Metatags", "Metatags an ihrer Stelle im Text ein- oder ausblenden", state.metatags, flip("metatags"));
	toggleChip(actions, "Reim", "Reimschema ein- oder ausblenden (Näherung nach der Schreibweise)", state.reim, flip("reim"));
	toggleChip(actions, "Silben", "Silbenzahl je Zeile ein- oder ausblenden (Näherung; Begleitstimmen in Klammern zählen nicht)", state.silben, flip("silben"));
	const annChip = toggleChip(actions, "Anmerkungen", "Anmerkungen (Kommentare, Vorschläge) im Text und als Liste ein- oder ausblenden", state.anmerkungen, flip("anmerkungen"));
	if (openCount) el(annChip, "span", { cls: "hv-lyr-toggle-count", text: String(openCount) });
	copyButton(actions, () => stanzas.join("\n\n"), env, "Text ohne Metatags kopieren");
	icon(actions, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	const body = el(d, "div", "hv-lyr-body");
	if (!stanzas.length) el(body, "div", { cls: "hv-empty", text: "Der lyrics-Block ist leer." });
	const cols = el(body, "div", "hv-lyr-cols");
	const lv = annotateLyrics(text, notes);
	const byId = new Map(notes.anmerkungen.map((a) => [a.id, a]));
	const tagLine = (p: HTMLElement, tag: string) => el(p, "span", { cls: "hv-lyr-tag", text: tag });
	lv.stanzas.forEach((st, i) => {
		const src = lv.structure.stanzas[i];
		const p = el(cols, "div", "hv-lyr-stanza");
		const firstIndex = st.lines[0]?.index ?? 0;
		if (st.section || edit) {
			const sec = el(p, "span", {
				cls: `hv-lyr-section${st.section ? "" : " is-empty"}${st.manualSection ? " is-manual" : ""}`,
				text: st.section ?? "+ Teil",
				attr: { "aria-hidden": "true" },
			});
			if (edit) clickable(sec, st.manualSection ? "Von Hand gesetzt; klicken zum Ändern" : "Teil von Hand setzen (landet nicht in den Metatags)", () => edit.section(firstIndex, st.section, st.manualSection));
		}
		for (const tag of src.tags) tagLine(p, tag);
		st.lines.forEach((l, j) => {
			const line = el(p, "span", { cls: "hv-lyr-line", attr: { "data-line": String(l.index) } });
			const rh = el(line, "span", {
				cls: `hv-lyr-rhyme${l.rhymed ? ` is-rhymed hv-rhyme-${(l.rhyme.charCodeAt(0) - 65) % 6}` : ""}${l.manualRhyme ? " is-manual" : ""}`,
				text: l.rhyme === "-" ? "–" : l.rhyme,
				attr: { "aria-hidden": "true" },
			});
			if (edit) clickable(rh, l.manualRhyme ? "Von Hand gesetzt; klicken zum Ändern" : "Reim von Hand setzen", () => edit.rhyme(l.index, l.rhyme, l.manualRhyme));
			const t = el(line, "span", { cls: "hv-lyr-text", attr: { "data-len": String(l.text.length) } });
			// Words, inline metatags (shown with the toggle) and marked passages.
			const segs = lineSegments(src.lines[j].raw, l.marks);
			// c: place in the clean text where the next piece starts (for reading selections back).
			let c = 0;
			segs.forEach((seg, k) => {
				const kind = seg.tag ? "t" : seg.start !== undefined ? "c" : "d";
				if (kind === "c") c = seg.start!;
				const cls = seg.tag ? "hv-lyr-itag" : seg.marks.length ? `hv-lyr-mark is-${byId.get(seg.marks[0])?.art ?? "kommentar"}` : "hv-lyr-seg";
				const span = el(t, "span", { cls, text: seg.text, attr: { "data-c": String(c), "data-kind": kind } });
				if (kind === "c") c += seg.text.length;
				if (seg.marks.length) {
					span.dataset.ann = seg.marks.join(" ");
					span.title = seg.marks.map((id) => byId.get(id)).map((a) => (a?.art === "vorschlag" ? `→ ${a.ersatz ?? ""}${a.notiz ? ` (${a.notiz})` : ""}` : a?.notiz ?? "Kommentar")).join("\n");
					span.addEventListener("click", () => {
						const row = d.querySelector<HTMLElement>(`.hv-lyr-note[data-ann="${seg.marks[0]}"]`);
						row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
						row?.classList.add("is-flash");
						window.setTimeout(() => row?.classList.remove("is-flash"), 1200);
					});
				}
				// A suggestion shows its replacement right after the marked passage.
				const next = segs[k + 1];
				for (const id of seg.marks) {
					const a = byId.get(id);
					if (a?.art === "vorschlag" && a.ersatz !== undefined && !next?.marks.includes(id))
						el(t, "span", { cls: "hv-lyr-sugg", text: a.ersatz ? ` → ${a.ersatz}` : " → (streichen)", attr: { "data-c": String(c), "data-kind": "s" } });
				}
			});
			const count = new Set(l.marks.map((m) => m.id)).size;
			if (count) el(line, "span", { cls: "hv-lyr-ann", text: String(count), attr: { "aria-hidden": "true" } });
			el(line, "span", { cls: "hv-lyr-syl", text: String(l.syllables), attr: { "aria-hidden": "true" } });
		});
	});
	if (lv.structure.end.length) {
		const p = el(cols, "div", "hv-lyr-stanza hv-lyr-end");
		for (const tag of lv.structure.end) tagLine(p, tag);
	}
	annotationList(body, notes, lv, noteIssues, env, edit);

	// Selecting text (only with the annotations shown) offers comment or suggestion.
	const menu = el(d, "div", "hv-lyr-menu");
	let pick: { index: number; start: number; end: number } | undefined;
	const hideMenu = () => {
		menu.classList.remove("is-open");
		pick = undefined;
	};
	if (edit) {
		for (const [label, art] of [
			["Kommentar", "kommentar"],
			["Vorschlag", "vorschlag"],
		] as const) {
			const b = el(menu, "button", { cls: "hv-lyr-menu-btn", text: label });
			b.addEventListener("mousedown", (e) => e.preventDefault());
			b.addEventListener("click", (e) => {
				e.preventDefault();
				const p = pick;
				hideMenu();
				if (!p) return;
				d.ownerDocument.getSelection()?.removeAllRanges();
				edit.annotate(p.index, p.start, p.end, art);
			});
		}
		const check = () => {
			if (!d.isConnected) {
				d.ownerDocument.removeEventListener("selectionchange", onChange);
				return;
			}
			const sel = d.ownerDocument.getSelection();
			if (!state.anmerkungen || !sel || sel.isCollapsed || !sel.rangeCount) return hideMenu();
			const r = sel.getRangeAt(0);
			const el1 = (r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentElement : (r.startContainer as HTMLElement))?.closest<HTMLElement>(".hv-lyr-text");
			const el2 = (r.endContainer.nodeType === Node.TEXT_NODE ? r.endContainer.parentElement : (r.endContainer as HTMLElement))?.closest<HTMLElement>(".hv-lyr-text");
			if (!el1 || el1 !== el2 || !d.contains(el1)) return hideMenu();
			const len = Number(el1.dataset.len ?? 0);
			const start = cleanOffset(el1, r.startContainer, r.startOffset, len);
			const end = cleanOffset(el1, r.endContainer, r.endOffset, len);
			if (end <= start) return hideMenu();
			pick = { index: Number(el1.parentElement?.dataset.line ?? 0), start, end };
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
			txt(row, ` „${a.stelle ?? a.zeile}“${a.art === "vorschlag" && a.ersatz !== undefined ? ` → „${a.ersatz}“` : ""}${a.notiz ? `: ${a.notiz}` : ""}`);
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
	if (knobs.length) {
		const row = el(card, "div", "hv-sg-knobs");
		for (const [k, v] of knobs) {
			const chip = el(row, "span", "hv-sg-knob");
			txt(chip, `${k} `);
			el(chip, "b", { text: v });
		}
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
