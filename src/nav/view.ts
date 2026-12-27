/**
 * Doku-Navigation, shared module (see model.ts): Obsidian glue. Finds every `_nav.md`, keeps the
 * parsed sets current and shows each set in its own side panel (ItemView), one sidebar tab per set
 * with the set's title and icon.
 *
 * Several plugins carry this module (DOC_NAV_PLUGINS). Each has its own view type, command ids
 * (Obsidian prefixes them with the plugin id), CSS prefix and setting. When more than one of them
 * is active in a vault, only the first in DOC_NAV_PLUGINS shows the navigation; the others show a
 * hint in their panel and hide their ribbon icon and commands. They agree through
 * `plugin.docNavActive()` and the workspace event DOC_NAV_EVENT.
 */
import { ItemView, Keymap, MarkdownView, Menu, Plugin, TFile, TFolder, WorkspaceLeaf, debounce, setIcon } from "obsidian";
import type { ViewStateResult } from "obsidian";
import { NAV_FILE, NavSet, isNavPath, isReadOnlyPath, parseNav, setForPath, sortSets } from "./model";
import { ReadOnlyNotes } from "./readonly";
import { NavEnv, NavState, NoteLink, expandTo, renderNavPanel, setHas } from "./render";

/** Plugins with this module, by priority. */
export const DOC_NAV_PLUGINS: { id: string; name: string }[] = [
	{ id: "axlc-homelab-views", name: "Homelab Views" },
	{ id: "axlc-work-cards", name: "Work Cards" },
];
export const DOC_NAV_EVENT = "axlc-doc-nav:changed";

export interface DocNavConfig {
	/** View type, unique per plugin. */
	viewType: string;
	/** CSS prefix of the plugin ("hv", "wc"). */
	prefix: string;
	hoverSource: string;
	/** Navigation switched on in the plugin settings. */
	enabled(): boolean;
	/** The set follows the open note. */
	follow(): boolean;
	/** Paths that are never read (`_privat/`, `_private/`). */
	isPrivate(path: string): boolean;
	/** Whether the panel was placed in the left sidebar once; set after the first placement. */
	placed(): boolean;
	markPlaced(): Promise<void>;
	/** Opens the plugin's settings tab. */
	openSettings(): void;
}

interface PluginsApi {
	plugins?: Record<string, { docNavActive?: () => boolean } | undefined>;
}
/** Storage per vault and device; missing in older Obsidian versions. */
interface LocalStore {
	loadLocalStorage?(key: string): unknown;
	saveLocalStorage?(key: string, data: unknown): void;
}
interface CommandsApi {
	executeCommandById?(id: string): boolean;
}

export class DocNav {
	readonly sets = new Map<string, NavSet>();
	readonly views = new Set<DocNavView>();
	private ribbon: HTMLElement | null = null;
	private unloading = false;
	private ready = false;
	/** Sets that had their chance of a panel: a missing one was closed by the user and stays closed. */
	private offered = new Set<string>();
	readonly refresh = debounce(() => void this.setsChanged(), 200, true);
	private readOnly: ReadOnlyNotes;
	/** Folders of the last session: Obsidian restores the tabs before the `_nav.md` files are read. */
	private lastSets: Pick<NavSet, "folder" | "readonly">[] = [];
	private rescan = debounce(() => void this.scan(), 300, true);

	constructor(
		readonly plugin: Plugin,
		readonly cfg: DocNavConfig,
	) {
		this.readOnly = new ReadOnlyNotes(plugin.app, (path) => this.active() && isReadOnlyPath(this.ready ? [...this.sets.values()] : this.lastSets, path));
	}

	load(): void {
		const { plugin, cfg } = this;
		const { app } = plugin;
		this.lastSets = this.loadLastSets();
		this.readOnly.load();
		plugin.registerView(cfg.viewType, (leaf) => new DocNavView(leaf, this));
		this.ribbon = plugin.addRibbonIcon("list-tree", "Doku-Navigation öffnen", () => void this.open());
		plugin.addCommand({
			id: "open-doc-nav",
			name: "Doku-Navigation öffnen",
			checkCallback: (checking) => {
				if (!this.active()) return false;
				if (!checking) void this.open();
				return true;
			},
		});
		plugin.addCommand({
			id: "reveal-in-doc-nav",
			name: "Aktuelle Notiz in der Doku-Navigation zeigen",
			checkCallback: (checking) => {
				const file = app.workspace.getActiveFile();
				if (!this.active() || !file) return false;
				if (!checking) void this.open().then(() => this.views.forEach((v) => v.revealActive(true)));
				return true;
			},
		});

		const isNav = (f: unknown): f is TFile => f instanceof TFile && f.name === NAV_FILE && !cfg.isPrivate(f.path);
		plugin.registerEvent(app.vault.on("create", (f) => isNav(f) && void this.read(f)));
		plugin.registerEvent(app.vault.on("modify", (f) => isNav(f) && void this.read(f)));
		plugin.registerEvent(
			app.vault.on("delete", (f) => {
				if (f instanceof TFolder) this.rescan();
				else if (this.sets.delete(f.path)) this.refresh();
			}),
		);
		plugin.registerEvent(
			app.vault.on("rename", (f, oldPath) => {
				if (f instanceof TFolder) return this.rescan();
				if (isNavPath(oldPath) && this.sets.delete(oldPath)) this.refresh();
				if (isNav(f)) void this.read(f);
				else this.refresh(); // a renamed note changes which links resolve
			}),
		);
		// New and removed notes change which links resolve.
		plugin.registerEvent(app.metadataCache.on("resolved", () => this.ready && this.refresh()));
		plugin.registerEvent(app.workspace.on("file-open", () => this.fileOpened()));
		// Another plugin with this module was loaded, unloaded or switched its navigation.
		plugin.registerEvent(app.workspace.on(DOC_NAV_EVENT as "quit", () => this.update()));

		app.workspace.onLayoutReady(async () => {
			await this.scan();
			this.offered = new Set(this.loadOffered() ?? this.sets.keys());
			this.saveOffered();
			this.ready = true;
			this.saveLastSets();
			this.announce();
			this.update();
			await this.revive();
			await this.placeOnce();
			// Obsidian rebuilds open panels asynchronously after a plugin update; check once more.
			window.setTimeout(() => void this.revive(), 1000);
		});
	}

	unload(): void {
		this.unloading = true;
		this.readOnly.unload();
		this.announce();
	}

	/** Called after the plugin setting changed. */
	settingsChanged(): void {
		this.announce();
		this.update();
	}

	/** True when this plugin shows the navigation: switched on and no plugin before it shows it. */
	active(): boolean {
		return !this.unloading && this.cfg.enabled() && !this.shownBy();
	}

	/** The plugin that shows the navigation instead of this one, if any. */
	shownBy(): { id: string; name: string } | null {
		const own = this.plugin.manifest.id;
		const plugins = (this.plugin.app as unknown as { plugins?: PluginsApi }).plugins?.plugins ?? {};
		for (const p of DOC_NAV_PLUGINS) {
			if (p.id === own) return null;
			const other = plugins[p.id];
			if (other && typeof other.docNavActive === "function" && other.docNavActive()) return p;
		}
		return null;
	}

	private announce(): void {
		this.plugin.app.workspace.trigger(DOC_NAV_EVENT);
	}

	private update(): void {
		if (this.ribbon) this.ribbon.style.display = this.active() ? "" : "none";
		this.readOnly.apply();
		this.renderViews(false);
	}

	private renderViews(reveal: boolean): void {
		for (const v of this.views) v.render(reveal);
	}

	sortedSets(): NavSet[] {
		return sortSets([...this.sets.values()]);
	}

	private async scan(): Promise<void> {
		const { vault } = this.plugin.app;
		const files = vault.getMarkdownFiles().filter((f) => f.name === NAV_FILE && !this.cfg.isPrivate(f.path));
		const next = new Map<string, NavSet>();
		for (const f of files) {
			const set = await this.parse(f);
			if (set) next.set(f.path, set);
		}
		this.sets.clear();
		for (const [k, v] of next) this.sets.set(k, v);
		this.refresh();
	}

	private async read(f: TFile): Promise<void> {
		const set = await this.parse(f);
		if (!set) return;
		this.sets.set(f.path, set);
		this.refresh();
	}

	/** The set of one file; if it cannot be read, the last known one, so that the others still show. */
	private async parse(f: TFile): Promise<NavSet | undefined> {
		try {
			return parseNav(await this.plugin.app.vault.cachedRead(f), f.path);
		} catch (e) {
			console.error("[Doku-Navigation] reading failed", f.path, e);
			return this.sets.get(f.path);
		}
	}

	/** The panels of this plugin (also ones Obsidian has not loaded yet). */
	private leaves(): WorkspaceLeaf[] {
		return this.plugin.app.workspace.getLeavesOfType(this.cfg.viewType);
	}

	/** The panel showing the set at `path`. */
	private leafFor(path: string): WorkspaceLeaf | undefined {
		return this.leaves().find((l) => leafSet(l) === path);
	}

	/**
	 * Opens the navigation: one panel per set in the left sidebar, then shows the panel of the set
	 * the open note belongs to (or the first set).
	 */
	async open(): Promise<void> {
		const { workspace } = this.plugin.app;
		await this.revive();
		await this.syncLeaves("all");
		const sets = this.sortedSets();
		const file = workspace.getActiveFile();
		const want = (file && setForPath(sets, file.path)?.path) || sets[0]?.path;
		const leaf = (want && this.leafFor(want)) || this.leaves()[0];
		if (leaf) await workspace.revealLeaf(leaf);
	}

	/**
	 * Gives every set its own panel: panels without a valid set (older versions had one panel for
	 * all sets) take a set that has none, panels of removed sets close, and missing panels are added
	 * to the left sidebar: for "all" sets, or only for "new" ones (a panel the user closed stays
	 * closed). Without any set one panel stays to show the hint.
	 */
	private async syncLeaves(create: "all" | "new"): Promise<void> {
		if (this.unloading || !this.active()) return;
		const { workspace } = this.plugin.app;
		const sets = this.sortedSets();
		const closed = create === "all" ? new Set<string>() : this.offered;
		this.offered = new Set(this.sets.keys());
		this.saveOffered();
		const taken = new Set<string>();
		const free: WorkspaceLeaf[] = [];
		for (const leaf of this.leaves()) {
			const path = leafSet(leaf);
			if (path && this.sets.has(path) && !taken.has(path)) taken.add(path);
			else free.push(leaf);
		}
		for (const set of sets) {
			if (taken.has(set.path)) continue;
			// A panel that never had a set takes a closed one, too.
			const blank = free.findIndex((l) => !leafSet(l));
			if (closed.has(set.path) && blank < 0) continue;
			const leaf = (closed.has(set.path) ? free.splice(blank, 1)[0] : free.shift()) ?? workspace.getLeftLeaf(false);
			if (!leaf) continue;
			await leaf.setViewState({ type: this.cfg.viewType, state: { nav: { set: set.path } } });
			taken.add(set.path);
		}
		if (!sets.length && !taken.size && !free.length) {
			const leaf = workspace.getLeftLeaf(false);
			if (leaf) await leaf.setViewState({ type: this.cfg.viewType });
			return;
		}
		for (const leaf of sets.length ? free : free.slice(1)) leaf.detach();
	}

	/**
	 * The offered sets of the last session on this device, so that a set that arrived in the meantime
	 * (sync, git) still gets its panel; undefined on the first start with this version.
	 */
	private loadOffered(): string[] | undefined {
		const saved: unknown = (this.plugin.app as unknown as LocalStore).loadLocalStorage?.(`${this.cfg.viewType}-offered`);
		return Array.isArray(saved) ? saved.map(String) : undefined;
	}

	private saveOffered(): void {
		(this.plugin.app as unknown as LocalStore).saveLocalStorage?.(`${this.cfg.viewType}-offered`, [...this.offered]);
	}

	private loadLastSets(): Pick<NavSet, "folder" | "readonly">[] {
		const saved: unknown = (this.plugin.app as unknown as LocalStore).loadLocalStorage?.(`${this.cfg.viewType}-sets`);
		if (!Array.isArray(saved)) return [];
		return (saved as ({ folder?: unknown; readonly?: unknown } | null)[]).map((s) => ({ folder: String(s?.folder ?? ""), readonly: s?.readonly === true }));
	}

	private saveLastSets(): void {
		const sets = [...this.sets.values()].map(({ folder, readonly }) => ({ folder, readonly }));
		(this.plugin.app as unknown as LocalStore).saveLocalStorage?.(`${this.cfg.viewType}-sets`, sets);
	}

	/** Sets were read, changed or removed: adjust the panels (when the navigation is open) and redraw. */
	private async setsChanged(): Promise<void> {
		if (this.ready) this.saveLastSets();
		this.readOnly.apply();
		if (this.ready && this.leaves().length) await this.syncLeaves("new");
		this.renderViews(false);
	}

	/** A note was opened: with "follow", a visible panel switches to the tab of the note's set. */
	private fileOpened(): void {
		const file = this.plugin.app.workspace.getActiveFile();
		if (file && this.active() && this.cfg.follow()) {
			const shown = [...this.views].find((v) => v.containerEl.isShown());
			const current = shown?.set();
			const home = setForPath(this.sortedSets(), file.path);
			if (shown && home && current !== home) {
				const env = this.env(shown);
				const inCurrent = current && setHas(current, file.path, (l) => env.resolve(l, current.path));
				const leaf = !inCurrent && this.leafFor(home.path);
				if (leaf) void this.plugin.app.workspace.revealLeaf(leaf);
			}
		}
		this.views.forEach((v) => v.activeChanged());
	}

	/**
	 * Brings back panels that Obsidian left as "plugin no longer active" placeholders, which can
	 * happen when the plugin is reloaded (update, switched off and on) while the panel is open.
	 */
	private async revive(): Promise<void> {
		if (this.unloading) return;
		for (const leaf of this.leaves()) {
			if (!(leaf.view instanceof DocNavView) && !(leaf as { isDeferred?: boolean }).isDeferred) await this.rebuild(leaf);
		}
	}

	/** Replaces a placeholder with a real panel; Obsidian keeps the view if the type stays the same. */
	private async rebuild(leaf: WorkspaceLeaf): Promise<void> {
		const { state } = leaf.getViewState();
		await leaf.setViewState({ type: "empty" });
		await leaf.setViewState({ type: this.cfg.viewType, state });
	}

	/** On the first start with the navigation, put the panel into the left sidebar once. */
	private async placeOnce(): Promise<void> {
		if (this.cfg.placed() || !this.active() || !this.sets.size) return;
		if (!this.leaves().length) await this.open();
		await this.cfg.markPlaced();
	}

	/** Hands the panel over to the plugin that shows the navigation now. */
	async handOver(leaf: WorkspaceLeaf, to: { id: string }): Promise<void> {
		const commands = (this.plugin.app as unknown as { commands?: CommandsApi }).commands;
		leaf.detach();
		commands?.executeCommandById?.(`${to.id}:open-doc-nav`);
	}

	env(view: DocNavView): NavEnv {
		const { app } = this.plugin;
		const { workspace, metadataCache, vault } = app;
		const linktext = (l: NoteLink) => l.target + l.subpath;
		return {
			prefix: this.cfg.prefix,
			icon: (parent, name) => {
				setIcon(parent, name);
				if (!parent.querySelector("svg") && name === "locate-fixed") setIcon(parent, "crosshair");
				if (!parent.querySelector("svg") && name === "alert-triangle") setIcon(parent, "triangle-alert");
			},
			resolve: (l, navPath) => {
				const f = metadataCache.getFirstLinkpathDest(l.target, navPath);
				return f && !this.cfg.isPrivate(f.path) ? f.path : undefined;
			},
			open: (l, navPath, e) => {
				if (l.kind === "url") window.open(l.url, "_blank");
				else void workspace.openLinkText(linktext(l), navPath, Keymap.isModEvent(e));
			},
			hover: (l, navPath, targetEl, event) =>
				workspace.trigger("hover-link", { event, source: this.cfg.hoverSource, hoverParent: view, targetEl, linktext: linktext(l), sourcePath: navPath }),
			menu: (notePath, e) => {
				const file = vault.getAbstractFileByPath(notePath);
				if (!file) return;
				const menu = new Menu();
				workspace.trigger("file-menu", menu, file, "doc-nav", view.leaf);
				menu.showAtMouseEvent(e);
			},
			edit: (navPath, line, e) => {
				const file = vault.getAbstractFileByPath(navPath);
				if (!(file instanceof TFile)) return;
				const leaf = workspace.getLeaf(Keymap.isModEvent(e));
				void leaf.openFile(file, line ? { eState: { line: line - 1 } } : undefined).then(() => {
					const v = leaf.view;
					if (line && v instanceof MarkdownView && v.getMode() === "source") v.editor.setCursor({ line: line - 1, ch: 0 });
				});
			},
		};
	}
}

/** The side panel. */
export class DocNavView extends ItemView {
	private state: NavState = {};

	constructor(
		leaf: WorkspaceLeaf,
		private nav: DocNav,
	) {
		super(leaf);
		this.navigation = false;
		// Obsidian's View constructor calls getViewType() before `nav` is assigned; set it again now.
		this.containerEl.setAttribute("data-type", nav.cfg.viewType);
	}

	getViewType(): string {
		// `nav` is still undefined while the base constructor runs (see above).
		return this.nav?.cfg.viewType ?? "";
	}

	/** The set this panel shows. */
	set(): NavSet | undefined {
		return this.state.set ? this.nav?.sets.get(this.state.set) : undefined;
	}

	getDisplayText(): string {
		return this.set()?.title ?? "Doku-Navigation";
	}

	getIcon(): string {
		return this.set()?.icon || "list-tree";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass(`${this.nav.cfg.prefix}-nav-view`);
		this.nav.views.add(this);
		this.revealActive(true);
	}

	async onClose(): Promise<void> {
		this.nav.views.delete(this);
	}

	getState(): Record<string, unknown> {
		return { ...super.getState(), nav: this.state };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const nav = (state as { nav?: NavState } | null)?.nav;
		if (nav && typeof nav === "object") this.state = { set: nav.set, open: nav.open, filter: "" };
		await super.setState(state, result);
		this.render(true);
	}

	private save = debounce(() => this.app.workspace.requestSaveLayout(), 500, true);

	/** The open note changed: follow it with the set (setting) and open its branch. */
	activeChanged(): void {
		this.revealActive(true);
	}

	revealActive(scroll: boolean): void {
		const file = this.app.workspace.getActiveFile();
		const set = this.set();
		if (file && set && this.nav.active()) {
			const env = this.nav.env(this);
			expandTo(set, file.path, this.state, (l: NoteLink) => env.resolve(l, set.path));
		}
		this.render(scroll);
	}

	render(reveal = false): void {
		const nav = this.nav;
		const env = nav.env(this);
		const by = nav.shownBy();
		let notice;
		if (!nav.cfg.enabled())
			notice = {
				text: "Die Doku-Navigation ist in den Einstellungen dieses Plugins ausgeschaltet.",
				action: { label: "Einstellungen öffnen", run: () => nav.cfg.openSettings() },
			};
		else if (by)
			notice = {
				text: `Die Doku-Navigation zeigt gerade ${by.name}, weil beide Plugins sie mitbringen. Wer sie zeigen soll, stellst du in den Einstellungen von ${by.name} um.`,
				action: { label: `${by.name} öffnen`, run: () => void nav.handOver(this.leaf, by) },
			};
		const file = this.app.workspace.getActiveFile();
		const set = this.set();
		renderNavPanel(this.contentEl, { sets: set ? [set] : [], activePath: file?.path ?? null, notice, reveal }, this.state, env, () => this.save());
		// Title and icon of the tab follow the set's frontmatter.
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
	}
}

/** The set path a panel shows, from its saved state (also for panels Obsidian has not loaded yet). */
function leafSet(leaf: WorkspaceLeaf): string | undefined {
	const state = leaf.getViewState().state as { nav?: { set?: unknown } } | undefined;
	return typeof state?.nav?.set === "string" ? state.nav.set : undefined;
}
