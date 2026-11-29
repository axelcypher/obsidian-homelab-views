/**
 * Places the note card above (or below) the note in reading view and in Live
 * Preview. In the "side" position the backups and tasks go as compact rows into
 * the margin right of the readable text (like an infobox), the rest of the card
 * stays on top; where the margin is too narrow, and always on phones, the compact
 * rows stay in the card on top. The cards live outside the editor content (in
 * `.cm-sizer` next to the properties, and in the header of the reading view), so
 * the editor never sees them and nothing is written to the note.
 */
import { MarkdownView, Platform } from "obsidian";
import { hasHomelabData, isPrivatePath, noteRef } from "./model/index";
import { el } from "./render/dom";
import { hasMainSections, hasScheduleSections, renderNoteCard } from "./render/card";
import type HomelabViewsPlugin from "./main";

const CARD = "hv-auto-card";
const SIDE = "hv-auto-side";
const SIDE_HOST = "hv-side-host";
/** Side column width and gap to the text (as in styles.css) plus some air to the pane edge. */
const SIDE_WIDTH = 300;
const SIDE_GAP = 32;
const SIDE_NEEDS = SIDE_WIDTH + SIDE_GAP + 16;

type SlotName = "preview" | "editor";

interface Slot {
	parent: HTMLElement;
	/** Insert before this node (null = append). */
	before: Node | null;
	/** True when an existing card sits where it should. */
	placed(card: HTMLElement): boolean;
}

/** The scrolling pane, the sizer the cards hang in and the element that holds the text column. */
interface Frame {
	scroller: HTMLElement;
	sizer: HTMLElement;
	text: HTMLElement;
}

export class CardInjector {
	/** Notes that contain a `homelab-card` block themselves (then no automatic card). */
	private manual = new Map<string, boolean>();
	/** Open rows and folds per note (`data-hv-key`), kept across the per-minute re-render. */
	private open = new Map<string, Set<string>>();

	constructor(private plugin: HomelabViewsPlugin) {}

	noteContent(path: string, text: string): void {
		if (isPrivatePath(path)) return;
		this.manual.set(path, /^\s*(`{3,}|~{3,})\s*homelab-card\b/m.test(text));
	}

	refreshAll(): void {
		this.plugin.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) this.refresh(leaf.view);
		});
	}

	removeAll(): void {
		this.plugin.app.workspace.iterateAllLeaves((leaf) => {
			if (!(leaf.view instanceof MarkdownView)) return;
			const c = leaf.view.containerEl;
			c.querySelectorAll(`.${CARD}, .${SIDE}`).forEach((e) => e.remove());
			c.querySelectorAll(`.${SIDE_HOST}`).forEach((e) => e.classList.remove(SIDE_HOST));
		});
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
			const box = sizer.querySelector<HTMLElement>(`:scope > ${bottom ? ".mod-footer" : ".mod-header"}`);
			if (box) return { parent: box, before: bottom ? box.firstChild : null, placed: (c) => c.parentElement === box };
			return {
				parent: sizer,
				before: bottom ? null : sizer.firstChild,
				placed: (c) => c.parentElement === sizer && (bottom ? !c.nextElementSibling : !c.previousElementSibling),
			};
		}
		const content = sizer.querySelector<HTMLElement>(":scope > .cm-contentContainer");
		if (!content) return null;
		return bottom
			? { parent: sizer, before: content.nextSibling, placed: (c) => c.previousElementSibling === content }
			: { parent: sizer, before: content, placed: (c) => c.nextElementSibling === content };
	}

	/** The side column hangs in the reading view's header (or the sizer) and at the end of the editor's sizer; it is positioned absolutely. */
	private sideSlot(view: MarkdownView, name: SlotName): Slot | null {
		const f = this.frame(view, name);
		if (!f) return null;
		const parent = (name === "preview" && f.sizer.querySelector<HTMLElement>(":scope > .mod-header")) || f.sizer;
		return { parent, before: null, placed: (c) => c.parentElement === parent };
	}

	refresh(view: MarkdownView): void {
		const { settings, store } = this.plugin;
		const file = view.file;
		const fm = file ? store.frontmatter(file) : undefined;
		const want =
			!!file && settings.autoCard && !isPrivatePath(file.path) && hasHomelabData(fm) && this.manual.get(file.path) !== true;

		if (file && want && !this.manual.has(file.path)) {
			// Learn once whether the note has its own homelab-card block.
			const path = file.path;
			void this.plugin.app.vault.cachedRead(file).then((text) => {
				const before = this.manual.get(path);
				this.noteContent(path, text);
				if (this.manual.get(path) !== before && this.manual.get(path)) this.refresh(view);
			});
		}

		const position = settings.cardPosition;
		const bottom = position === "bottom";
		const compact = position === "side" || Platform.isPhone;
		// An infobox uses the same margin; then everything stays in the card on top.
		const sideAllowed =
			position === "side" && !Platform.isPhone && !fm?.infobox && !view.containerEl.classList.contains("has-infobox");
		const index = file && want ? store.indexForNote(file.path) : undefined;
		const data = file ? index?.byNote.get(file.path) : undefined;
		const cardData = file && data ? { note: noteRef(file.path), ...data } : undefined;

		for (const name of ["preview", "editor"] as SlotName[]) {
			const frame = want ? this.frame(view, name) : null;
			const textRight = frame && sideAllowed && cardData && hasScheduleSections(cardData) ? this.textRight(frame) : null;
			const side = textRight !== null;
			const sig = file
				? JSON.stringify([
						file.path,
						store.version,
						Math.floor(Date.now() / 60_000),
						settings.displayTz,
						position,
						compact,
						side,
						fm?.backup ?? null,
						fm?.["network-flow"] ?? null,
					])
				: "";

			// Card on top (or bottom): without backups and tasks while they sit in the side column.
			const showCard = !!cardData && (!side || hasMainSections(cardData));
			this.place(view, name, CARD, showCard ? this.slot(view, name, bottom) : null, sig, file?.path, (host) => {
				host.classList.add(bottom ? "is-bottom" : "is-top");
				if (index && cardData) renderNoteCard(host, cardData, index, this.plugin.env(cardData.note.path), side ? { backup: false, tasks: false } : { compact });
			});

			// Side column with the compact rows.
			const sideHost = this.place(view, name, SIDE, side ? this.sideSlot(view, name) : null, sig, file?.path, (host) => {
				if (index && cardData)
					renderNoteCard(host, cardData, index, this.plugin.env(cardData.note.path), {
						app: false,
						energy: false,
						network: false,
						ha: false,
						compact: true,
					});
			});
			frame?.sizer.classList.toggle(SIDE_HOST, !!sideHost);
			if (sideHost && textRight !== null) {
				// Measured against the element it is positioned in (the sizer, or the header if that is positioned).
				const base = (sideHost.offsetParent as HTMLElement | null) ?? frame?.sizer;
				if (base) sideHost.style.left = `${Math.round(textRight - base.getBoundingClientRect().left + SIDE_GAP)}px`;
			}
		}
	}

	/**
	 * Keeps, replaces or removes the element of class `cls` in slot `name`. Returns the
	 * element in place (or null when the slot wants none).
	 */
	private place(
		view: MarkdownView,
		name: SlotName,
		cls: string,
		current: Slot | null,
		sig: string,
		path: string | undefined,
		render: (host: HTMLElement) => void,
	): HTMLElement | null {
		const existing = Array.from(view.containerEl.querySelectorAll<HTMLElement>(`.${cls}[data-slot="${name}"]`));
		const keep = existing.find((c) => current && c.dataset.sig === sig && current.placed(c));
		for (const c of existing) if (c !== keep) c.remove();
		if (!current || !path) return null;
		if (keep) return keep;

		// Locate again: the removed element may have been the reference node.
		const slot = cls === SIDE ? this.sideSlot(view, name) : this.slot(view, name, this.plugin.settings.cardPosition === "bottom");
		if (!slot) return null;
		const host = el(slot.parent, "div", { cls, attr: { "data-slot": name } });
		host.dataset.sig = sig;
		host.setAttribute("contenteditable", "false");
		// Keep the editor from moving the cursor or taking focus when the card is clicked.
		if (name === "editor") host.addEventListener("mousedown", (e) => e.stopPropagation());
		slot.parent.insertBefore(host, slot.before);
		render(host);
		if (!host.firstChild) {
			host.remove();
			return null;
		}
		this.keepOpen(host, path);
		return host;
	}

	/** Restores open rows and folds of the note and records every toggle (`toggle` does not bubble, hence capture). */
	private keepOpen(host: HTMLElement, path: string): void {
		const open = this.open.get(path) ?? new Set<string>();
		this.open.set(path, open);
		host.querySelectorAll<HTMLDetailsElement>("details[data-hv-key]").forEach((d) => {
			if (open.has(d.dataset.hvKey ?? "")) d.open = true;
		});
		host.addEventListener(
			"toggle",
			(e) => {
				const d = e.target as HTMLDetailsElement;
				const key = d.dataset?.hvKey;
				if (!key) return;
				if (d.open) open.add(key);
				else open.delete(key);
			},
			true,
		);
	}
}
