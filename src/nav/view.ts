/**
 * Doku-Navigation, shared module (see model.ts): Obsidian glue. Finds every `_nav.md`, keeps the
 * parsed sets current and shows them in a side panel (ItemView).
 *
 * Several plugins carry this module (DOC_NAV_PLUGINS). Each has its own view type, command ids
 * (Obsidian prefixes them with the plugin id), CSS prefix and setting. When more than one of them
 * is active in a vault, only the first in DOC_NAV_PLUGINS shows the navigation; the others show a
 * hint in their panel and hide their ribbon icon and commands. They agree through
 * `plugin.docNavActive()` and the workspace event DOC_NAV_EVENT.
 */
import { ItemView, Keymap, MarkdownView, Menu, Plugin, TFile, TFolder, WorkspaceLeaf, debounce, setIcon } from "obsidian";
import type { ViewStateResult } from "obsidian";
import { NAV_FILE, NavSet, isNavPath, parseNav, setForPath, sortSets } from "./model";
import { NavEnv, NavState, NoteLink, currentSet, expandTo, renderNavPanel, setHas } from "./render";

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
interface CommandsApi {
	executeCommandById?(id: string): boolean;
}

export class DocNav {
	readonly sets = new Map<string, NavSet>();
	readonly views = new Set<DocNavView>();
	private ribbon: HTMLElement | null = null;
	private unloading = false;
	private ready = false;
	readonly refresh = debounce(() => this.renderViews(false), 200, true);
	private rescan = debounce(() => void this.scan(), 300, true);

	constructor(
		readonly plugin: Plugin,
		readonly cfg: DocNavConfig,
	) {}

	load(): void {
		const { plugin, cfg } = this;
		const { app } = plugin;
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
		plugin.registerEvent(app.workspace.on("file-open", () => this.views.forEach((v) => v.activeChanged())));
		// Another plugin with this module was loaded, unloaded or switched its navigation.
		plugin.registerEvent(app.workspace.on(DOC_NAV_EVENT as "quit", () => this.update()));

		app.workspace.onLayoutReady(async () => {
			await this.scan();
			this.ready = true;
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
		for (const f of files) next.set(f.path, parseNav(await vault.cachedRead(f), f.path));
		this.sets.clear();
		for (const [k, v] of next) this.sets.set(k, v);
		this.refresh();
	}

	private async read(f: TFile): Promise<void> {
		this.sets.set(f.path, parseNav(await this.plugin.app.vault.cachedRead(f), f.path));
		this.refresh();
	}

	/** Opens (or shows) the panel; a new one goes to the left sidebar. */
	async open(): Promise<void> {
		const { workspace } = this.plugin.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(this.cfg.viewType)[0] ?? null;
		if (leaf && !(leaf.view instanceof DocNavView)) await this.rebuild(leaf);
		if (!leaf) {
			leaf = workspace.getLeftLeaf(false) ?? workspace.getLeaf("tab");
			await leaf.setViewState({ type: this.cfg.viewType, active: true });
		}
		await workspace.revealLeaf(leaf);
	}

	/**
	 * Brings back panels that Obsidian left as "plugin no longer active" placeholders, which can
	 * happen when the plugin is reloaded (update, switched off and on) while the panel is open.
	 */
	private async revive(): Promise<void> {
		if (this.unloading) return;
		for (const leaf of this.plugin.app.workspace.getLeavesOfType(this.cfg.viewType)) {
			if (!(leaf.view instanceof DocNavView)) await this.rebuild(leaf);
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
		if (!this.plugin.app.workspace.getLeavesOfType(this.cfg.viewType).length) await this.open();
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

	getDisplayText(): string {
		return "Doku-Navigation";
	}

	getIcon(): string {
		return "list-tree";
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
		const sets = this.nav.sortedSets();
		if (file && sets.length && this.nav.active()) {
			const env = this.nav.env(this);
			let set = currentSet(sets, this.state);
			const resolveIn = (s: NavSet) => (l: NoteLink) => env.resolve(l, s.path);
			if (this.nav.cfg.follow() && set && !setHas(set, file.path, resolveIn(set))) {
				const home = setForPath(sets, file.path);
				if (home && home !== set) {
					set = home;
					this.state.set = home.path;
				}
			}
			if (set) expandTo(set, file.path, this.state, resolveIn(set));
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
		renderNavPanel(this.contentEl, { sets: nav.sortedSets(), activePath: file?.path ?? null, notice, reveal }, this.state, env, () => this.save());
	}
}
