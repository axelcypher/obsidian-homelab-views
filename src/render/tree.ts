/** `homelab-tree`: a collapsible tree with colours per area, descriptions and reader badges. */
import type { InlineSeg, ParsedTree, TreeNode, TreeOptions } from "../model/tree";
import { walkTree } from "../model/tree";
import { el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { icon, issuesView } from "./common";
import { plural } from "./labels";

interface TreeState {
	/** Node id → open, overriding the start state. */
	open?: Record<string, boolean>;
	/** Reader whose nodes are highlighted. */
	reader?: string;
}

interface Item {
	node: TreeNode;
	li: HTMLElement;
	row: HTMLElement;
	iconBox?: HTMLElement;
	ancestors: TreeNode[];
}

function colorClass(color: string | undefined): string {
	return color ? `hv-tc hv-tc-${color}` : "hv-tc hv-tc-none";
}

function inline(parent: HTMLElement, segs: InlineSeg[], env: RenderEnv): void {
	for (const s of segs) {
		if (s.kind === "text") txt(parent, s.text);
		else if (s.kind === "code") el(parent, "code", { cls: "hv-tree-code hv-mono", text: s.text });
		else {
			const target = env.resolveName?.(s.target);
			if (target) env.link(parent, target, s.text, "hv-tree-link");
			else el(parent, "span", { cls: "hv-ref is-unresolved", text: s.text, title: `Notiz „${s.target}“ nicht gefunden` });
		}
	}
}

export function renderTree(container: HTMLElement, tree: ParsedTree, opts: TreeOptions, env: RenderEnv, state: ViewState): void {
	const st = state as TreeState;
	st.open ??= {};
	const root = el(container, "div", "hv-root hv-view hv-tree-view");
	const card = el(root, "div", `hv-card hv-tree-card${tree.issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);

	if (!tree.count) {
		el(card, "div", { cls: "hv-tree-empty", text: "Kein Baum im Block. Unter der Zeile --- je Zeile ein Eintrag, Unterpunkte eingerückt." });
		issuesView(card, tree.issues, "", env);
		return;
	}

	const items: Item[] = [];
	const branches = () => items.filter((i) => i.node.children.length);
	const isOpen = (n: TreeNode) => st.open![n.id] ?? !n.collapsed;

	// Head: title, size, expand/collapse all
	const head = el(card, "div", "hv-card-head hv-tree-head");
	icon(head, env, "folder-tree", "hv-icon hv-card-icon");
	const main = el(head, "div", "hv-card-head-main");
	if (opts.title) el(el(main, "div", "hv-card-title-row"), "span", { cls: "hv-card-title", text: opts.title });
	el(main, "div", {
		cls: "hv-card-sub",
		text: `${plural(tree.count, "Eintrag", "Einträge")} · ${plural(tree.depth, "Ebene", "Ebenen")}`,
	});
	const hasBranches = (() => {
		let any = false;
		walkTree(tree.roots, (n) => (any ||= n.children.length > 0));
		return any;
	})();
	if (hasBranches) {
		const actions = el(head, "div", "hv-tree-actions");
		const all = (open: boolean) => {
			for (const it of branches()) {
				st.open![it.node.id] = open;
				apply(it);
			}
		};
		const expand = el(actions, "button", { cls: "hv-tree-action", title: "Alle Äste aufklappen", attr: { type: "button" } });
		icon(expand, env, "chevrons-up-down", "hv-icon hv-icon-xs");
		el(expand, "span", { text: "aufklappen" });
		expand.addEventListener("click", () => all(true));
		const collapse = el(actions, "button", { cls: "hv-tree-action", title: "Alle Äste zuklappen", attr: { type: "button" } });
		icon(collapse, env, "chevrons-down-up", "hv-icon hv-icon-xs");
		el(collapse, "span", { text: "zuklappen" });
		collapse.addEventListener("click", () => all(false));
	}

	// Tree
	const body = el(card, "div", "hv-tree-body");
	const list = el(body, "div", { cls: "hv-tree", attr: { role: "tree" } });
	if (opts.title) list.setAttribute("aria-label", opts.title);

	const build = (parent: HTMLElement, nodes: TreeNode[], ancestors: TreeNode[]) => {
		for (const n of nodes) {
			const branch = n.children.length > 0;
			const li = el(parent, "div", {
				cls: `hv-tree-item ${colorClass(n.color)}${branch ? " is-branch" : " is-leaf"}`,
				attr: { role: "treeitem", "data-line": String(n.line) },
			});
			const row = el(li, "div", "hv-tree-row");
			const it: Item = { node: n, li, row, ancestors };
			items.push(it);

			const ownCls = n.category ? " is-own" : "";
			if (branch) {
				// The icon is the toggle; the whole row toggles too.
				const t = el(row, "button", {
					cls: `hv-tree-icon${ownCls}`,
					attr: { type: "button", "aria-label": `${n.name} auf- oder zuklappen` },
				});
				t.addEventListener("click", (e) => {
					e.stopPropagation();
					toggle(it);
				});
				it.iconBox = t;
				row.classList.add("is-clickable");
				row.addEventListener("click", (e) => {
					if ((e.target as HTMLElement).closest("a, button, .hv-copy")) return;
					toggle(it);
				});
			} else if (n.icon) {
				it.iconBox = el(row, "span", { cls: `hv-tree-icon${ownCls}`, attr: { "aria-hidden": "true" } });
			} else {
				const box = el(row, "span", { cls: `hv-tree-dot-box${ownCls}`, attr: { "aria-hidden": "true" } });
				el(box, "span", "hv-tree-dot");
			}

			const content = el(row, "div", "hv-tree-main");
			const name = el(content, "span", `hv-tree-name${opts.mono ? " hv-mono" : ""}`);
			inline(name, n.nameSegs, env);
			if (branch) {
				const caret = el(content, "span", { cls: "hv-tree-caret", title: `${plural(countAll(n), "Eintrag", "Einträge")} darunter` });
				icon(caret, env, "chevron-down", "hv-icon hv-icon-xs");
				el(caret, "span", { cls: "hv-tree-more", text: String(countAll(n)) });
			}
			if (n.desc) inline(el(content, "span", "hv-tree-desc"), n.descSegs, env);
			if (n.readers.length || n.badges.length) {
				const badges = el(content, "span", "hv-tree-badges");
				for (const b of n.badges) el(badges, "span", { cls: "hv-badge hv-tree-badge", text: b });
				for (const r of n.readers) {
					const b = el(badges, "button", {
						cls: "hv-badge hv-tree-reader",
						title: `${opts.readers}: ${r} (klicken markiert alles, was ${r} liest)`,
						attr: { type: "button", "data-reader": r },
					});
					icon(b, env, "eye", "hv-icon hv-icon-xs");
					el(b, "span", { text: r });
					b.addEventListener("click", (e) => {
						e.stopPropagation();
						focusReader(st.reader === r ? undefined : r);
					});
				}
			}

			if (branch) {
				const ul = el(li, "div", { cls: "hv-tree-children", attr: { role: "group" } });
				build(ul, n.children, [...ancestors, n]);
			}
			apply(it);
		}
	};

	function countAll(n: TreeNode): number {
		let c = 0;
		walkTree(n.children, () => c++);
		return c;
	}

	function apply(it: Item): void {
		if (!it.node.children.length) {
			if (!it.iconBox) return;
			env.icon(it.iconBox, it.node.icon!);
			return;
		}
		const open = isOpen(it.node);
		it.li.classList.toggle("is-collapsed", !open);
		it.li.setAttribute("aria-expanded", String(open));
		if (it.iconBox) {
			while (it.iconBox.firstChild) it.iconBox.removeChild(it.iconBox.firstChild);
			env.icon(it.iconBox, it.node.icon ?? (open ? "folder-open" : "folder"));
		}
	}

	function toggle(it: Item): void {
		st.open![it.node.id] = !isOpen(it.node);
		apply(it);
	}

	build(list, tree.roots, []);

	// Legend: categories and readers
	const cats = opts.categories.filter((c) => c.label || tree.usedCategories.has(c.key));
	if (opts.legend && (cats.length || tree.readers.size)) {
		const legend = el(card, "div", "hv-tree-legend");
		if (cats.length) {
			const g = el(legend, "div", "hv-tree-legend-group");
			el(g, "span", { cls: "hv-tree-legend-title", text: "Farben" });
			const wrap = el(g, "div", "hv-tree-legend-items");
			for (const c of cats) {
				const item = el(wrap, "span", `hv-tree-legend-item ${colorClass(c.color)}`);
				if (c.icon) icon(item, env, c.icon, "hv-icon hv-icon-xs hv-tree-legend-icon");
				else el(item, "span", "hv-dot");
				el(item, "span", { text: c.label ?? c.key });
			}
		}
		if (tree.readers.size) {
			const g = el(legend, "div", "hv-tree-legend-group");
			el(g, "span", { cls: "hv-tree-legend-title", text: opts.readers });
			const wrap = el(g, "div", "hv-filter hv-tree-readers");
			for (const [r, n] of tree.readers) {
				const chip = el(wrap, "button", {
					cls: "hv-filter-chip hv-tree-reader-chip",
					title: `Markiert alles, was ${r} liest`,
					attr: { type: "button", "aria-pressed": "false", "data-reader": r },
				});
				icon(chip, env, "eye", "hv-icon hv-icon-xs");
				el(chip, "span", { text: r });
				el(chip, "span", { cls: "hv-filter-count", text: String(n) });
				chip.addEventListener("click", () => focusReader(st.reader === r ? undefined : r));
			}
		}
	}

	function focusReader(reader: string | undefined): void {
		st.reader = reader && tree.readers.has(reader) ? reader : undefined;
		const r = st.reader;
		root.classList.toggle("has-focus", !!r);
		for (const it of items) {
			const hit = !!r && it.node.readers.includes(r);
			it.row.classList.toggle("is-hit", hit);
			if (hit)
				for (const a of it.ancestors) {
					st.open![a.id] = true;
					const ai = items.find((x) => x.node === a);
					if (ai) apply(ai);
				}
		}
		for (const it of items) it.row.classList.toggle("is-path", !!r && hasHitBelow(it.node, r));
		root.querySelectorAll<HTMLElement>("[data-reader]").forEach((b) => {
			const on = b.getAttribute("data-reader") === r;
			b.classList.toggle("is-active", on);
			if (b.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", String(on));
		});
	}

	function hasHitBelow(n: TreeNode, r: string): boolean {
		let hit = false;
		walkTree(n.children, (c) => (hit ||= c.readers.includes(r)));
		return hit;
	}

	if (st.reader) focusReader(st.reader);
	issuesView(card, tree.issues, "", env);
}
