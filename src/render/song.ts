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
	lyricsAnalysis,
	lyricsForSuno,
	lyricsStructure,
	lyricsPieces,
	lyricsStanzas,
	releaseLabel,
	showDate,
	sunoLimits,
} from "../model/song";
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

/** The lyrics card: the shared text without metatags, open by default, copy without tags. */
/** What the lyrics card shows besides the text (toggles in its head, remembered by the host). */
export interface LyricsView {
	gliederung: boolean;
	metatags: boolean;
	reim: boolean;
	silben: boolean;
}

export const LYRICS_VIEW_OFF: LyricsView = { gliederung: false, metatags: false, reim: false, silben: false };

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

export function renderLyrics(
	parent: HTMLElement,
	text: string,
	title: string,
	env: RenderEnv,
	persona?: string,
	view: LyricsView = LYRICS_VIEW_OFF,
	onView?: (view: LyricsView) => void,
): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const d = el(root, "details", { cls: "hv-card hv-sg hv-lyr", attr: { "data-hv-key": "lyrics", open: "" } });
	const state = { ...view };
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
		onView?.({ ...state });
	};
	toggleChip(actions, "Gliederung", "Teile (Verse, Chorus, Bridge …) über den Strophen ein- oder ausblenden", state.gliederung, flip("gliederung"));
	toggleChip(actions, "Metatags", "Metatags an ihrer Stelle im Text ein- oder ausblenden", state.metatags, flip("metatags"));
	toggleChip(actions, "Reim", "Reimschema ein- oder ausblenden (Näherung nach der Schreibweise)", state.reim, flip("reim"));
	toggleChip(actions, "Silben", "Silbenzahl je Zeile ein- oder ausblenden (Näherung; Begleitstimmen in Klammern zählen nicht)", state.silben, flip("silben"));
	copyButton(actions, () => stanzas.join("\n\n"), env, "Text ohne Metatags kopieren");
	icon(actions, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	const body = el(d, "div", "hv-lyr-body");
	if (!stanzas.length) el(body, "div", { cls: "hv-empty", text: "Der lyrics-Block ist leer." });
	const cols = el(body, "div", "hv-lyr-cols");
	const structure = lyricsStructure(text);
	const analysis = lyricsAnalysis(structure.stanzas.map((st) => st.lines.map((l) => l.text).join("\n")));
	const tagLine = (p: HTMLElement, tag: string) => el(p, "span", { cls: "hv-lyr-tag", text: tag });
	structure.stanzas.forEach((st, i) => {
		const p = el(cols, "div", "hv-lyr-stanza");
		if (st.section) el(p, "span", { cls: "hv-lyr-section", text: st.section, attr: { "aria-hidden": "true" } });
		for (const tag of st.tags) tagLine(p, tag);
		st.lines.forEach((tl, j) => {
			const l = analysis[i][j];
			const line = el(p, "span", "hv-lyr-line");
			el(line, "span", {
				cls: `hv-lyr-rhyme${l.rhymed ? ` is-rhymed hv-rhyme-${(l.rhyme.charCodeAt(0) - 65) % 6}` : ""}`,
				text: l.rhyme,
				attr: { "aria-hidden": "true" },
			});
			const t = el(line, "span", "hv-lyr-text");
			// The words with inline metatags kept as hidden spans (shown with the toggle).
			for (const piece of tl.raw.split(/(\[[^\]\n]*\])/)) {
				if (!piece) continue;
				if (/^\[[^\]\n]*\]$/.test(piece)) el(t, "span", { cls: "hv-lyr-itag", text: piece });
				else txt(t, piece);
			}
			el(line, "span", { cls: "hv-lyr-syl", text: String(l.syllables), attr: { "aria-hidden": "true" } });
		});
	});
	if (structure.end.length) {
		const p = el(cols, "div", "hv-lyr-stanza hv-lyr-end");
		for (const tag of structure.end) tagLine(p, tag);
	}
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
