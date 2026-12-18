/**
 * Places the note card above (or below) the note in reading view and in Live
 * Preview. In the "side" position the backups and tasks go as compact rows into
 * the margin right of the readable text (like an infobox), the rest of the card
 * stays on top; where the margin is too narrow, and always on phones, the compact
 * rows stay in the card on top. The cards live outside the editor content (in
 * `.cm-sizer` next to the properties, and in the header of the reading view), so
 * the editor never sees them and nothing is written to the note.
 *
 * Reading view: Obsidian renders the note in sections and detaches the ones far
 * outside the viewport, the header (title, properties, our card) included, and it
 * owns the children of `.markdown-preview-sizer` (anything else there is removed on
 * the next pass). So the cards go only into the header and footer sections, found
 * through the renderer even while detached, are updated in place, and every change
 * of their height is reported to the renderer; otherwise its cached header height
 * goes stale and scrolling snaps back at the point where the header is detached.
 */
import { App, MarkdownView, Platform, TFile } from "obsidian";
import { hasHomelabData, isPrivatePath, noteRef } from "./model/index";
import { el } from "./render/dom";
import { hasMainSections, hasScheduleSections, renderNoteCard } from "./render/card";
import { ALBUM_KEY, AlbumTrack, PERSONA_KEY, ParsedAlbum, ParsedPersona, findCodeBlocks, parseAlbum, parsePersona } from "./model/song";
import { PersonaMode, renderAlbum, renderPersona, renderSongCard } from "./render/song";
import { SONG_KEY, parseSongCard } from "./model/songcard";
import type HomelabViewsPlugin from "./main";
import { SongTexts, collectAlbumTracks, personaRef, renderSunoSource, songCardContext, songTexts } from "./song-card";

const CARD = "hv-auto-card";
const SIDE = "hv-auto-side";
/** On the scroller while the suno card stands in the side column (the inline block shows only a hint). */
const SUNO_ASIDE = "hv-suno-aside";
/** Side column width and gap to the text (as in styles.css) plus some air to the pane edge. */
const SIDE_WIDTH = 300;
const SIDE_GAP = 32;
const SIDE_NEEDS = SIDE_WIDTH + SIDE_GAP + 16;

type SlotName = "preview" | "editor";

interface Slot {
	parent: HTMLElement;
	/** Insert before this node (null = append). */
	before: Node | null;
	/** True when an element sits where it should. */
	placed(card: HTMLElement): boolean;
	/** The reading-view section that holds the slot (its height has to be re-measured on changes). */
	section?: "header" | "footer";
}

/** The scrolling pane, the sizer the cards hang in and the element that holds the text column. */
interface Frame {
	scroller: HTMLElement;
	sizer: HTMLElement;
	text: HTMLElement;
}

/** The parts of Obsidian's reading-view renderer used here (not public API, so everything is optional). */
interface PreviewSection {
	el?: HTMLElement;
	resetCompute?: () => void;
}
interface PreviewRenderer {
	header?: PreviewSection | null;
	footer?: PreviewSection | null;
	sections?: PreviewSection[];
	queueRender?: () => void;
}

function previewRenderer(view: MarkdownView): PreviewRenderer | undefined {
	return (view.previewMode as unknown as { renderer?: PreviewRenderer } | undefined)?.renderer;
}

/** Header or footer element of the reading view, also while Obsidian has it detached. */
function previewBox(view: MarkdownView, sizer: HTMLElement, which: "header" | "footer"): HTMLElement | null {
	const box = previewRenderer(view)?.[which]?.el;
	if (box instanceof HTMLElement) return box;
	return sizer.querySelector<HTMLElement>(`:scope > .${which === "header" ? "mod-header" : "mod-footer"}`);
}

/**
 * Reading view: tells the renderer that the section holding `el` changed its height
 * (a code block that renders late or opens a fold). Without that the renderer keeps
 * the old height and the text jumps once the section is detached while scrolling.
 * Does nothing in Live Preview, where the editor measures its widgets itself.
 */
export function remeasureSection(app: App, el: HTMLElement): void {
	if (!el.isConnected || !el.closest(".markdown-preview-view")) return;
	app.workspace.iterateAllLeaves((leaf) => {
		if (!(leaf.view instanceof MarkdownView) || !leaf.view.previewMode?.containerEl.contains(el)) return;
		const r = previewRenderer(leaf.view);
		const section = r?.sections?.find((s) => s.el instanceof HTMLElement && (s.el === el || s.el.contains(el)));
		if (!section || typeof section.resetCompute !== "function" || typeof r?.queueRender !== "function") return;
		section.resetCompute();
		r.queueRender();
	});
}

export class CardInjector {
	/** Notes that contain a `homelab-card` block themselves (then no automatic card). */
	private manual = new Map<string, boolean>();
	/** suno and lyrics blocks per note, for the suno card in the side column. */
	private songs = new Map<string, SongTexts>();
	private songsVersion = 0;
	/** Album notes with their own trackliste block (the album card's short list starts folded). */
	private tracklists = new Set<string>();
	/** Open rows and folds per note (`data-hv-key`), kept across re-renders. */
	private open = new Map<string, Set<string>>();
	/** Last height of each card in a reading-view section, to report changes to the renderer. */
	private heights = new WeakMap<HTMLElement, number>();
	private resize: ResizeObserver | null = null;
	private observed = new WeakSet<HTMLElement>();
	private views = new WeakMap<HTMLElement, MarkdownView>();

	constructor(private plugin: HomelabViewsPlugin) {}

	noteContent(path: string, text: string): void {
		if (isPrivatePath(path)) return;
		this.manual.set(path, /^\s*(`{3,}|~{3,})\s*homelab-card\b/m.test(text));
		const hasList = findCodeBlocks(text, "trackliste").length > 0;
		if (hasList !== this.tracklists.has(path)) {
			if (hasList) this.tracklists.add(path);
			else this.tracklists.delete(path);
			this.songsVersion++;
		}
		const song = songTexts(text);
		const had = this.songs.get(path);
		if (song.suno === undefined && song.lyrics === undefined) {
			if (had) this.songsVersion++;
			this.songs.delete(path);
		} else if (!had || had.suno !== song.suno || had.lyrics !== song.lyrics) {
			this.songs.set(path, song);
			this.songsVersion++;
		}
	}

	refreshAll(): void {
		this.plugin.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) this.refresh(leaf.view);
		});
	}

	removeAll(): void {
		this.resize?.disconnect();
		this.resize = null;
		this.observed = new WeakSet();
		this.plugin.app.workspace.iterateAllLeaves((leaf) => {
			if (!(leaf.view instanceof MarkdownView)) return;
			const view = leaf.view;
			for (const root of this.roots(view)) root.querySelectorAll(`.${CARD}, .${SIDE}`).forEach((e) => e.remove());
			view.containerEl.querySelectorAll(`.${SUNO_ASIDE}`).forEach((e) => e.classList.remove(SUNO_ASIDE));
			const r = previewRenderer(view);
			r?.header?.resetCompute?.();
			r?.footer?.resetCompute?.();
			r?.queueRender?.();
		});
	}

	/** Where cards can be: the view, plus the reading view's header and footer while they are detached. */
	private roots(view: MarkdownView): HTMLElement[] {
		const r = previewRenderer(view);
		const roots: HTMLElement[] = [view.containerEl];
		for (const box of [r?.header?.el, r?.footer?.el]) if (box instanceof HTMLElement && !view.containerEl.contains(box)) roots.push(box);
		return roots;
	}

	private frame(view: MarkdownView, name: SlotName): Frame | null {
		if (name === "preview") {
			const sizer = view.previewMode.containerEl.querySelector<HTMLElement>(".markdown-preview-sizer");
			const scroller = sizer?.closest<HTMLElement>(".markdown-preview-view") ?? sizer?.parentElement;
			return sizer && scroller ? { scroller, sizer, text: sizer } : null;
		}
		const source = view.containerEl.querySelector<HTMLElement>(".markdown-source-view");
		// Only Live Preview; in source mode the frontmatter is plain text and no card is shown.
		if (!source || !source.classList.contains("is-live-preview")) return null;
		const sizer = source.querySelector<HTMLElement>(".cm-sizer");
		const scroller = sizer?.closest<HTMLElement>(".cm-scroller");
		if (!sizer || !scroller) return null;
		// The readable line width limits the content, not necessarily the sizer.
		return { scroller, sizer, text: sizer.querySelector<HTMLElement>(".cm-content") ?? sizer };
	}

	/** Right edge of the text column (viewport), or null when the margin is too narrow (or the mode is hidden). */
	private textRight(f: Frame): number | null {
		const pane = f.scroller.getBoundingClientRect();
		const text = f.text.getBoundingClientRect();
		if (!pane.width || !text.width) return null;
		const scrollbar = f.scroller.offsetWidth - f.scroller.clientWidth;
		if (pane.right - scrollbar - text.right < SIDE_NEEDS) return null;
		return text.right;
	}

	private slot(view: MarkdownView, name: SlotName, bottom: boolean): Slot | null {
		const f = this.frame(view, name);
		if (!f) return null;
		const { sizer } = f;
		if (name === "preview") {
			// Never directly into the sizer: Obsidian removes everything there that is not a section.
			const section = bottom ? "footer" : "header";
			const box = previewBox(view, sizer, section);
			if (!box) return null;
			return { parent: box, before: bottom ? box.firstChild : null, placed: (c) => c.parentElement === box, section };
		}
		const content = sizer.querySelector<HTMLElement>(":scope > .cm-contentContainer");
		if (!content) return null;
		return bottom
			? { parent: sizer, before: content.nextSibling, placed: (c) => c.previousElementSibling === content }
			: { parent: sizer, before: content, placed: (c) => c.nextElementSibling === content };
	}

	/**
	 * The side column hangs in a zero-height anchor at the top of the reading view's
	 * header and of the editor's sizer; the column itself is positioned absolutely in
	 * the anchor, so neither Obsidian's elements nor the text move.
	 */
	private sideSlot(view: MarkdownView, name: SlotName): Slot | null {
		const f = this.frame(view, name);
		if (!f) return null;
		const parent = name === "preview" ? previewBox(view, f.sizer, "header") : f.sizer;
		if (!parent) return null;
		return { parent, before: parent.firstChild, placed: (c) => c.parentElement === parent && !c.previousElementSibling };
	}

	refresh(view: MarkdownView): void {
		const { settings, store } = this.plugin;
		const file = view.file;
		const fm = file ? store.frontmatter(file) : undefined;
		// The persona profile (project Raptured Drum) needs no index, only its own frontmatter.
		const personaRaw = fm?.[PERSONA_KEY];
		const persona: ParsedPersona | undefined = file && personaRaw !== undefined && !isPrivatePath(file.path) ? parsePersona(personaRaw) : undefined;
		// The album profile (project Raptured Drum) with the songs next to the album note.
		const albumRaw = fm?.[ALBUM_KEY];
		const album: ParsedAlbum | undefined = file && albumRaw !== undefined && !isPrivatePath(file.path) ? parseAlbum(albumRaw) : undefined;
		const tracks = file && album?.album ? collectAlbumTracks(this.plugin, file, album.album.titel) : [];
		const homelab = hasHomelabData(fm);
		const suno = file && !isPrivatePath(file.path) ? this.songs.get(file.path)?.suno : undefined;
		// The song profile with revisions and connections read from the vault.
		const songRaw = fm?.[SONG_KEY];
		const song = file && songRaw !== undefined && !isPrivatePath(file.path) ? parseSongCard(songRaw) : undefined;
		const songCtx = file && song?.card ? songCardContext(this.plugin, file, song.card, suno) : undefined;
		const want =
			!!file &&
			settings.autoCard &&
			!isPrivatePath(file.path) &&
			(homelab || !!persona?.persona || !!album?.album || !!song?.card || suno !== undefined) &&
			this.manual.get(file.path) !== true;

		if (file && settings.autoCard && !isPrivatePath(file.path) && !this.manual.has(file.path)) {
			// Learn once whether the note has its own homelab-card block or a suno block.
			const path = file.path;
			void this.plugin.app.vault.cachedRead(file).then((text) => {
				this.noteContent(path, text);
				if (this.manual.get(path) || this.songs.get(path)?.suno !== undefined || this.tracklists.has(path)) this.refresh(view);
			});
		}

		const position = settings.cardPosition;
		const bottom = position === "bottom";
		const compact = position === "side" || Platform.isPhone;
		// An infobox uses the same margin; then everything stays in the card on top.
		const sideAllowed =
			position === "side" && !Platform.isPhone && !fm?.infobox && !view.containerEl.classList.contains("has-infobox");
		const index = file && want && homelab ? store.indexForNote(file.path) : undefined;
		const data = file ? index?.byNote.get(file.path) : undefined;
		const cardData = file && data ? { note: noteRef(file.path), ...data } : undefined;

		for (const name of ["preview", "editor"] as SlotName[]) {
			const frame = want ? this.frame(view, name) : null;
			const sideContent = (!!cardData && hasScheduleSections(cardData)) || !!persona?.persona || !!album?.album || !!song?.card || suno !== undefined;
			const textRight = frame && sideAllowed && sideContent ? this.textRight(frame) : null;
			const side = textRight !== null;
			const sig = file
				? JSON.stringify([
						file.path,
						store.version,
						// Only the schedule rows change by the minute; song notes stay put.
						homelab ? Math.floor(Date.now() / 60_000) : 0,
						settings.displayTz,
						position,
						compact,
						side,
						fm?.backup ?? null,
						fm?.["network-flow"] ?? null,
						personaRaw ?? null,
						albumRaw ?? null,
						tracks,
						songRaw ?? null,
						songCtx ? { ...songCtx, interpret: songCtx.interpret?.name, image: songCtx.image?.src } : null,
						this.tracklists.has(file.path),
						suno ?? null,
						suno !== undefined ? this.songsVersion : 0,
					])
				: "";

			// Card on top (or bottom): without backups and tasks while they sit in the side column.
			const showCard = (!!cardData && (!side || hasMainSections(cardData))) || ((!!persona?.persona || !!album?.album || !!song?.card) && !side);
			this.place(view, name, CARD, bottom ? "is-bottom" : "is-top", showCard ? () => this.slot(view, name, bottom) : null, sig, file?.path, (target) => {
				if (persona?.persona && !side && file) this.persona(target, persona, file.path, Platform.isPhone ? "row" : "top");
				if (album?.album && !side && file) this.album(target, album, tracks, file.path, Platform.isPhone ? "row" : "top");
				if (song?.card && songCtx && !side && file) renderSongCard(target, song.card, song.issues, this.plugin.env(file.path), Platform.isPhone ? "row" : "top", songCtx);
				if (index && cardData) renderNoteCard(target, cardData, index, this.plugin.env(cardData.note.path), side ? { backup: false, tasks: false } : { compact });
			});

			// Side column with the compact rows.
			const anchor = this.place(view, name, SIDE, "", side ? () => this.sideSlot(view, name) : null, sig, file?.path, (target) => {
				const col = el(target, "div", "hv-side-col");
				if (persona?.persona && file) this.persona(col, persona, file.path, "side");
				if (album?.album && file) this.album(col, album, tracks, file.path, "side");
				if (song?.card && songCtx && file) renderSongCard(col, song.card, song.issues, this.plugin.env(file.path), "side", songCtx);
				if (suno !== undefined && file) this.suno(col, suno, file.path);
				if (!index || !cardData || !hasScheduleSections(cardData)) {
					if (!col.firstChild) col.remove();
					return;
				}
				renderNoteCard(col, cardData, index, this.plugin.env(cardData.note.path), {
					app: false,
					energy: false,
					network: false,
					ha: false,
					compact: true,
				});
				if (!col.firstChild) col.remove();
			});
			// The inline suno block steps back to a hint while its card stands at the side.
			this.frame(view, name)?.scroller.toggleClass(SUNO_ASIDE, !!anchor && suno !== undefined);
			const col = anchor?.querySelector<HTMLElement>(":scope > .hv-side-col");
			if (col && textRight !== null && anchor?.isConnected) {
				const base = anchor.getBoundingClientRect();
				if (base.width) col.style.left = `${Math.round(textRight - base.left + SIDE_GAP)}px`;
			}
		}
	}

	/** The persona profile with its picture resolved from the note's folder. */
	private persona(target: HTMLElement, parsed: ParsedPersona, path: string, mode: PersonaMode): void {
		if (!parsed.persona) return;
		const env = this.plugin.env(path);
		const img = parsed.persona.bild ? env.image?.(parsed.persona.bild) : undefined;
		renderPersona(target, parsed.persona, parsed.issues, env, mode, img);
	}

	/** The album profile: cover from the note's folder, performer with the persona's picture. */
	private album(target: HTMLElement, parsed: ParsedAlbum, tracks: AlbumTrack[], path: string, mode: PersonaMode): void {
		const a = parsed.album;
		if (!a) return;
		const env = this.plugin.env(path);
		const cover = a.cover ? env.image?.(a.cover) : undefined;
		const interpret = a.interpret?.link ? personaRef(this.plugin, a.interpret.link, path) : undefined;
		renderAlbum(target, a, parsed.issues, env, mode, tracks, cover, interpret, this.tracklists.has(path));
	}

	/** The suno card of the note; a linked lyrics note is read once and then redrawn. */
	private suno(target: HTMLElement, source: string, path: string): void {
		const box = el(target, "div", "hv-side-suno");
		renderSunoSource(this.plugin, box, source, path, (p) => {
			const known = this.songs.get(p);
			if (!known && !this.manual.has(p)) {
				const file = this.plugin.app.vault.getAbstractFileByPath(p);
				if (file instanceof TFile && !isPrivatePath(p))
					void this.plugin.app.vault.cachedRead(file).then((text) => {
						this.noteContent(p, text);
						this.refreshAll();
					});
			}
			return known;
		});
	}

	/**
	 * Keeps, moves, updates or removes the element of class `cls` in slot `name`.
	 * The element stays where it is as long as the slot wants it; a new signature
	 * renders fresh content and swaps it in only when it differs. Returns the element
	 * in place (or null when the slot wants none).
	 */
	private place(
		view: MarkdownView,
		name: SlotName,
		cls: string,
		extraCls: string,
		locate: (() => Slot | null) | null,
		sig: string,
		path: string | undefined,
		render: (target: HTMLElement) => void,
	): HTMLElement | null {
		const existing: HTMLElement[] = [];
		for (const root of this.roots(view)) existing.push(...Array.from(root.querySelectorAll<HTMLElement>(`.${cls}[data-slot="${name}"]`)));
		const drop = (c: HTMLElement) => {
			const section = c.dataset.section as Slot["section"] | undefined;
			c.remove();
			if (section) this.remeasure(view, section);
		};
		let slot = locate && path ? locate() : null;
		if (!slot || !path) {
			existing.forEach(drop);
			return null;
		}
		const want = slot;
		let host = existing.find((c) => want.placed(c) && c.dataset.path === path) ?? existing.find((c) => c.dataset.path === path);
		for (const c of existing) if (c !== host) drop(c);

		let fresh: HTMLElement | null = null;
		if (!host || host.dataset.sig !== sig) {
			fresh = document.createElement("div");
			render(fresh);
			if (!fresh.firstChild) {
				if (host) drop(host);
				return null;
			}
			this.restoreOpen(fresh, path);
		}

		if (!host) {
			host = document.createElement("div");
			host.dataset.slot = name;
			host.dataset.path = path;
			host.setAttribute("contenteditable", "false");
			// Keep the editor from moving the cursor or taking focus when the card is clicked.
			if (name === "editor") host.addEventListener("mousedown", (e) => e.stopPropagation());
			this.recordOpen(host, path);
		}
		host.className = extraCls ? `${cls} ${extraCls}` : cls;
		if (fresh) {
			// Swap only when something changed (e.g. the countdown to the next run), so the height stays put.
			if (fresh.innerHTML !== host.innerHTML) host.replaceChildren(...Array.from(fresh.childNodes));
			host.dataset.sig = sig;
		}
		if (!slot.placed(host)) {
			// Locate again: a removed element may have been the reference node.
			slot = locate?.() ?? slot;
			slot.parent.insertBefore(host, slot.before === host ? host.nextSibling : slot.before);
		}
		if (slot.section) {
			host.dataset.section = slot.section;
			this.views.set(host, view);
			this.watch(view, host, slot.section);
		} else delete host.dataset.section;
		return host;
	}

	/** Reports height changes of a card in the reading view's header or footer to the renderer. */
	private watch(view: MarkdownView, host: HTMLElement, section: "header" | "footer"): void {
		const h = host.offsetHeight;
		if (host.isConnected && h && this.heights.get(host) !== h) {
			this.heights.set(host, h);
			this.remeasure(view, section);
		}
		if (typeof ResizeObserver === "undefined") return;
		if (!this.resize) {
			this.resize = new ResizeObserver((entries) => {
				for (const entry of entries) {
					const target = entry.target as HTMLElement;
					const which = target.dataset.section as Slot["section"] | undefined;
					const height = target.offsetHeight;
					// Detached or hidden (other mode): nothing to report, the renderer measures on attach.
					if (!which || !target.isConnected || !height || this.heights.get(target) === height) continue;
					this.heights.set(target, height);
					const owner = this.views.get(target);
					if (owner) this.remeasure(owner, which);
				}
			});
		}
		if (this.observed.has(host)) return;
		this.observed.add(host);
		this.resize.observe(host);
	}

	/** Tells the reading view to measure its header or footer again (as Obsidian does when it changes them itself). */
	private remeasure(view: MarkdownView, section: "header" | "footer"): void {
		const r = previewRenderer(view);
		const s = r?.[section];
		if (!s || typeof s.resetCompute !== "function" || typeof r?.queueRender !== "function") return;
		s.resetCompute();
		r.queueRender();
	}

	private restoreOpen(target: HTMLElement, path: string): void {
		const open = this.open.get(path);
		if (!open?.size) return;
		target.querySelectorAll<HTMLDetailsElement>("details[data-hv-key]").forEach((d) => {
			if (open.has(d.dataset.hvKey ?? "")) d.open = true;
		});
	}

	/** Records every toggle of the rows and folds of the note (`toggle` does not bubble, hence capture). */
	private recordOpen(host: HTMLElement, path: string): void {
		host.addEventListener(
			"toggle",
			(e) => {
				const d = e.target as HTMLDetailsElement;
				const key = d.dataset?.hvKey;
				if (!key) return;
				const open = this.open.get(path) ?? new Set<string>();
				this.open.set(path, open);
				if (d.open) open.add(key);
				else open.delete(key);
			},
			true,
		);
	}
}
