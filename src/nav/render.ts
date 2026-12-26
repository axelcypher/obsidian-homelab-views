/**
 * Doku-Navigation, shared module (see model.ts): draws the panel with set switcher, filter and
 * tree. Plain DOM without Obsidian imports, so it runs in the test harness too. The tree uses
 * Obsidian's own file-explorer classes (tree-item, nav-folder, nav-file), so it looks like the
 * file explorer in every theme; everything else carries the host plugin's prefix (`hv-nav-…`,
 * `wc-nav-…`), so two plugins with this module never share a CSS class of their own.
 */
import { NavItem, NavLink, NavSection, NavSet, walkItems } from "./model";

export type NoteLink = Extract<NavLink, { kind: "note" }>;

export interface NavEnv {
	/** CSS prefix of the host plugin ("hv", "wc"). */
	prefix: string;
	icon(parent: HTMLElement, name: string): void;
	/** Path of the note a link points to (resolved from the `_nav.md`), undefined if missing. */
	resolve(link: NoteLink, navPath: string): string | undefined;
	open(link: NavLink, navPath: string, e: MouseEvent): void;
	hover?(link: NoteLink, navPath: string, target: HTMLElement, e: MouseEvent): void;
	/** Context menu of a note. */
	menu?(notePath: string, e: MouseEvent): void;
	/** Opens the `_nav.md` (at a line, where known). */
	edit(navPath: string, line: number | null, e: MouseEvent): void;
}

/** View state, kept by the view (Obsidian stores it in the workspace layout). */
export interface NavState {
	/** Path of the selected `_nav.md`. */
	set?: string;
	/** Per set: item or section key → open (true) or closed (false). Unknown items are closed, sections open. */
	open?: Record<string, Record<string, boolean>>;
	filter?: string;
}

export interface NavNotice {
	text: string;
	action?: { label: string; run(): void };
}

export interface NavPanel {
	sets: NavSet[];
	/** Path of the note open in the editor. */
	activePath: string | null;
	/** Instead of the navigation (switched off, or another plugin shows it). */
	notice?: NavNotice;
	/** Scroll the active item into view. */
	reveal?: boolean;
}

function h<K extends keyof HTMLElementTagNameMap>(parent: Node, tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
	const doc = parent.ownerDocument ?? (parent as Document);
	const e = doc.createElement(tag);
	if (cls) e.className = cls;
	if (text !== undefined) e.textContent = text;
	parent.appendChild(e);
	return e;
}

function clear(e: Element): void {
	while (e.firstChild) e.removeChild(e.firstChild);
}

export function currentSet(sets: NavSet[], state: NavState): NavSet | undefined {
	return sets.find((s) => s.path === state.set) ?? sets[0];
}

function openMap(state: NavState, set: NavSet): Record<string, boolean> {
	state.open ??= {};
	return (state.open[set.path] ??= {});
}

/** Opens the branches above every item that links to `notePath`. Returns whether the set has it. */
export function expandTo(set: NavSet, notePath: string, state: NavState, resolve: (l: NoteLink) => string | undefined): boolean {
	let found = false;
	const open = openMap(state, set);
	walkItems(set, (it, anc, sec) => {
		if (it.link?.kind !== "note" || resolve(it.link) !== notePath) return;
		found = true;
		open[sec.key] = true;
		for (const a of anc) open[a.key] = true;
	});
	return found;
}

/** Whether any item of the set links to `notePath`. */
export function setHas(set: NavSet, notePath: string, resolve: (l: NoteLink) => string | undefined): boolean {
	let found = false;
	walkItems(set, (it) => {
		if (!found && it.link?.kind === "note" && resolve(it.link) === notePath) found = true;
	});
	return found;
}

function norm(s: string): string {
	return s.toLocaleLowerCase("de");
}

/** Label with the filter hits marked. */
function labelWithHits(parent: HTMLElement, label: string, query: string, cls: string): void {
	if (!query) {
		parent.appendChild(parent.ownerDocument.createTextNode(label));
		return;
	}
	const low = norm(label);
	let at = 0;
	for (;;) {
		const i = low.indexOf(query, at);
		if (i < 0) break;
		if (i > at) parent.appendChild(parent.ownerDocument.createTextNode(label.slice(at, i)));
		h(parent, "span", cls, label.slice(i, i + query.length));
		at = i + query.length;
	}
	if (at < label.length) parent.appendChild(parent.ownerDocument.createTextNode(label.slice(at)));
}

/**
 * Draws the panel into `container`. `changed` is called after every change of `state` the user
 * made (switching sets, opening branches, filtering), so the host can save it.
 */
export function renderNavPanel(container: HTMLElement, panel: NavPanel, state: NavState, env: NavEnv, changed: () => void): void {
	const p = `${env.prefix}-nav`;
	const oldTree = container.querySelector<HTMLElement>(`.${p}-tree`);
	const scrollTop = oldTree?.scrollTop ?? 0;
	// The panel is drawn anew whenever a note is saved: keep the cursor in the filter and the list of problems open.
	const oldInput = container.querySelector<HTMLInputElement>("input");
	const cursor = oldInput && oldInput === container.ownerDocument.activeElement ? [oldInput.selectionStart, oldInput.selectionEnd] : null;
	const issuesOpen = container.querySelector<HTMLDetailsElement>(`.${p}-issues`)?.open ?? false;
	clear(container);
	const root = h(container, "div", `${p}`);

	if (panel.notice) {
		const box = h(root, "div", `${p}-notice`);
		h(box, "p", undefined, panel.notice.text);
		const action = panel.notice.action;
		if (action) {
			const btn = h(box, "button", "mod-cta", action.label);
			btn.addEventListener("click", () => action.run());
		}
		return;
	}

	const { sets } = panel;
	if (!sets.length) {
		const box = h(root, "div", `${p}-empty`);
		h(box, "p", undefined, "Keine Navigation gefunden.");
		h(box, "p", undefined, "Lege im Stammordner einer Doku eine Notiz _nav.md an: Überschriften werden Abschnitte, eine verschachtelte Liste mit Wikilinks wird der Baum. Jede _nav.md im Vault ist ein eigenes Set.");
		return;
	}
	const set = currentSet(sets, state)!;
	const open = openMap(state, set);
	const resolved = new Map<NavItem, string | undefined>();
	const resolve = (it: NavItem): string | undefined => {
		if (it.link?.kind !== "note") return undefined;
		if (!resolved.has(it)) resolved.set(it, env.resolve(it.link, set.path));
		return resolved.get(it);
	};

	// Head: set switcher and actions, filter below.
	const head = h(root, "div", `${p}-head`);
	const bar = h(head, "div", `${p}-bar`);
	const pick = h(bar, "div", `${p}-set`);
	if (set.icon) env.icon(h(pick, "span", `${p}-set-icon`), set.icon);
	if (sets.length > 1) {
		const select = h(pick, "select", `dropdown ${p}-select`);
		select.setAttribute("aria-label", "Navigation wählen");
		for (const s of sets) {
			const o = h(select, "option", undefined, s.title);
			o.value = s.path;
			o.title = s.folder || "Vault";
		}
		select.value = set.path;
		select.addEventListener("change", () => {
			state.set = select.value;
			state.filter = "";
			changed();
			renderNavPanel(container, { ...panel, reveal: true }, state, env, changed);
		});
	} else h(pick, "div", `${p}-title`, set.title);

	const tools = h(bar, "div", `${p}-tools`);
	const tool = (icon: string, label: string, run: (e: MouseEvent) => void) => {
		const b = h(tools, "div", `clickable-icon ${p}-tool`);
		b.setAttribute("aria-label", label);
		b.setAttribute("role", "button");
		env.icon(b, icon);
		b.addEventListener("click", run);
		return b;
	};
	if (panel.activePath)
		tool("locate-fixed", "Aktuelle Notiz zeigen", () => {
			if (panel.activePath && expandTo(set, panel.activePath, state, (l) => env.resolve(l, set.path))) {
				changed();
				renderNavPanel(container, { ...panel, reveal: true }, state, env, changed);
			}
		});
	const anyOpen = Object.entries(open).some(([k, v]) => v && !/^s\d+$/.test(k));
	tool(anyOpen ? "chevrons-down-up" : "chevrons-up-down", anyOpen ? "Alle zuklappen" : "Alle aufklappen", () => {
		const next: Record<string, boolean> = {};
		if (!anyOpen) walkItems(set, (it) => {
			if (it.children.length) next[it.key] = true;
		});
		for (const s of set.sections) next[s.key] = true;
		state.open![set.path] = next;
		changed();
		renderNavPanel(container, panel, state, env, changed);
	});
	tool("pencil", "Navigation bearbeiten (_nav.md)", (e) => env.edit(set.path, null, e));

	const search = h(head, "div", `search-input-container ${p}-search`);
	const input = h(search, "input");
	input.type = "search";
	input.placeholder = "Filtern …";
	input.spellcheck = false;
	input.value = state.filter ?? "";
	const clearBtn = h(search, "div", "search-input-clear-button");
	clearBtn.setAttribute("aria-label", "Filter leeren");

	// Problems: links without a note and lines the module could not read.
	let missing: { line: number; label: string; target: string }[] = [];
	walkItems(set, (it) => {
		if (it.link?.kind === "note" && !resolve(it)) missing.push({ line: it.line, label: it.label, target: it.link.target });
	});
	missing = missing.sort((a, b) => a.line - b.line);
	if (missing.length || set.issues.length) {
		const det = h(root, "details", `${p}-issues`);
		det.open = issuesOpen;
		const sum = h(det, "summary");
		env.icon(h(sum, "span", `${p}-issues-icon`), "alert-triangle");
		const parts: string[] = [];
		if (missing.length) parts.push(missing.length === 1 ? "1 Link ohne Notiz" : `${missing.length} Links ohne Notiz`);
		if (set.issues.length) parts.push(set.issues.length === 1 ? "1 Problem" : `${set.issues.length} Probleme`);
		h(sum, "span", undefined, parts.join(" · "));
		const rows = [
			...missing.map((m) => ({ line: m.line, text: `„${m.target}“ nicht gefunden (${m.label})` })),
			...set.issues.map((i) => ({ line: i.line, text: i.message })),
		].sort((a, b) => a.line - b.line);
		for (const r of rows) {
			const row = h(det, "div", `${p}-issue`);
			h(row, "span", `${p}-issue-line`, `Zeile ${r.line}`);
			h(row, "span", undefined, r.text);
			row.addEventListener("click", (e) => env.edit(set.path, r.line, e));
		}
	}

	const tree = h(root, "div", `${p}-tree`);
	tree.setAttribute("role", "tree");

	const drawTree = () => {
		clear(tree);
		const query = norm((state.filter ?? "").trim());
		// While filtering: only hits and their branches, all open.
		const visible = new Set<NavItem>();
		if (query) {
			const mark = (items: NavItem[]): boolean => {
				let any = false;
				for (const it of items) {
					const self = norm(it.label).includes(query) || (!!it.desc && norm(it.desc).includes(query));
					const kids = mark(it.children);
					if (self || kids) {
						visible.add(it);
						any = true;
					}
				}
				return any;
			};
			for (const s of set.sections) mark(s.items);
		}
		const isOpen = (key: string, fallback: boolean) => (query ? true : open[key] ?? fallback);
		const toggle = (key: string, fallback: boolean) => {
			open[key] = !(open[key] ?? fallback);
			changed();
			drawTree();
		};

		const drawItem = (parent: HTMLElement, it: NavItem) => {
			if (query && !visible.has(it)) return;
			const kids = it.children.length > 0;
			const isOpenNow = kids && isOpen(it.key, false);
			const wrap = h(parent, "div", `tree-item ${kids ? "nav-folder" : "nav-file"} ${p}-item`);
			if (kids && !isOpenNow) wrap.classList.add("is-collapsed");
			const self = h(wrap, "div", `tree-item-self is-clickable ${kids ? "nav-folder-title mod-collapsible" : "nav-file-title"} ${p}-row`);
			self.setAttribute("role", "treeitem");
			self.dataset.key = it.key;
			if (kids) {
				self.setAttribute("aria-expanded", String(isOpenNow));
				const ci = h(self, "div", `tree-item-icon collapse-icon ${p}-caret`);
				if (!isOpenNow) ci.classList.add("is-collapsed");
				env.icon(ci, "right-triangle");
				ci.addEventListener("click", (e) => {
					e.preventDefault();
					e.stopPropagation();
					toggle(it.key, false);
				});
			}
			const inner = h(self, "div", `tree-item-inner ${kids ? "nav-folder-title-content" : "nav-file-title-content"} ${p}-label`);
			labelWithHits(inner, it.label, query, `${p}-hit`);

			const link = it.link;
			const target = resolve(it);
			if (link?.kind === "note" && !target) {
				self.classList.add("is-unresolved");
				const fl = h(self, "div", `tree-item-flair-outer ${p}-flair`);
				env.icon(h(fl, "span", `${p}-missing`), "alert-triangle");
				self.title = `Notiz „${link.target}“ nicht gefunden (_nav.md, Zeile ${it.line})`;
			} else if (link?.kind === "url") {
				const fl = h(self, "div", `tree-item-flair-outer ${p}-flair`);
				env.icon(h(fl, "span", `${p}-external`), "external-link");
				self.title = it.desc ? `${it.desc}\n${link.url}` : link.url;
			} else if (it.desc) self.title = it.desc;
			if (!link) self.classList.add(`${p}-group`);
			if (target && target === panel.activePath) self.classList.add("is-active");

			self.addEventListener("click", (e) => {
				if (e.button !== 0) return;
				if (link?.kind === "url" || target) env.open(link!, set.path, e);
				else if (kids) toggle(it.key, false);
			});
			self.addEventListener("auxclick", (e) => {
				if (e.button === 1 && (link?.kind === "url" || target)) env.open(link!, set.path, e);
			});
			if (link?.kind === "note" && target) {
				const hover = env.hover;
				if (hover) self.addEventListener("mouseover", (e) => hover(link, set.path, self, e));
				const menu = env.menu;
				if (menu)
					self.addEventListener("contextmenu", (e) => {
						e.preventDefault();
						menu(target, e);
					});
			}
			if (isOpenNow) {
				const children = h(wrap, "div", `tree-item-children nav-folder-children ${p}-children`);
				for (const c of it.children) drawItem(children, c);
			}
		};

		const drawSection = (s: NavSection) => {
			if (query && !s.items.some((it) => visible.has(it))) return;
			const sec = h(tree, "div", `${p}-section`);
			const sOpen = isOpen(s.key, true);
			if (s.title) {
				const t = h(sec, "div", `${p}-section-title`);
				t.setAttribute("role", "button");
				const ci = h(t, "span", `collapse-icon ${p}-section-caret`);
				if (!sOpen) ci.classList.add("is-collapsed");
				env.icon(ci, "right-triangle");
				labelWithHits(h(t, "span"), s.title, "", `${p}-hit`);
				t.addEventListener("click", () => toggle(s.key, true));
				if (!sOpen) {
					sec.classList.add("is-collapsed");
					return;
				}
			}
			const items = h(sec, "div", `${p}-items`);
			for (const it of s.items) drawItem(items, it);
		};
		for (const s of set.sections) drawSection(s);
		if (query && !visible.size) h(tree, "div", `${p}-nohit`, "Nichts gefunden.");
	};

	drawTree();
	tree.scrollTop = scrollTop;

	const setFilter = (v: string) => {
		state.filter = v;
		changed();
		drawTree();
	};
	input.addEventListener("input", () => setFilter(input.value));
	input.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && input.value) {
			e.preventDefault();
			input.value = "";
			setFilter("");
		} else if (e.key === "Enter") {
			const first = tree.querySelector<HTMLElement>(".tree-item-self:not(.is-unresolved):not(." + p + "-group)");
			first?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, ctrlKey: e.ctrlKey, metaKey: e.metaKey }));
		}
	});
	clearBtn.addEventListener("click", () => {
		input.value = "";
		setFilter("");
		input.focus();
	});

	if (cursor) {
		input.focus();
		input.setSelectionRange(cursor[0], cursor[1]);
	}
	if (panel.reveal) {
		const active = tree.querySelector<HTMLElement>(".tree-item-self.is-active");
		active?.scrollIntoView({ block: "nearest" });
	}
}
