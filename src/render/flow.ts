/**
 * `homelab-flow`: nodes as small cards, groups as boxes, connections as rounded orthogonal lines.
 * Layout by ELK (layered); the drawing is plain HTML plus one SVG for the lines, styled like the
 * other cards (colours per category, light and dark from the Obsidian theme).
 */
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import type { FlowEdge, FlowNode, FlowOptions, ParsedFlow } from "../model/flow";
import type { InlineSeg } from "../model/tree";
import { el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { icon, issuesView } from "./common";
import { plural } from "./labels";

type Dir = "right" | "down";

interface FlowState {
	/** Node whose connections are highlighted (pinned by click). */
	focus?: string;
}

interface Pt {
	x: number;
	y: number;
}

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

interface Laid {
	width: number;
	height: number;
	boxes: Map<string, Box>;
	edges: Map<string, { points: Pt[]; label?: Box }>;
}

const SVG = "http://www.w3.org/2000/svg";
const PAD = 4;
const ARROW = 7;
/** Smallest scale before the drawing scrolls instead. */
const MIN_SCALE = 0.8;
/** Left to right is kept while it needs no more shrinking than this. */
const GOOD_SCALE = 0.9;

let engine: InstanceType<typeof ELK> | undefined;
function elk(): InstanceType<typeof ELK> {
	return (engine ??= new ELK());
}

function colorClass(color: string | undefined): string {
	return color ? `hv-tc hv-tc-${color}` : "hv-tc hv-tc-none";
}

function inline(parent: HTMLElement, segs: InlineSeg[], env: RenderEnv): void {
	for (const s of segs) {
		if (s.kind === "text") txt(parent, s.text);
		else if (s.kind === "code") el(parent, "code", { cls: "hv-flow-code hv-mono", text: s.text });
		else {
			const target = env.resolveName?.(s.target);
			if (target) env.link(parent, target, s.text, "hv-flow-link");
			else el(parent, "span", { cls: "hv-ref is-unresolved", text: s.text, title: `Notiz „${s.target}“ nicht gefunden` });
		}
	}
}

function svg<K extends keyof SVGElementTagNameMap>(parent: Node, tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] {
	const doc = parent.ownerDocument ?? (parent as Document);
	const e = doc.createElementNS(SVG, tag) as SVGElementTagNameMap[K];
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
	parent.appendChild(e);
	return e;
}

/** Renders the card; resolves once the first layout is drawn. */
export async function renderFlow(container: HTMLElement, flow: ParsedFlow, opts: FlowOptions, env: RenderEnv, state: ViewState): Promise<void> {
	const st = state as FlowState;
	const root = el(container, "div", "hv-root hv-view hv-flow-view");
	const card = el(root, "div", `hv-card hv-flow-card${flow.issues.some((i) => i.severity === "error") ? " has-errors" : ""}`);
	const leaves = flow.nodes.filter((n) => !n.children.length);

	const head = el(card, "div", "hv-card-head hv-flow-head");
	icon(head, env, "workflow", "hv-icon hv-card-icon");
	const main = el(head, "div", "hv-card-head-main");
	if (opts.title) el(el(main, "div", "hv-card-title-row"), "span", { cls: "hv-card-title", text: opts.title });
	const sub = [plural(leaves.length, "Knoten", "Knoten"), plural(flow.edges.length, "Verbindung", "Verbindungen")];
	if (flow.groups) sub.push(plural(flow.groups, "Gruppe", "Gruppen"));
	el(main, "div", { cls: "hv-card-sub", text: sub.join(" · ") });

	if (!flow.nodes.length) {
		el(card, "div", { cls: "hv-flow-empty", text: "Kein Ablauf im Block. Unter der Zeile --- Knoten je Zeile und Verbindungen wie A -> B." });
		issuesView(card, flow.issues, "", env);
		return;
	}

	const body = el(card, "div", "hv-flow-body");
	const scroll = el(body, "div", "hv-flow-scroll");
	// The sizer takes the scaled size; the canvas inside keeps layout coordinates and is scaled to fit.
	const sizer = el(scroll, "div", "hv-flow-sizer");
	const canvas = el(sizer, "div", "hv-flow-canvas");
	if (opts.title) canvas.setAttribute("aria-label", opts.title);
	legend(card, flow, opts, env);
	issuesView(card, flow.issues, "", env);

	// Elements first (measured before the layout), then placed.
	const ids = new Map(flow.nodes.map((n) => [n.id, n]));
	const nodeEls = new Map<string, HTMLElement>();
	const groupEls = new Map<string, { box: HTMLElement; head: HTMLElement }>();
	const labelEls = new Map<string, HTMLElement>();
	for (const n of flow.nodes) {
		if (n.children.length) groupEls.set(n.id, groupElement(canvas, n, opts, env));
		else nodeEls.set(n.id, nodeElement(canvas, n, opts, env));
	}
	for (const e of flow.edges) if (e.label) labelEls.set(e.id, labelElement(canvas, e, env));

	const sizes = measure(canvas, nodeEls, groupEls, labelEls);
	const layouts: Partial<Record<Dir, Laid>> = {};
	const layoutFor = async (dir: Dir) => (layouts[dir] ??= await layout(flow, sizes, dir));

	const edgeLayer = svg(canvas, "svg", { class: "hv-flow-lines", "aria-hidden": "true" });
	canvas.insertBefore(edgeLayer, canvas.firstChild);
	for (const g of groupEls.values()) canvas.insertBefore(g.box, edgeLayer);

	let current: Dir | undefined;
	let shown: Laid | undefined;
	const paint = (dir: Dir, l: Laid) => {
		current = dir;
		shown = l;
		root.classList.toggle("is-down", dir === "down");
		const w = Math.ceil(l.width);
		const h = Math.ceil(l.height);
		canvas.style.width = `${w}px`;
		canvas.style.height = `${h}px`;
		edgeLayer.setAttribute("width", String(w));
		edgeLayer.setAttribute("height", String(h));
		edgeLayer.setAttribute("viewBox", `0 0 ${w} ${h}`);
		for (const [id, e] of nodeEls) place(e, l.boxes.get(id));
		for (const [id, g] of groupEls) place(g.box, l.boxes.get(id));
		while (edgeLayer.firstChild) edgeLayer.removeChild(edgeLayer.firstChild);
		for (const e of flow.edges) drawEdge(edgeLayer, e, l.edges.get(e.id));
		for (const [id, lab] of labelEls) place(lab, l.edges.get(id)?.label);
		fit();
		// Too wide even when scaled: a flow to the right starts at its beginning; top to bottom
		// starts in the middle, where layered layouts keep their hubs.
		scroll.scrollLeft = dir === "right" ? 0 : Math.max(0, (scroll.scrollWidth - scroll.clientWidth) / 2);
		cuts();
	};
	/** Scales a layout that is a bit too wide down to the available width (not below MIN_SCALE; then it scrolls). */
	const fit = () => {
		if (!shown) return;
		const avail = scroll.clientWidth;
		const s = avail ? Math.max(MIN_SCALE, Math.min(1, avail / shown.width)) : 1;
		canvas.style.transform = s < 1 ? `scale(${s})` : "";
		sizer.style.width = `${Math.ceil(shown.width * s)}px`;
		sizer.style.height = `${Math.ceil(shown.height * s)}px`;
		scroll.classList.toggle("is-scrollable", !!avail && shown.width * s > avail + 1);
		cuts();
	};
	const cuts = () => {
		scroll.classList.toggle("is-cut-left", scroll.scrollLeft > 1);
		scroll.classList.toggle("is-cut-right", scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 1);
	};
	scroll.addEventListener("scroll", cuts, { passive: true });
	/** Scale at which a layout fits the available width (1 = fits as is). */
	const scaleOf = (l: Laid | undefined, avail: number) => (l && avail ? Math.min(1, avail / l.width) : 1);
	const choose = async (): Promise<Dir> => {
		if (opts.direction !== "auto") return opts.direction;
		const avail = scroll.clientWidth;
		const right = await layoutFor("right");
		const sr = scaleOf(right, avail);
		if (sr >= GOOD_SCALE) return "right";
		const sd = scaleOf(await layoutFor("down"), avail);
		return sd > sr ? "down" : "right";
	};
	const update = async () => {
		const dir = await choose();
		if (dir !== current) paint(dir, await layoutFor(dir));
		else fit();
	};

	try {
		await update();
	} catch (err) {
		console.error("[Homelab Views] flow layout failed", err);
		el(body, "div", { cls: "hv-notice is-error", text: `Anordnung fehlgeschlagen: ${(err as Error).message}` });
		return;
	}

	if (typeof ResizeObserver !== "undefined") {
		let pending = 0;
		let lastWidth = scroll.clientWidth;
		const ro = new ResizeObserver(() => {
			const w = scroll.clientWidth;
			if (!w || w === lastWidth) return;
			lastWidth = w;
			window.clearTimeout(pending);
			pending = window.setTimeout(() => void update(), 60);
		});
		ro.observe(scroll);
	}

	// Highlight a node's connections: hover shows, click pins.
	const neighbours = (id: string) => {
		const hitNodes = new Set<string>([id]);
		const hitEdges = new Set<string>();
		const n = ids.get(id);
		const inside = new Set<string>([id, ...(n ? descendants(n, ids) : [])]);
		for (const e of flow.edges)
			if (inside.has(e.from) || inside.has(e.to)) {
				hitEdges.add(e.id);
				hitNodes.add(e.from);
				hitNodes.add(e.to);
			}
		return { hitNodes, hitEdges };
	};
	const focus = (id: string | undefined) => {
		root.classList.toggle("has-focus", !!id);
		const { hitNodes, hitEdges } = id ? neighbours(id) : { hitNodes: new Set<string>(), hitEdges: new Set<string>() };
		for (const [nid, e] of nodeEls) {
			e.classList.toggle("is-hit", hitNodes.has(nid));
			e.classList.toggle("is-focus", nid === id);
		}
		for (const [gid, g] of groupEls) g.box.classList.toggle("is-focus", gid === id);
		edgeLayer.querySelectorAll<SVGGElement>("g[data-edge]").forEach((g) => g.classList.toggle("is-hit", hitEdges.has(g.dataset.edge!)));
		for (const [eid, lab] of labelEls) lab.classList.toggle("is-hit", hitEdges.has(eid));
	};
	const bind = (target: HTMLElement, id: string) => {
		target.addEventListener("mouseenter", () => !st.focus && focus(id));
		target.addEventListener("mouseleave", () => !st.focus && focus(undefined));
		target.addEventListener("click", (ev) => {
			if ((ev.target as HTMLElement).closest("a")) return;
			ev.stopPropagation();
			st.focus = st.focus === id ? undefined : id;
			focus(st.focus ?? id);
		});
	};
	for (const [id, e] of nodeEls) bind(e, id);
	for (const [id, g] of groupEls) bind(g.head, id);
	canvas.addEventListener("click", () => {
		if (!st.focus) return;
		st.focus = undefined;
		focus(undefined);
	});
	if (st.focus && ids.has(st.focus)) focus(st.focus);
}

function nodeElement(parent: HTMLElement, n: FlowNode, opts: FlowOptions, env: RenderEnv): HTMLElement {
	const e = el(parent, "div", { cls: `hv-flow-node ${colorClass(n.color)}${n.category ? " is-own" : ""}`, attr: { "data-line": String(n.line), tabindex: "0" } });
	if (n.icon) icon(e, env, n.icon, "hv-icon hv-flow-icon");
	const text = el(e, "div", "hv-flow-text");
	inline(el(text, "div", `hv-flow-name${opts.mono ? " hv-mono" : ""}`), n.nameSegs, env);
	for (const d of n.desc) inline(el(text, "div", "hv-flow-desc"), d, env);
	badges(text, n, env);
	return e;
}

function groupElement(parent: HTMLElement, n: FlowNode, opts: FlowOptions, env: RenderEnv): { box: HTMLElement; head: HTMLElement } {
	const box = el(parent, "div", { cls: `hv-flow-group ${colorClass(n.color)}`, attr: { "data-line": String(n.line) } });
	const head = el(box, "div", "hv-flow-group-head");
	if (n.icon) icon(head, env, n.icon, "hv-icon hv-icon-xs hv-flow-group-icon");
	const text = el(head, "div", "hv-flow-group-text");
	inline(el(text, "span", `hv-flow-group-name${opts.mono ? " hv-mono" : ""}`), n.nameSegs, env);
	for (const d of n.desc) inline(el(text, "span", "hv-flow-group-desc"), d, env);
	badges(text, n, env);
	return { box, head };
}

function badges(parent: HTMLElement, n: FlowNode, env: RenderEnv): void {
	if (!n.badges.length && !n.readers.length) return;
	const wrap = el(parent, "div", "hv-flow-badges");
	for (const b of n.badges) el(wrap, "span", { cls: "hv-badge hv-flow-badge", text: b });
	for (const r of n.readers) {
		const b = el(wrap, "span", { cls: "hv-badge hv-flow-badge is-reader", title: `liest mit: ${r}` });
		icon(b, env, "eye", "hv-icon hv-icon-xs");
		el(b, "span", { text: r });
	}
}

function labelElement(parent: HTMLElement, e: FlowEdge, env: RenderEnv): HTMLElement {
	const lab = el(parent, "div", `hv-flow-label ${colorClass(e.color)}`);
	inline(lab, e.labelSegs, env);
	return lab;
}

interface Sizes {
	nodes: Map<string, { w: number; h: number }>;
	groups: Map<string, { w: number; h: number }>;
	labels: Map<string, { w: number; h: number }>;
}

/** Measures in place when the block is already in the document, else in a hidden box in the body. */
function measure(
	canvas: HTMLElement,
	nodes: Map<string, HTMLElement>,
	groups: Map<string, { box: HTMLElement; head: HTMLElement }>,
	labels: Map<string, HTMLElement>,
): Sizes {
	const doc = canvas.ownerDocument;
	let host: HTMLElement | null = null;
	const parked: [HTMLElement, Node | null][] = [];
	if (!canvas.isConnected) {
		host = el(doc.body, "div", "hv-root hv-view hv-flow-view hv-flow-measure");
		const c = el(host, "div", "hv-flow-canvas");
		for (const e of [...nodes.values(), ...[...groups.values()].map((g) => g.box), ...labels.values()]) {
			parked.push([e, e.parentNode]);
			c.appendChild(e);
		}
	}
	const size = (e: HTMLElement) => {
		const r = e.getBoundingClientRect();
		return { w: Math.ceil(r.width) + 1, h: Math.ceil(r.height) };
	};
	const out: Sizes = { nodes: new Map(), groups: new Map(), labels: new Map() };
	for (const [id, e] of nodes) out.nodes.set(id, size(e));
	for (const [id, g] of groups) out.groups.set(id, size(g.head));
	for (const [id, e] of labels) out.labels.set(id, size(e));
	if (host) {
		for (const [e, p] of parked) p?.appendChild(e);
		host.remove();
	}
	return out;
}

/** Spacing inside a group box: sides, gap between members in a packed box. */
const SIDE = 14;
const GAP = 12;

interface Packed {
	w: number;
	h: number;
	/** Boxes of all members (also nested ones), relative to the group's top left corner. */
	inner: Map<string, Box>;
}

/**
 * A group whose members have no connections of their own (only the group is connected, or nothing)
 * is packed as a grid and handed to ELK as one fixed box: ELK would put all of them into one layer,
 * i.e. one long row or column.
 */
function pack(n: FlowNode, ids: Map<string, FlowNode>, sizes: Sizes): Packed {
	const head = sizes.groups.get(n.id)!;
	const members = n.children.map((id) => ids.get(id)!);
	const sub = members.map((m): Packed => {
		if (m.children.length) return pack(m, ids, sizes);
		const s = sizes.nodes.get(m.id)!;
		return { w: s.w, h: s.h, inner: new Map() };
	});
	// Wider than tall cells: about 3 columns for a dozen members, one column up to 3.
	const cols = Math.max(1, Math.min(4, members.length, Math.round(Math.sqrt(members.length * 0.6))));
	const rows = Math.ceil(members.length / cols);
	const colW: number[] = Array(cols).fill(0);
	const rowH: number[] = Array(rows).fill(0);
	sub.forEach((p, i) => {
		colW[i % cols] = Math.max(colW[i % cols], p.w);
		rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)], p.h);
	});
	const sum = (a: number[], k: number) => a.slice(0, k).reduce((x, y) => x + y, 0);
	const top = head.h + SIDE;
	const inner = new Map<string, Box>();
	sub.forEach((p, i) => {
		const c = i % cols;
		const r = Math.floor(i / cols);
		const x = SIDE + sum(colW, c) + GAP * c;
		const y = top + sum(rowH, r) + GAP * r;
		const m = members[i];
		if (m.children.length) {
			inner.set(m.id, { x, y, w: p.w, h: p.h });
			for (const [id, b] of p.inner) inner.set(id, { x: b.x + x, y: b.y + y, w: b.w, h: b.h });
		} else inner.set(m.id, { x, y, w: colW[c], h: rowH[r] });
	});
	const w = Math.max(head.w + 2 * SIDE, sum(colW, cols) + GAP * (cols - 1) + 2 * SIDE);
	const h = top + sum(rowH, rows) + GAP * (rows - 1) + SIDE;
	return { w: Math.ceil(w), h: Math.ceil(h), inner };
}

async function layout(flow: ParsedFlow, sizes: Sizes, dir: Dir): Promise<Laid> {
	const ids = new Map(flow.nodes.map((n) => [n.id, n]));
	const touched = new Set(flow.edges.flatMap((e) => [e.from, e.to]));
	const packed = new Map<string, Packed>();
	const toElk = (n: FlowNode): ElkNode => {
		if (!n.children.length) {
			const s = sizes.nodes.get(n.id)!;
			return { id: n.id, width: s.w, height: s.h };
		}
		if (descendants(n, ids).every((id) => !touched.has(id))) {
			const p = pack(n, ids, sizes);
			packed.set(n.id, p);
			return { id: n.id, width: p.w, height: p.h };
		}
		const h = sizes.groups.get(n.id)!;
		const children = n.children.map((c) => toElk(ids.get(c)!));
		// The box has to be at least as wide as its head. ELK's nodeSize.minimum doesn't work on groups
		// laid out with their parent, so widen the right padding by the estimated shortfall instead.
		const widths = children.map((c) => c.width ?? 0);
		const content = dir === "right" ? Math.max(0, ...widths) : widths.reduce((a, b) => a + b, 0) + 18 * Math.max(0, widths.length - 1);
		const right = Math.max(SIDE, Math.ceil(h.w + SIDE - content));
		return { id: n.id, children, layoutOptions: { "elk.padding": `[top=${h.h + SIDE},left=${SIDE},bottom=${SIDE},right=${right}]` } };
	};
	const graph: ElkNode = {
		id: "root",
		layoutOptions: {
			"elk.algorithm": "layered",
			"elk.direction": dir === "down" ? "DOWN" : "RIGHT",
			"elk.hierarchyHandling": "INCLUDE_CHILDREN",
			"elk.edgeRouting": "ORTHOGONAL",
			"elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
			"elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
			"elk.layered.spacing.nodeNodeBetweenLayers": "48",
			"elk.layered.spacing.edgeNodeBetweenLayers": "16",
			"elk.layered.spacing.edgeEdgeBetweenLayers": "12",
			"elk.spacing.nodeNode": "18",
			"elk.spacing.edgeNode": "16",
			"elk.spacing.edgeEdge": "12",
			"elk.spacing.edgeLabel": "4",
			"elk.spacing.componentComponent": "28",
			"elk.edgeLabels.placement": "CENTER",
			"elk.json.edgeCoords": "ROOT",
			"elk.json.shapeCoords": "ROOT",
			"elk.padding": `[top=${PAD},left=${PAD},bottom=${PAD},right=${PAD}]`,
		},
		children: flow.nodes.filter((n) => !n.parent).map(toElk),
		edges: flow.edges.map(
			(e): ElkExtendedEdge => ({
				id: e.id,
				sources: [e.from],
				targets: [e.to],
				labels: e.label ? [{ id: `${e.id}-label`, text: e.label, width: sizes.labels.get(e.id)!.w, height: sizes.labels.get(e.id)!.h }] : [],
			}),
		),
	};
	const res = await elk().layout(graph);

	const boxes = new Map<string, Box>();
	const walk = (n: ElkNode) => {
		for (const c of n.children ?? []) {
			const b = { x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? 0, h: c.height ?? 0 };
			boxes.set(c.id, b);
			for (const [id, m] of packed.get(c.id)?.inner ?? []) boxes.set(id, { x: b.x + m.x, y: b.y + m.y, w: m.w, h: m.h });
			walk(c);
		}
	};
	walk(res);
	const edges = new Map<string, { points: Pt[]; label?: Box }>();
	const collect = (n: ElkNode) => {
		for (const e of (n.edges ?? []) as ElkExtendedEdge[]) {
			const points: Pt[] = [];
			for (const s of e.sections ?? []) {
				if (!points.length) points.push(s.startPoint);
				points.push(...(s.bendPoints ?? []), s.endPoint);
			}
			const l = e.labels?.[0];
			edges.set(e.id, { points, label: l ? { x: l.x ?? 0, y: l.y ?? 0, w: l.width ?? 0, h: l.height ?? 0 } : undefined });
		}
		for (const c of n.children ?? []) collect(c);
	};
	collect(res);
	return { width: res.width ?? 0, height: res.height ?? 0, boxes, edges };
}

function place(e: HTMLElement, b: Box | undefined): void {
	if (!b) {
		e.style.display = "none";
		return;
	}
	e.style.display = "";
	e.style.left = `${b.x}px`;
	e.style.top = `${b.y}px`;
	e.style.width = `${b.w}px`;
	e.style.height = `${b.h}px`;
}

function drawEdge(layer: SVGSVGElement, e: FlowEdge, laid: { points: Pt[] } | undefined): void {
	if (!laid || laid.points.length < 2) return;
	const g = svg(layer, "g", { class: `hv-flow-edge ${colorClass(e.color)}${e.dashed ? " is-dashed" : ""}`, "data-edge": e.id });
	const pts = laid.points.map((p) => ({ x: p.x, y: p.y }));
	const end = pts[pts.length - 1];
	const endDir = unit(pts[pts.length - 2], end);
	pts[pts.length - 1] = { x: end.x - endDir.x * (ARROW - 1), y: end.y - endDir.y * (ARROW - 1) };
	let startDir: Pt | undefined;
	if (e.both) {
		startDir = unit(pts[1], laid.points[0]);
		pts[0] = { x: pts[0].x - startDir.x * (ARROW - 1), y: pts[0].y - startDir.y * (ARROW - 1) };
	}
	svg(g, "path", { class: "hv-flow-line", d: rounded(pts, 8) });
	arrowHead(g, end, endDir);
	if (e.both && startDir) arrowHead(g, laid.points[0], startDir);
}

function arrowHead(g: SVGGElement, tip: Pt, d: Pt): void {
	const bx = tip.x - d.x * ARROW;
	const by = tip.y - d.y * ARROW;
	const w = ARROW * 0.55;
	const pts = [`${tip.x},${tip.y}`, `${bx - d.y * w},${by + d.x * w}`, `${bx + d.y * w},${by - d.x * w}`];
	svg(g, "polygon", { class: "hv-flow-arrow", points: pts.join(" ") });
}

function unit(a: Pt, b: Pt): Pt {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const len = Math.hypot(dx, dy) || 1;
	return { x: dx / len, y: dy / len };
}

/** Polyline with rounded corners. */
function rounded(pts: Pt[], r: number): string {
	let d = `M${pts[0].x},${pts[0].y}`;
	for (let i = 1; i < pts.length - 1; i++) {
		const p0 = pts[i - 1];
		const p1 = pts[i];
		const p2 = pts[i + 1];
		const rr = Math.min(r, Math.hypot(p1.x - p0.x, p1.y - p0.y) / 2, Math.hypot(p2.x - p1.x, p2.y - p1.y) / 2);
		const a = unit(p1, p0);
		const b = unit(p1, p2);
		d += ` L${p1.x + a.x * rr},${p1.y + a.y * rr} Q${p1.x},${p1.y} ${p1.x + b.x * rr},${p1.y + b.y * rr}`;
	}
	const last = pts[pts.length - 1];
	return `${d} L${last.x},${last.y}`;
}

function descendants(n: FlowNode, ids: Map<string, FlowNode>): string[] {
	const out: string[] = [];
	for (const c of n.children) {
		out.push(c);
		const cn = ids.get(c);
		if (cn) out.push(...descendants(cn, ids));
	}
	return out;
}

function legend(card: HTMLElement, flow: ParsedFlow, opts: FlowOptions, env: RenderEnv): void {
	const cats = opts.categories.filter((c) => c.label || flow.usedCategories.has(c.key));
	const dashed = opts.dashed !== false && flow.edges.some((e) => e.dashed);
	if (!opts.legend || (!cats.length && !dashed)) return;
	const box = el(card, "div", "hv-tree-legend hv-flow-legend");
	const g = el(box, "div", "hv-tree-legend-group");
	el(g, "span", { cls: "hv-tree-legend-title", text: "Farben" });
	const wrap = el(g, "div", "hv-tree-legend-items");
	for (const c of cats) {
		const item = el(wrap, "span", `hv-tree-legend-item ${colorClass(c.color)}`);
		if (c.icon) icon(item, env, c.icon, "hv-icon hv-icon-xs hv-tree-legend-icon");
		else el(item, "span", "hv-dot");
		el(item, "span", { text: c.label ?? c.key });
	}
	if (dashed) {
		const item = el(wrap, "span", "hv-tree-legend-item hv-flow-legend-dashed");
		const s = svg(item, "svg", { width: "22", height: "8", viewBox: "0 0 22 8", "aria-hidden": "true" });
		svg(s, "line", { x1: "1", y1: "4", x2: "21", y2: "4", class: "hv-flow-legend-line" });
		el(item, "span", { text: `gestrichelt: ${opts.dashed}` });
	}
}
