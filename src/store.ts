/**
 * Reads frontmatter from Obsidian's metadata cache (never the files), builds
 * the index lazily and tells the views when homelab frontmatter changed.
 */
import { App, Events, TFile, debounce } from "obsidian";
import {
	BACKUP_KEY,
	HomelabIndex,
	NETWORK_KEY,
	TASKS_KEY,
	APP_KEY,
	ENERGY_KEY,
	HA_KEY,
	HA_REGISTRY_KEY,
	MONITORING_KEY,
	STOERUNG_KEY,
	ALARMREGELN_KEY,
	NoteRecord,
	buildIndex,
	hasHomelabData,
	inFolder,
	isPrivatePath,
} from "./model/index";

export function parentFolder(path: string): string {
	return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
}

export class HomelabStore extends Events {
	/** Increases with every change, so cached renderings know when to refresh. */
	version = 0;
	private cache = new Map<string, HomelabIndex>();
	/** Last seen homelab frontmatter per path, to ignore edits that do not touch it. */
	private signatures = new Map<string, string>();
	private notify = debounce(() => this.trigger("changed"), 250, true);

	constructor(
		private app: App,
		private root: () => string,
	) {
		super();
	}

	/** Homelab frontmatter of a note; for notes with `ha` also the headings (the entries link to them). */
	static signature(fm: Record<string, unknown> | null | undefined, headings?: string[]): string {
		if (!hasHomelabData(fm) || !fm) return "";
		return JSON.stringify([
			fm[BACKUP_KEY] ?? null,
			// Without a value the key is an error, unlike a note without it.
			fm[NETWORK_KEY] === undefined ? "" : fm[NETWORK_KEY],
			fm[TASKS_KEY] ?? null,
			fm[APP_KEY] ?? null,
			fm[ENERGY_KEY] ?? null,
			fm[HA_KEY] ?? null,
			fm[HA_REGISTRY_KEY] ?? null,
			fm[MONITORING_KEY] ?? null,
			fm[STOERUNG_KEY] ?? null,
			fm[ALARMREGELN_KEY] ?? null,
			fm[HA_KEY] !== undefined ? headings ?? null : null,
		]);
	}

	frontmatter(file: TFile): Record<string, unknown> | undefined {
		return this.app.metadataCache.getFileCache(file)?.frontmatter;
	}

	headings(file: TFile): string[] | undefined {
		return this.app.metadataCache.getFileCache(file)?.headings?.map((h) => h.heading);
	}

	private sig(file: TFile): string {
		return HomelabStore.signature(this.frontmatter(file), this.headings(file));
	}

	private records(folder: string): NoteRecord[] {
		const out: NoteRecord[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (!inFolder(file.path, folder) || isPrivatePath(file.path)) continue;
			const fm = this.frontmatter(file);
			if (hasHomelabData(fm)) out.push({ path: file.path, frontmatter: fm, ...(fm?.[HA_KEY] !== undefined ? { headings: this.headings(file) ?? [] } : {}) });
		}
		return out;
	}

	/** Notes the signatures of the notes in an index, so that their changes and their removal count. */
	private remember(idx: HomelabIndex): void {
		for (const e of [...idx.backups, ...idx.network, ...idx.tasks, ...idx.apps, ...idx.energy, ...idx.ha, ...idx.haRegistries, ...idx.monitoring, ...idx.stoerungen, ...idx.alarmregelnAll]) {
			const file = this.app.vault.getAbstractFileByPath(e.note.path);
			if (file instanceof TFile) this.signatures.set(file.path, this.sig(file));
		}
	}

	/** Index of all notes in `folder` (default: the root folder from the settings). */
	index(folder = this.root()): HomelabIndex {
		const key = `f:${folder}`;
		let idx = this.cache.get(key);
		if (!idx) {
			idx = buildIndex(this.records(folder));
			this.cache.set(key, idx);
			this.remember(idx);
		}
		return idx;
	}

	/**
	 * Index for the card of one note: the root folder plus the note's own folder,
	 * so notes outside the root (e.g. examples) still resolve their neighbours.
	 */
	indexForNote(path: string): HomelabIndex {
		const root = this.root();
		if (inFolder(path, root)) return this.index(root);
		const parent = parentFolder(path);
		const key = `n:${root}|${parent}`;
		let idx = this.cache.get(key);
		if (!idx) {
			const seen = new Set<string>();
			const records = [...this.records(root), ...this.records(parent)].filter((r) => {
				if (seen.has(r.path)) return false;
				seen.add(r.path);
				return true;
			});
			// Only direct siblings of the note's folder, not the whole subtree
			idx = buildIndex(records.filter((r) => inFolder(r.path, root) || parentFolder(r.path) === parent));
			this.cache.set(key, idx);
			this.remember(idx);
		}
		return idx;
	}

	/** Folder of the index for a view with an optional `path` option. */
	baseFolder(path: string | undefined): string {
		const root = this.root();
		if (!path) return root;
		return inFolder(path, root) ? root : path;
	}

	/** Called on metadata changes; returns true when homelab frontmatter of the file changed. */
	fileChanged(file: TFile): boolean {
		if (isPrivatePath(file.path)) return false;
		const sig = this.sig(file);
		const before = this.signatures.get(file.path) ?? "";
		if (sig === before) return false;
		if (sig) this.signatures.set(file.path, sig);
		else this.signatures.delete(file.path);
		this.invalidate();
		return true;
	}

	fileRemoved(path: string): void {
		if (this.signatures.delete(path)) this.invalidate();
	}

	invalidate(): void {
		this.version++;
		this.cache.clear();
		this.notify();
	}
}
