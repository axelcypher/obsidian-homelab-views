/**
 * Cards for songs and personas: the persona profile (frontmatter `persona`), the
 * Suno card (code block `suno`) and the lyrics card (code block `lyrics`).
 */
import type { Issue } from "../model/check";
import type { NoteRef } from "../model/index";
import { Persona, SunoBlock, lyricsForSuno, lyricsPieces, lyricsStanzas, sunoLimits } from "../model/song";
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

function image(parent: HTMLElement, img: ImageRef | undefined, cls: string, alt: string, env: RenderEnv): HTMLElement {
	if (!img) {
		const ph = el(parent, "div", `${cls} is-missing`);
		icon(ph, env, "user-round", "hv-icon");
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
export function renderLyrics(parent: HTMLElement, text: string, title: string, env: RenderEnv, persona?: string): HTMLElement {
	const root = el(parent, "div", "hv-root hv-note");
	const d = el(root, "details", { cls: "hv-card hv-sg hv-lyr", attr: { "data-hv-key": "lyrics", open: "" } });
	const s = el(d, "summary", "hv-sg-head");
	icon(el(s, "span", "hv-sg-logo"), env, "mic-vocal", "hv-icon");
	const ht = el(s, "div", "hv-sg-head-text");
	el(ht, "div", { cls: "hv-sg-title", text: title });
	el(ht, "div", { cls: "hv-sg-sub", text: [persona, "Lyrics"].filter(Boolean).join(" · ") });
	const stanzas = lyricsStanzas(text);
	const actions = el(s, "span", "hv-sg-actions");
	copyButton(actions, () => stanzas.join("\n\n"), env, "Text ohne Metatags kopieren");
	icon(actions, env, "chevron-right", "hv-icon hv-icon-xs hv-sg-chevron");
	const body = el(d, "div", "hv-lyr-body");
	if (!stanzas.length) el(body, "div", { cls: "hv-empty", text: "Der lyrics-Block ist leer." });
	const cols = el(body, "div", "hv-lyr-cols");
	for (const st of stanzas) el(cols, "p", { cls: "hv-lyr-stanza", text: st });
	return root;
}
