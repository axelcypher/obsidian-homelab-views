import { Keymap, MarkdownRenderChild, Notice, Platform, Plugin, TFile, debounce, parseYaml, setIcon } from "obsidian";
import { HomelabStore } from "./store";
import { CardInjector, remeasureSection } from "./inject";
import { DEFAULT_SETTINGS, HomelabViewsSettingTab, HomelabViewsSettings, cardPosition } from "./settings";
import { NoteRef, inFolder, isPrivatePath, noteRef } from "./model/index";
import { clear, el } from "./render/dom";
import type { RenderEnv, ViewState } from "./render/env";
import { optionNotice } from "./render/common";
import { appsOptions, backupsOptions, cardOptions, energyOptions, haOptions, monitoringOptions, networkOptions, scheduleOptions, tasksOptions } from "./render/options";
import { renderMonitoring } from "./render/monitoring";
import { renderBackups } from "./render/backups";
import { renderSchedule } from "./render/schedule";
import { renderNetwork } from "./render/network";
import { renderApps } from "./render/app";
import { renderEnergy } from "./render/energy";
import { renderHa } from "./render/ha";
import { renderNoteCard } from "./render/card";
import { renderTasks } from "./render/tasks";
import { renderTree } from "./render/tree";
import { parseTree, splitTreeSource, treeOptions } from "./model/tree";
import { renderFlow } from "./render/flow";
import { flowOptions, parseFlow } from "./model/flow";
import { FirewallStore } from "./firewall-store";
import { firewallOptions, hasFirewallRules, parseFirewall, splitFirewallSource } from "./model/firewall";
import { renderFirewallBlock, renderFirewallView } from "./render/firewall";
import { DocNav } from "./nav/view";
import { TableKind, parseTable, tableKind, tableOptions } from "./model/tables";
import { decorateLearningTable } from "./render/learning";
import { isLearningNote } from "./model/learning";
import { renderTable } from "./render/tables";
import { ALBUM_KEY, PERSONA_KEY, SONG_BLOCKS, discography, findCodeBlocks, findLyrics, parseAlbum, parseDiscography, parseImagePrompt, parsePersona, parseSuno, parseTracklist, sameBlock, toggleRc } from "./model/song";
import { LYRICS_VIEW_OFF, LyricsView, renderAnnotationsBlock, renderDiscography, renderImagePrompt, renderLyrics, renderTracklist } from "./render/song";
import { lyricsActions, lyricsEditor, readLyricsNotes, readTarget } from "./lyrics-edit";
import { SongTexts, collectReleases, personaRef, renderSunoSource, songTexts, sunoLyricsPath } from "./song-card";
import { splitLyricsBlock } from "./model/lyricsblock";

const HOVER_SOURCE = "axlc-homelab-views";

const ICON_FALLBACK: Record<string, string> = {
	"alert-triangle": "triangle-alert",
	check: "check-check",
	"app-window": "app-window-mac",
	home: "house",
	// Newer names first, older Lucide versions know the old ones.
	"circle-help": "help-circle",
	"circle-check": "check-circle",
	"columns-3": "columns",
	"disc-3": "disc",
};

export const BLOCKS = [
	"homelab-backups",
	"homelab-schedule",
	"homelab-tasks",
	"homelab-network",
	"homelab-card",
	"homelab-apps",
	"homelab-energy",
	"homelab-ha",
	"homelab-monitoring",
	"homelab-tree",
	"homelab-flow",
	"homelab-firewall",
	// Table cards (model/tables.ts)
	"homelab-toc",
	"homelab-facts",
	"homelab-fields",
	"homelab-tools",
	"homelab-parts",
	"homelab-versions",
	"homelab-steps",
	"homelab-compare",
	"homelab-decisions",
	"homelab-problems",
	"homelab-commands",
] as const;
type BlockKind = (typeof BLOCKS)[number];

export default class HomelabViewsPlugin extends Plugin {
	settings!: HomelabViewsSettings;
	store!: HomelabStore;
	firewall!: FirewallStore;
	private injector!: CardInjector;
	private scheduleCards = debounce(() => this.injector.refreshAll(), 80, true);
	private resolvedOnce = false;
	docNav!: DocNav;

	async onload() {
		await this.loadSettings();
		this.docNav = new DocNav(this, {
			viewType: "axlc-homelab-views-doc-nav",
			prefix: "hv",
			hoverSource: HOVER_SOURCE,
			enabled: () => this.settings.docNav,
			follow: () => this.settings.docNavFollow,
			isPrivate: isPrivatePath,
			placed: () => this.settings.docNavPlaced,
			markPlaced: async () => {
				this.settings.docNavPlaced = true;
				await this.saveData(this.settings);
			},
			openSettings: () => {
				const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
				setting?.open();
				setting?.openTabById(this.manifest.id);
			},
		});
		this.docNav.load();
		this.store = new HomelabStore(this.app, () => this.settings.rootFolder);
		this.firewall = new FirewallStore(this.app, () => this.settings.rootFolder);
		this.injector = new CardInjector(this);
		this.addSettingTab(new HomelabViewsSettingTab(this.app, this));
		this.registerHoverLinkSource(HOVER_SOURCE, { display: "Homelab Views", defaultMod: true });

		for (const kind of BLOCKS) {
			this.registerMarkdownCodeBlockProcessor(kind, (source, el, ctx) => {
				ctx.addChild(new HomelabBlock(this, el, kind, source, ctx.sourcePath));
			});
		}
		for (const kind of SONG_BLOCKS) {
			this.registerMarkdownCodeBlockProcessor(kind, (source, el, ctx) => {
				ctx.addChild(new SongBlock(this, el, kind, source, ctx.sourcePath));
			});
		}

		// Reading view re-renders can drop the card from the header; put it back.
		this.registerMarkdownPostProcessor((_el, ctx) => {
			if (ctx.frontmatter) this.scheduleCards();
		});

		// Notes with `cssclasses: [learning]`: ordinary Markdown tables as readable word lists.
		this.registerMarkdownPostProcessor((root, ctx) => {
			if (!isLearningNote(ctx.frontmatter)) return;
			root.querySelectorAll<HTMLElement>("table").forEach((t) => {
				// Tables of blocks (our own and other plugins') keep their look.
				if (!t.closest('.hv-root, [class*="block-language-"]')) decorateLearningTable(t);
			});
		});

		const { metadataCache, vault, workspace } = this.app;
		this.registerEvent(
			metadataCache.on("changed", (file, data) => {
				this.injector.noteContent(file.path, data);
				this.store.fileChanged(file);
				this.firewall.fileChanged(file, data);
				this.scheduleCards();
			}),
		);
		this.registerEvent(
			metadataCache.on("resolved", () => {
				// The first full resolution after start: views rendered before the cache was ready refresh once.
				if (!this.resolvedOnce) {
					this.resolvedOnce = true;
					this.store.invalidate();
				}
				this.scheduleCards();
			}),
		);
		this.registerEvent(
			vault.on("delete", (file) => {
				this.store.fileRemoved(file.path);
				this.firewall.fileRemoved(file.path);
			}),
		);
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				this.store.fileRemoved(oldPath);
				if (file instanceof TFile) this.store.fileChanged(file);
				if (file instanceof TFile) this.firewall.fileRenamed(file, oldPath);
				else this.firewall.fileRemoved(oldPath);
			}),
		);
		this.registerEvent(this.store.on("changed", () => this.scheduleCards()));
		this.registerEvent(workspace.on("layout-change", () => this.scheduleCards()));
		this.registerEvent(workspace.on("active-leaf-change", () => this.scheduleCards()));
		this.registerEvent(workspace.on("file-open", () => this.scheduleCards()));
		// Pane width decides whether the side column fits.
		this.registerEvent(workspace.on("resize", () => this.scheduleCards()));
		// "Next run" moves on: refresh the cards once a minute (code blocks refresh themselves).
		this.registerInterval(window.setInterval(() => this.injector.refreshAll(), 60_000));
		workspace.onLayoutReady(() => this.injector.refreshAll());

		this.addCommand({
			id: "toggle-note-card",
			name: "Kartenansicht in Notizen ein- oder ausschalten",
			callback: async () => {
				this.settings.autoCard = !this.settings.autoCard;
				await this.saveSettings();
			},
		});
	}

	onunload() {
		this.injector.removeAll();
		this.docNav.unload();
	}

	/** Doku-Navigation: true when this plugin shows it (read by other plugins with the module, see src/nav/view.ts). */
	docNavActive(): boolean {
		return this.docNav?.active() ?? false;
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		this.settings.cardPosition = cardPosition(this.settings.cardPosition);
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.store.invalidate();
		this.firewall.reset();
		this.injector.refreshAll();
		this.docNav.settingsChanged();
	}

	renderTreeBlock(source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
		treeBlock(this, source, container, sourcePath, state);
	}

	/** Render environment for views shown in note `sourcePath`. */
	env(sourcePath: string): RenderEnv {
		const { workspace, metadataCache } = this.app;
		const hoverParent = { hoverPopover: null };
		const open = (target: NoteRef, e: MouseEvent) => {
			e.preventDefault();
			void workspace.openLinkText(target.path, sourcePath, Keymap.isModEvent(e));
		};
		const hover = (target: NoteRef, targetEl: HTMLElement, event: MouseEvent) =>
			workspace.trigger("hover-link", { event, source: HOVER_SOURCE, hoverParent, targetEl, linktext: target.path, sourcePath });
		return {
			now: Date.now(),
			displayTz: this.settings.displayTz,
			link: (parent, target, text, cls) => {
				const a = el(parent, "a", {
					cls: `hv-link ${cls ?? ""}`.trim(),
					text: text ?? target.name,
					attr: { href: target.path, "data-href": target.path },
				});
				a.addEventListener("click", (e) => open(target, e));
				a.addEventListener("mouseover", (e) => hover(target, a, e));
				return a;
			},
			bindOpen: (elm, target) => {
				elm.classList.add("is-clickable");
				elm.addEventListener("click", (e) => open(target, e));
				elm.addEventListener("mouseover", (e) => hover(target, elm, e));
			},
			icon: (parent, name) => {
				setIcon(parent, name);
				// Lucide renamed some icons; fall back to the new name if the old one is unknown.
				if (!parent.querySelector("svg") && ICON_FALLBACK[name]) setIcon(parent, ICON_FALLBACK[name]);
			},
			copy: (text) => navigator.clipboard.writeText(text),
			resolveName: (name) => {
				const file = metadataCache.getFirstLinkpathDest(name, sourcePath);
				return file && !isPrivatePath(file.path) ? noteRef(file.path) : undefined;
			},
			image: (link) => {
				const file = metadataCache.getFirstLinkpathDest(link, sourcePath);
				if (!file || isPrivatePath(file.path)) return undefined;
				return { src: this.app.vault.getResourcePath(file), target: { path: file.path, name: file.name } };
			},
		};
	}

	renderBlock(kind: BlockKind, source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
		if (kind === "homelab-tree") return this.renderTreeBlock(source, container, sourcePath, state);
		if (kind === "homelab-flow") return flowBlock(this, source, container, sourcePath, state);
		if (kind === "homelab-firewall") return firewallBlock(this, source, container, sourcePath, state);
		const table = tableKind(kind);
		if (table) return tableBlock(this, table, source, container, sourcePath, state);
		let raw: unknown = null;
		try {
			raw = source.trim() ? parseYaml(source) : null;
		} catch (e) {
			const box = el(container, "div", "hv-root hv-notice is-error");
			box.textContent = `Die Optionen im Block sind kein gültiges YAML: ${(e as Error).message}`;
			return;
		}
		const env = this.env(sourcePath);
		const store = this.store;

		if (kind === "homelab-card") {
			const { opts, problems } = cardOptions(raw);
			optionNotice(container, problems, env);
			let path = sourcePath;
			if (opts.note) {
				const file = this.app.metadataCache.getFirstLinkpathDest(opts.note, sourcePath);
				if (!file) return void el(container, "div", { cls: "hv-root hv-empty", text: `Notiz „${opts.note}“ nicht gefunden.` });
				path = file.path;
			}
			if (isPrivatePath(path)) return void el(container, "div", { cls: "hv-root hv-empty", text: "Private Notizen werden nicht gelesen." });
			const index = store.indexForNote(path);
			const data = index.byNote.get(path);
			if (!data) {
				el(container, "div", { cls: "hv-root hv-empty", text: `Keine app-, energy-, ha-, backup-, tasks-, monitoring-, stoerung- oder network-flow-Daten in „${noteRef(path).name}“.` });
				return;
			}
			renderNoteCard(container, { note: noteRef(path), ...data }, index, env, { ...opts, compact: opts.compact ?? Platform.isPhone });
			return;
		}

		if (kind === "homelab-apps") {
			const { opts, problems } = appsOptions(raw);
			optionNotice(container, problems, env);
			const index = store.index(store.baseFolder(opts.path));
			const entries = index.apps.filter((e) => !opts.path || inFolder(e.note.path, opts.path));
			renderApps(container, entries, index, env, opts, state);
			return;
		}

		if (kind === "homelab-energy") {
			const { opts, problems } = energyOptions(raw);
			optionNotice(container, problems, env);
			const index = store.index(store.baseFolder(opts.path));
			const entries = index.energy.filter((e) => !opts.path || inFolder(e.note.path, opts.path));
			renderEnergy(container, entries, index, env, opts, state);
			return;
		}

		if (kind === "homelab-ha") {
			const { opts, problems } = haOptions(raw);
			optionNotice(container, problems, env);
			const index = store.index(store.baseFolder(opts.path));
			const entries = index.ha.filter((e) => !opts.path || inFolder(e.note.path, opts.path));
			renderHa(container, entries, index, env, opts, state);
			return;
		}

		if (kind === "homelab-monitoring") {
			const { opts, problems } = monitoringOptions(raw);
			optionNotice(container, problems, env);
			renderMonitoring(container, store.index(store.baseFolder(opts.path)), env, opts, state);
			return;
		}

		if (kind === "homelab-network") {
			const { opts, problems } = networkOptions(raw);
			optionNotice(container, problems, env);
			const index = store.index(store.baseFolder(opts.path));
			const entries = index.network.filter((e) => !opts.path || inFolder(e.note.path, opts.path));
			renderNetwork(container, entries, index, env, opts, state);
			return;
		}

		const backupsIn = (path: string | undefined) =>
			store.index(store.baseFolder(path)).backups.filter((e) => !path || inFolder(e.note.path, path));
		const tasksIn = (path: string | undefined) =>
			store.index(store.baseFolder(path)).tasks.filter((e) => !path || inFolder(e.note.path, path));
		if (kind === "homelab-tasks") {
			const { opts, problems } = tasksOptions(raw);
			optionNotice(container, problems, env);
			renderTasks(container, tasksIn(opts.path), env, opts, state);
			return;
		}
		if (kind === "homelab-backups") {
			const { opts, problems } = backupsOptions(raw);
			optionNotice(container, problems, env);
			renderBackups(container, backupsIn(opts.path), env, opts, state);
		} else {
			const { opts, problems } = scheduleOptions(raw);
			optionNotice(container, problems, env);
			renderSchedule(container, backupsIn(opts.path), env, opts, state, tasksIn(opts.path));
		}
	}
}

/** `homelab-tree`: YAML options above `---`, the tree below; reads no frontmatter. */
function treeBlock(plugin: HomelabViewsPlugin, source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
	const { header, body, bodyLine } = splitTreeSource(source);
	let raw: unknown = null;
	try {
		raw = header && header.trim() ? parseYaml(header) : null;
	} catch (e) {
		el(container, "div", { cls: "hv-root hv-notice is-error", text: `Die Optionen über --- sind kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const env = plugin.env(sourcePath);
	const { opts, problems } = treeOptions(raw);
	optionNotice(container, problems, env);
	renderTree(container, parseTree(body, opts, bodyLine), opts, env, state);
}

/** `homelab-flow`: YAML options above `---`, nodes and connections below; reads no frontmatter. */
function flowBlock(plugin: HomelabViewsPlugin, source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
	const { header, body, bodyLine } = splitTreeSource(source);
	let raw: unknown = null;
	try {
		raw = header && header.trim() ? parseYaml(header) : null;
	} catch (e) {
		el(container, "div", { cls: "hv-root hv-notice is-error", text: `Die Optionen über --- sind kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const env = plugin.env(sourcePath);
	const { opts, problems } = flowOptions(raw);
	optionNotice(container, problems, env);
	void renderFlow(container, parseFlow(body, opts, bodyLine), opts, env, state);
}

/** Table cards (`homelab-toc`, `homelab-facts` …): YAML options above `---`, one entry per line below. */
function tableBlock(plugin: HomelabViewsPlugin, kind: TableKind, source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
	const { header, body, bodyLine } = splitTreeSource(source);
	let raw: unknown = null;
	try {
		raw = header && header.trim() ? parseYaml(header) : null;
	} catch (e) {
		el(container, "div", { cls: "hv-root hv-notice is-error", text: `Die Optionen über --- sind kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const env = plugin.env(sourcePath);
	const { opts, problems } = tableOptions(kind, raw);
	optionNotice(container, problems, env);
	const store = plugin.store;
	renderTable(container, parseTable(kind, body, opts, bodyLine), opts, env, state, {
		self: noteRef(sourcePath),
		data: kind === "toc" ? (path) => (isPrivatePath(path) ? undefined : store.index(store.baseFolder(undefined)).byNote.get(path)) : undefined,
	});
}

/**
 * `homelab-firewall`: with rule lines the rules of this place, without them all rules of the
 * folder (`path`) or those naming an alias (`touches`).
 */
function firewallBlock(plugin: HomelabViewsPlugin, source: string, container: HTMLElement, sourcePath: string, state: ViewState): void {
	const { header, body, bodyLine } = splitFirewallSource(source);
	let raw: unknown = null;
	try {
		raw = header && header.trim() ? parseYaml(header) : null;
	} catch (e) {
		el(container, "div", { cls: "hv-root hv-notice is-error", text: `Die Optionen über --- sind kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const env = plugin.env(sourcePath);
	const isView = !hasFirewallRules(body);
	const { opts, problems } = firewallOptions(raw, isView);
	optionNotice(container, problems, env);
	if (!isView) {
		const parsed = parseFirewall(body, opts, bodyLine);
		renderFirewallBlock(container, parsed.rules, parsed.issues, plugin.store.indexForNote(sourcePath), env, opts, state);
		return;
	}
	if (opts.path && isPrivatePath(opts.path)) return void el(container, "div", { cls: "hv-root hv-empty", text: "Private Notizen werden nicht gelesen." });
	const folder = plugin.store.baseFolder(opts.path);
	renderFirewallView(container, plugin.firewall.collection(folder), plugin.store.index(folder), env, opts, state);
}

/** One rendered code block; re-renders on frontmatter changes and once a minute. */
class HomelabBlock extends MarkdownRenderChild {
	private state: ViewState = {};

	constructor(
		private plugin: HomelabViewsPlugin,
		containerEl: HTMLElement,
		private kind: BlockKind,
		private source: string,
		private sourcePath: string,
	) {
		super(containerEl);
	}

	onload() {
		this.render();
		this.watchHeight();
		// A tree depends only on its own source; no refresh (keeps focus and scroll while reading).
		if (this.kind === "homelab-tree" || this.kind === "homelab-flow") return;
		// Table cards too; the table of contents shows frontmatter of the linked notes.
		if (tableKind(this.kind)) {
			if (this.kind === "homelab-toc") this.registerEvent(this.plugin.store.on("changed", () => this.render()));
			return;
		}
		this.registerEvent(this.plugin.store.on("changed", () => this.render()));
		// Rules come from other notes; a block with own rule lines needs only the frontmatter (addresses)
		if (this.kind === "homelab-firewall") {
			if (!hasFirewallRules(splitFirewallSource(this.source).body)) this.registerEvent(this.plugin.firewall.on("changed", () => this.render()));
			return;
		}
		this.registerInterval(window.setInterval(() => this.render(), 60_000));
	}

	/** Reports height changes (late rendering, opened folds) to the reading view, see remeasureSection. */
	private watchHeight() {
		if (typeof ResizeObserver === "undefined") return;
		let last = 0;
		const ro = new ResizeObserver(() => {
			const h = this.containerEl.offsetHeight;
			// Detached (scrolled far away) or hidden: the renderer measures on attach.
			if (!h || h === last) return;
			last = h;
			remeasureSection(this.plugin.app, this.containerEl);
		});
		ro.observe(this.containerEl);
		this.register(() => ro.disconnect());
	}

	private render() {
		const c = this.containerEl;
		// Keep open problem lists and horizontal scroll positions across re-renders.
		const open = Array.from(c.querySelectorAll("details")).map((d) => d.open);
		const scroll = Array.from(c.querySelectorAll<HTMLElement>(".hv-table-wrap, .hv-tl-scroll")).map((s) => s.scrollLeft);
		clear(c);
		try {
			this.plugin.renderBlock(this.kind, this.source, c, this.sourcePath, this.state);
		} catch (e) {
			console.error("[Homelab Views] rendering failed", e);
			el(c, "div", { cls: "hv-root hv-notice is-error", text: `Darstellung fehlgeschlagen: ${(e as Error).message}` });
		}
		c.querySelectorAll("details").forEach((d, i) => {
			if (open[i]) d.open = true;
		});
		c.querySelectorAll<HTMLElement>(".hv-table-wrap, .hv-tl-scroll").forEach((s, i) => {
			if (scroll[i]) s.scrollLeft = scroll[i];
		});
	}
}

/**
 * `suno` and `lyrics`: the Suno card reads the lyrics block of its note (or of the note in
 * `lyrics:`), the lyrics card reads the persona from the suno block of its note. Both
 * re-render when one of the notes they read changes, since Obsidian re-renders only the
 * block whose own text changed.
 */
/** Class on the first suno block of a note: only that one is replaced by the side column. */
const SUNO_FIRST = "hv-sg-first";

/** Last choice of the lyrics card toggles (rhyme scheme, syllables), the same for every note. */
const LYRICS_VIEW_KEY = "homelab-views:lyrics-view";
function lyricsView(): LyricsView {
	try {
		const v = JSON.parse(window.localStorage.getItem(LYRICS_VIEW_KEY) ?? "{}") as Partial<LyricsView>;
		return { gliederung: v.gliederung === true, metatags: v.metatags === true, reim: v.reim === true, silben: v.silben === true, anmerkungen: v.anmerkungen === true, klang: v.klang === true, betonung: v.betonung === true, zeiten: v.zeiten === true, abweichungen: v.abweichungen === true };
	} catch {
		return { ...LYRICS_VIEW_OFF };
	}
}

class SongBlock extends MarkdownRenderChild {
	/** Folds the reader opened or closed, by data-hv-key (kept across re-renders). */
	private folds = new Map<string, boolean>();
	private watched = new Set<string>();
	/** Folders whose song notes feed the song counts of the discography. */
	private folders = new Set<string>();
	private run = 0;

	constructor(
		private plugin: HomelabViewsPlugin,
		containerEl: HTMLElement,
		private kind: (typeof SONG_BLOCKS)[number],
		private source: string,
		private sourcePath: string,
	) {
		super(containerEl);
	}

	onload() {
		this.containerEl.addEventListener(
			"toggle",
			(e) => {
				const d = e.target as HTMLDetailsElement;
				if (d.dataset?.hvKey) this.folds.set(d.dataset.hvKey, d.open);
			},
			true,
		);
		this.registerEvent(
			this.plugin.app.metadataCache.on("changed", (file, _data, cache) => {
				const disco =
					this.kind === "diskografie" &&
					(cache?.frontmatter?.[ALBUM_KEY] !== undefined || this.folders.has(file.parent?.path ?? ""));
				if (disco || this.watched.has(file.path)) void this.render();
			}),
		);
		if (this.kind === "diskografie" || this.kind === "trackliste") {
			const again = () => void this.render();
			this.registerEvent(this.plugin.app.vault.on("rename", again));
			this.registerEvent(this.plugin.app.vault.on("delete", again));
		}
		void this.render();
		if (typeof ResizeObserver !== "undefined") {
			let last = 0;
			const ro = new ResizeObserver(() => {
				const h = this.containerEl.offsetHeight;
				if (!h || h === last) return;
				last = h;
				remeasureSection(this.plugin.app, this.containerEl);
			});
			ro.observe(this.containerEl);
			this.register(() => ro.disconnect());
		}
	}

	private async noteText(path: string): Promise<string | undefined> {
		const file = this.plugin.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile) || isPrivatePath(path)) return undefined;
		this.watched.add(path);
		return this.plugin.app.vault.cachedRead(file);
	}

	private async render() {
		const run = ++this.run;
		this.watched = new Set([this.sourcePath]);
		const c = this.containerEl;
		const env = this.plugin.env(this.sourcePath);
		const title = noteRef(this.sourcePath).name;
		const fresh = document.createElement("div");
		try {
			if (this.kind === "lyrics") {
				// The persona, the prompt and the chosen take come from the suno block of the same note.
				const text = await this.noteText(this.sourcePath);
				let persona: string | undefined;
				let songTitle = title;
				let prompt: string | undefined;
				let chosenTake: string | undefined;
				const suno = text ? findCodeBlocks(text, "suno")[0] : undefined;
				if (suno !== undefined) {
					try {
						const { block } = parseSuno(suno.trim() ? parseYaml(suno) : null);
						persona = personaRef(this.plugin, block.persona, this.sourcePath, (p) => this.watched.add(p))?.name;
						if (block.title) songTitle = block.title;
						prompt = block.text;
						chosenTake = block.takeId;
					} catch {
						// An invalid suno block shows its own error; the lyrics card goes on without it.
					}
				}
				// Sung version on top, its data (take, audio, annotations, analysis) after ---.
				const parts = splitLyricsBlock(this.source);
				const index = text !== undefined ? findCodeBlocks(text, "lyrics").findIndex((b) => sameBlock(b, this.source)) : -1;
				const target = index >= 0 ? ({ kind: "lyrics", block: index } as const) : undefined;
				const doc = text !== undefined && target ? readTarget(text, target) : undefined;
				const ok = doc !== undefined && typeof doc !== "string" ? doc : undefined;
				const issues = typeof doc === "string" ? [{ field: "lyrics", message: doc, severity: "error" as const }] : (ok?.issues ?? []);
				const saveView = (v: LyricsView) => {
					try {
						window.localStorage.setItem(LYRICS_VIEW_KEY, JSON.stringify(v));
					} catch {
						// Storage unavailable: the choice only holds until the next redraw.
					}
				};
				const { app } = this.plugin;
				const audioFile = ok?.data.audio ? app.metadataCache.getFirstLinkpathDest(ok.data.audio, this.sourcePath) : null;
				const actions =
					target && ok
						? lyricsActions(app, this.sourcePath, { block: target.block, chosenTake, title: songTitle, artist: persona, copy: (t) => env.copy(t) })
						: undefined;
				if (actions && prompt === undefined) delete actions.fromPrompt;
				if (actions && !chosenTake) {
					delete actions.assignTake;
					delete actions.newTake;
				}
				renderLyrics(
					fresh,
					parts.text,
					songTitle,
					env,
					persona,
					lyricsView(),
					saveView,
					ok?.notes,
					target && ok ? lyricsEditor(app, this.sourcePath, parts.text, target) : undefined,
					issues,
					{
						prompt,
						take: ok?.data.take,
						chosenTake,
						actions,
						audioUrl: audioFile && !isPrivatePath(audioFile.path) ? app.vault.getResourcePath(audioFile) : undefined,
						audioName: audioFile?.name,
					},
				);
			} else if (this.kind === "annotationen") {
				const text = await this.noteText(this.sourcePath);
				const { notes, issues } = readLyricsNotes(text ?? "");
				renderAnnotationsBlock(fresh, notes, issues, text !== undefined && findLyrics(text) !== undefined, env);
			} else if (this.kind === "diskografie") {
				this.renderDiscography(fresh);
			} else if (this.kind === "trackliste") {
				this.renderTracklist(fresh, title);
			} else if (this.kind === "bildprompt") {
				let parsed: unknown;
				try {
					parsed = this.source.trim() ? parseYaml(this.source) : null;
				} catch {
					// Not YAML: the whole block is the prompt.
				}
				const { block, issues } = parseImagePrompt(parsed, this.source);
				const persona = personaRef(this.plugin, block.persona, this.sourcePath, (p) => this.watched.add(p));
				const images = block.bilder.map((link) => ({ link, img: env.image?.(link) }));
				renderImagePrompt(fresh, block, issues, title, env, persona, images);
			} else {
				// Read the note with the lyrics first, then draw synchronously like the side column.
				const texts = new Map<string, SongTexts>();
				const lyricsPath = sunoLyricsPath(this.plugin, this.source, this.sourcePath);
				for (const path of new Set([this.sourcePath, lyricsPath])) {
					if (!path) continue;
					const text = await this.noteText(path);
					if (text !== undefined) texts.set(path, songTexts(text));
				}
				// Only the note's first suno block moves to the side column; later ones stay in the text.
				const first = texts.get(this.sourcePath)?.suno;
				const isFirst = first !== undefined && sameBlock(first, this.source);
				this.containerEl.classList.toggle(SUNO_FIRST, isFirst);
				// Shown instead of the card while the card stands in the side column.
				if (isFirst) el(fresh, "div", { cls: "hv-root hv-sg-aside", text: "Suno-Prompt: rechts neben dem Text." });
				renderSunoSource(this.plugin, fresh, this.source, this.sourcePath, (p) => texts.get(p), (p) => this.watched.add(p));
			}
		} catch (e) {
			console.error("[Homelab Views] rendering failed", e);
			el(fresh, "div", { cls: "hv-root hv-notice is-error", text: `Darstellung fehlgeschlagen: ${(e as Error).message}` });
		}
		this.swap(run, fresh);
	}

	private yaml(): unknown {
		return this.source.trim() ? parseYaml(this.source) : null;
	}

	/** All releases whose `interpret` is the persona of this note (or the one named in the block). */
	private renderDiscography(fresh: HTMLElement) {
		const { metadataCache } = this.plugin.app;
		let raw: unknown;
		try {
			raw = this.yaml();
		} catch (e) {
			el(fresh, "div", { cls: "hv-root hv-notice is-error", text: `Der diskografie-Block ist kein gültiges YAML: ${(e as Error).message}` });
			return;
		}
		const { block, issues } = parseDiscography(raw);
		let personaPath = this.sourcePath;
		if (block.interpret) {
			const f = metadataCache.getFirstLinkpathDest(block.interpret, this.sourcePath);
			if (f && !isPrivatePath(f.path)) personaPath = f.path;
			else issues.push({ field: "diskografie.interpret", message: `Notiz nicht gefunden: ${block.interpret}`, severity: "warning" });
		}
		this.watched.add(personaPath);
		const pFile = this.plugin.app.vault.getAbstractFileByPath(personaPath);
		const fm = pFile instanceof TFile ? metadataCache.getFileCache(pFile)?.frontmatter : undefined;
		const persona = parsePersona(fm?.[PERSONA_KEY]).persona;
		const name = persona && persona.name !== "Persona" ? persona.name : noteRef(personaPath).name;
		const releases = collectReleases(this.plugin);
		this.folders = new Set();
		for (const r of releases) {
			this.watched.add(r.path);
			this.folders.add(r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/")) : "/");
		}
		let groups = discography(personaPath, name, releases);
		if (block.typen.length) groups = groups.filter((g) => block.typen.includes(g.typ));
		renderDiscography(
			fresh,
			name,
			groups,
			(path) => {
				const r = releases.find((x) => x.path === path);
				const cover = r?.album.cover ? this.plugin.env(path).image?.(r.album.cover) : undefined;
				return { target: noteRef(path), cover };
			},
			issues,
			this.plugin.env(this.sourcePath),
		);
	}

	/** The track list of the release note with its own columns. */
	private renderTracklist(fresh: HTMLElement, title: string) {
		const { metadataCache } = this.plugin.app;
		let raw: unknown;
		try {
			raw = this.yaml();
		} catch (e) {
			el(fresh, "div", { cls: "hv-root hv-notice is-error", text: `Der trackliste-Block ist kein gültiges YAML: ${(e as Error).message}` });
			return;
		}
		const { list, issues } = parseTracklist(raw);
		const file = this.plugin.app.vault.getAbstractFileByPath(this.sourcePath);
		const albumRaw = file instanceof TFile ? metadataCache.getFileCache(file)?.frontmatter?.[ALBUM_KEY] : undefined;
		const albumTitle = albumRaw !== undefined ? parseAlbum(albumRaw).album?.titel : undefined;
		renderTracklist(
			fresh,
			list,
			albumTitle ?? title,
			(link) => {
				const f = metadataCache.getFirstLinkpathDest(link, this.sourcePath);
				return f && !isPrivatePath(f.path) ? noteRef(f.path) : undefined;
			},
			issues,
			this.plugin.env(this.sourcePath),
			{
				status: (target) => {
					const f = this.plugin.app.vault.getAbstractFileByPath(target.path);
					if (!(f instanceof TFile)) return undefined;
					// The card redraws when the song note's frontmatter changes.
					this.watched.add(f.path);
					const st = metadataCache.getFileCache(f)?.frontmatter?.status;
					return typeof st === "string" ? st : st !== undefined && st !== null ? String(st) : undefined;
				},
				toggle: (target) => {
					const f = this.plugin.app.vault.getAbstractFileByPath(target.path);
					if (!(f instanceof TFile) || isPrivatePath(f.path)) return;
					void this.plugin.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => {
						toggleRc(fm);
					}).catch((e: unknown) => void new Notice(`Trackliste: ${e instanceof Error ? e.message : String(e)}`));
				},
			},
		);
	}

	/** Puts the new content in place (only the latest run), with the folds as the reader left them. */
	private swap(run: number, fresh: HTMLElement) {
		if (run !== this.run) return;
		fresh.querySelectorAll<HTMLDetailsElement>("details[data-hv-key]").forEach((d) => {
			const open = this.folds.get(d.dataset.hvKey ?? "");
			if (open !== undefined) d.open = open;
		});
		clear(this.containerEl);
		this.containerEl.append(...Array.from(fresh.childNodes));
	}
}
