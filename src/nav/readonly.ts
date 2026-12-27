/**
 * Doku-Navigation, shared module (see model.ts): sets with `readonly: true`. Their notes open in
 * reading view only, in every tab and however they were opened.
 *
 * Every way to open a note or to switch its mode (link, search, history, button, command) ends in
 * MarkdownView.setState, so the mode is corrected there, before the editor shows. A tab keeps its
 * mode when it opens another note, so the mode it had before is remembered and put back.
 */
import { MarkdownView } from "obsidian";
import type { App, ViewStateResult } from "obsidian";

type SetState = (this: MarkdownView, state: unknown, result: ViewStateResult) => Promise<void>;

export class ReadOnlyNotes {
	/** Views held in reading view, with the mode they had before and whether their editor shows the source. */
	private held = new Map<MarkdownView, { mode: string; source: unknown }>();
	private restorePatch: (() => void) | null = null;

	constructor(
		private app: App,
		/** Whether the note at `path` is read-only now. */
		private locked: (path: string) => boolean,
	) {}

	load(): void {
		const proto = MarkdownView.prototype as unknown as { setState: SetState };
		const original = proto.setState;
		const own = Object.prototype.hasOwnProperty.call(proto, "setState");
		const adjust = (view: MarkdownView, state: unknown) => this.adjust(view, state);
		const patched: SetState = function (state, result) {
			return original.call(this, adjust(this, state), result);
		};
		proto.setState = patched;
		this.restorePatch = () => {
			// Another plugin may have patched on top; then ours stays and passes everything through.
			if (proto.setState !== patched) return;
			if (own) proto.setState = original;
			else delete (proto as { setState?: SetState }).setState;
		};
	}

	/** Call once `locked` answers false for every note: gives the tabs their mode back. */
	unload(): void {
		this.apply();
		this.restorePatch?.();
		this.restorePatch = null;
	}

	/** Brings the open tabs in line after the read-only folders or the setting changed. */
	apply(): void {
		const open = new Set<MarkdownView>();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const { view } = leaf;
			if (!(view instanceof MarkdownView)) return;
			open.add(view);
			const locked = !!view.file && this.locked(view.file.path);
			this.showButton(view, !locked);
			if (locked ? view.getMode() === "preview" && this.held.has(view) : !this.held.has(view)) return;
			const viewState = leaf.getViewState();
			// Without a mode, adjust() decides: reading view when locked, else the mode from before.
			const { mode: _mode, ...state } = viewState.state ?? {};
			void leaf.setViewState({ ...viewState, state });
		});
		for (const view of this.held.keys()) if (!open.has(view)) this.held.delete(view);
	}

	/** The state a view gets instead of `state`. */
	private adjust(view: MarkdownView, state: unknown): unknown {
		if (!state || typeof state !== "object") return state;
		const s = state as { file?: unknown; mode?: unknown };
		const path = typeof s.file === "string" ? s.file : view.file?.path;
		if (path === undefined) return state;
		const locked = this.locked(path);
		this.showButton(view, !locked);
		if (locked) {
			const held = this.held.get(view) ?? { mode: view.getMode(), source: view.getState().source };
			this.held.set(view, held);
			return { ...s, mode: "preview", source: held.source };
		}
		const before = this.held.get(view);
		if (before === undefined) return state;
		this.held.delete(view);
		// The history brings its own mode.
		return typeof s.mode === "string" ? state : { ...s, mode: before.mode };
	}

	/** The button that switches to editing would do nothing on a read-only note. */
	private showButton(view: MarkdownView, show: boolean): void {
		const button = (view as unknown as { modeButtonEl?: HTMLElement | null }).modeButtonEl;
		if (button) button.style.display = show ? "" : "none";
	}
}
