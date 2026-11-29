/**
 * `homelab-flow`: flows and networks with cross-links (data flows, request paths, topologies).
 *
 * A block has optional YAML options, a line `---`, then node lines and connection lines:
 *
 *     title: Zigbee und MQTT
 *     categories:
 *       dev:    { color: orange, label: "Geräte", icon: cpu }
 *       broker: { color: grau, label: "Broker", icon: radio-tower }
 *     ---
 *     SLZB-MR3U | 10.3.0.4 | Wandschrank #dev
 *     Mosquitto | 10.2.0.3:1883 #broker
 *     OPNsense | Gruppe: eingerückte Knoten darunter liegen im Kasten
 *       wg1 WGpantheon | subnet pantheon
 *
 *     SLZB-MR3U -> Zigbee2MQTT -> Mosquitto
 *     Tasmota & HASS.Agent -> Mosquitto | nur lesen
 *     Gatus ..> Caddy | Health-Check
 *
 * Node line: `Name [| Beschreibung [| weitere Zeile]] [#kategorie] [@leser] [!badge]`, the same
 * tokens as `homelab-tree`. Lines indented below a node make it a group (a box around them).
 * Connection line: names joined by `->` (solid), `..>` (dashed), `<->` / `<..>` (both ways),
 * `&` for several names on one side, `| Beschriftung` for the label and `#kategorie` for the colour.
 * Names used only in connections become plain nodes. Lines starting with `//` are comments.
 */
import type { Issue } from "./check";
import { isObject } from "./check";
import type { InlineSeg, TreeCategory, TreeColor } from "./tree";
import { parseInline, parseTreeLine, treeColor, treeOptions } from "./tree";

export type FlowDirection = "auto" | "right" | "down";

export interface FlowOptions {
	title?: string;
	/** `auto`: left to right while it fits, otherwise top to bottom. */
	direction: FlowDirection;
	/** Node names in monospace. */
	mono: boolean;
	categories: TreeCategory[];
	legend: boolean;
	/** Legend text for dashed connections ("gestrichelt: …"); false hides the entry. */
	dashed: string | false;
}

export interface FlowNode {
	/** Stable id within the block ("n0", "n1", …), in order of first appearance. */
	id: string;
	name: string;
	nameSegs: InlineSeg[];
	/** Description lines (`|` separates them). */
	desc: InlineSeg[][];
	category?: string;
	/** Own category colour or the colour of the enclosing group. */
	color?: TreeColor;
	icon?: string;
	readers: string[];
	badges: string[];
	/** Enclosing group (node id). */
	parent?: string;
	/** Member nodes when this node is a group. */
	children: string[];
	/** 1-based line in the block source where the node is declared (or first used). */
	line: number;
	declared: boolean;
}

export interface FlowEdge {
	id: string;
	from: string;
	to: string;
	dashed: boolean;
	/** Arrow heads on both ends. */
	both: boolean;
	label?: string;
	labelSegs: InlineSeg[];
	category?: string;
	color?: TreeColor;
	line: number;
}

export interface ParsedFlow {
	nodes: FlowNode[];
	edges: FlowEdge[];
	issues: Issue[];
	usedCategories: Set<string>;
	/** Number of groups among the nodes. */
	groups: number;
}

const OPTION_KEYS = ["title", "direction", "mono", "categories", "legend", "dashed"];
const DIRECTIONS: Record<string, FlowDirection> = {
	auto: "auto",
	right: "right",
	rechts: "right",
	lr: "right",
	down: "down",
	unten: "down",
	runter: "down",
	td: "down",
	tb: "down",
};

/** What dashed connections mean unless the block says otherwise (option `dashed`). */
export const DEFAULT_DASHED = "gelegentlich oder optional";

/** Options of a `homelab-flow` block (the YAML part above `---`). */
export function flowOptions(raw: unknown): { opts: FlowOptions; problems: string[] } {
	const opts: FlowOptions = { direction: "auto", mono: false, categories: [], legend: true, dashed: DEFAULT_DASHED };
	if (raw === null || raw === undefined) return { opts, problems: [] };
	if (!isObject(raw)) return { opts, problems: ["Optionen über der Zeile --- müssen YAML-Schlüssel sein, z. B. title: Datenfluss"] };
	const problems: string[] = [];
	for (const k of Object.keys(raw)) if (!OPTION_KEYS.includes(k)) problems.push(`unbekannte Option „${k}“ (erlaubt: ${OPTION_KEYS.join(", ")})`);
	// Title, mono, categories and legend work exactly as in homelab-tree.
	const shared: Record<string, unknown> = {};
	for (const k of ["title", "mono", "categories", "legend"]) if (k in raw) shared[k] = raw[k];
	const t = treeOptions(shared);
	problems.push(...t.problems);
	opts.title = t.opts.title;
	opts.mono = t.opts.mono;
	opts.categories = t.opts.categories;
	opts.legend = t.opts.legend;
	const d = raw.direction;
	if (d !== undefined && d !== null) {
		const v = typeof d === "string" ? DIRECTIONS[d.trim().toLowerCase()] : undefined;
		if (v) opts.direction = v;
		else problems.push(`direction muss auto, right (rechts) oder down (unten) sein, ist ${JSON.stringify(d)}`);
	}
	const dl = raw.dashed;
	if (dl === false) opts.dashed = false;
	else if (typeof dl === "string" && dl.trim()) opts.dashed = dl.trim();
	else if (dl !== undefined && dl !== null) problems.push(`dashed muss ein Text (Bedeutung gestrichelter Verbindungen) oder false sein, ist ${JSON.stringify(dl)}`);
	return { opts, problems };
}

interface Arrow {
	dashed: boolean;
	both: boolean;
}

const ARROWS: Record<string, Arrow> = {
	"->": { dashed: false, both: false },
	"-->": { dashed: false, both: false },
	"→": { dashed: false, both: false },
	"..>": { dashed: true, both: false },
	"-.->": { dashed: true, both: false },
	"<->": { dashed: false, both: true },
	"<-->": { dashed: false, both: true },
	"↔": { dashed: false, both: true },
	"<..>": { dashed: true, both: true },
};

/**
 * Splits a connection chain at its arrows (` -> `, ` ..> `, ` <-> `, ` <..> `, outside backticks;
 * `-->`, `-.->`, `<-->`, `→` and `↔` are accepted as well).
 * Returns null when the text has no arrow.
 */
export function splitChain(s: string): { parts: string[]; arrows: Arrow[] } | null {
	const parts: string[] = [];
	const arrows: Arrow[] = [];
	let inCode = false;
	let start = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === "`") inCode = !inCode;
		// An arrow stands between spaces, or at the very start (then the left side is empty: an error later).
		if (inCode || (i > 0 && !/\s/.test(c))) continue;
		const m = (i === 0 ? /^(<\.\.>|<-->|<->|-\.->|\.\.>|-->|->|→|↔)(?=\s|$)/ : /^\s+(<\.\.>|<-->|<->|-\.->|\.\.>|-->|->|→|↔)(?=\s|$)/).exec(s.slice(i));
		if (!m) continue;
		parts.push(s.slice(start, i));
		arrows.push(ARROWS[m[1]]);
		i += m[0].length - 1;
		start = i + 1;
	}
	if (!arrows.length) return null;
	parts.push(s.slice(start));
	return { parts, arrows };
}

/** Names on one side of an arrow: `A & B & C`. */
function sideNames(s: string): string[] {
	return s
		.split(/\s+&\s+/)
		.map((x) => x.replace(/\s+/g, " ").trim())
		.filter((x) => x);
}

function indentWidth(ws: string): number {
	let w = 0;
	for (const ch of ws) w += ch === "\t" ? 4 - (w % 4) : 1;
	return w;
}

/** Description lines: further ` | ` separate lines (an escaped `\|` stays in the line). */
function descLines(desc: string | undefined): InlineSeg[][] {
	if (!desc) return [];
	return desc
		.split(/\s\|\s/)
		.map((l) => l.trim())
		.filter((l) => l)
		.map((l) => parseInline(l));
}

export function parseFlow(body: string, opts: FlowOptions, firstLine = 1): ParsedFlow {
	const issues: Issue[] = [];
	const usedCategories = new Set<string>();
	const cats = new Map(opts.categories.map((c) => [c.key, c]));
	const isCategory = (k: string) => cats.has(k) || !!treeColor(k);
	const nodes: FlowNode[] = [];
	const byName = new Map<string, FlowNode>();
	const edges: FlowEdge[] = [];
	// Open groups with their indentation (node lines only; connection lines don't touch it).
	const stack: { indent: number; node: FlowNode }[] = [];

	const catOf = (key: string | undefined) => (key ? cats.get(key) : undefined);
	const colorOf = (key: string | undefined): TreeColor | undefined => (key ? (cats.get(key)?.color ?? treeColor(key)) : undefined);
	const tagWarnings = (field: string, unknown: string[], categories: string[]) => {
		for (const t of unknown)
			issues.push({
				field,
				message: `#${t} ist keine Kategorie und keine Farbe${cats.size ? ` (Kategorien: ${[...cats.keys()].join(", ")})` : ""}; ignoriert (als Text: \\#${t})`,
				severity: "warning",
			});
		if (categories.length > 1)
			issues.push({ field, message: `mehrere Kategorien (${categories.map((c) => "#" + c).join(", ")}); es gilt die erste`, severity: "warning" });
	};
	const getNode = (name: string, line: number): FlowNode => {
		let n = byName.get(name);
		if (!n) {
			n = { id: `n${nodes.length}`, name, nameSegs: parseInline(name), desc: [], readers: [], badges: [], children: [], line, declared: false };
			nodes.push(n);
			byName.set(name, n);
		}
		return n;
	};

	const lines = body.split(/\r?\n/);
	lines.forEach((raw, idx) => {
		const line = firstLine + idx;
		const trimmed = raw.trim();
		if (!trimmed || trimmed.startsWith("//")) return;
		const field = `Zeile ${line}`;
		const m = /^([ \t]*)(?:[-*][ \t]+)?(.*)$/.exec(raw)!;
		// Tag-shaped words are taken out of the text even when unknown: names are identities here,
		// so "A #typo" must stay node A (with a warning) instead of becoming a second node.
		const tagLike = (k: string) => isCategory(k) || /^\p{L}[\p{L}\p{N}_-]*$/u.test(k);
		const parts = parseTreeLine(m[2], tagLike);
		parts.unknownTags = parts.categories.filter((k) => !isCategory(k));
		parts.categories = parts.categories.filter(isCategory);
		const chain = splitChain(parts.name);

		if (chain) {
			// Connection line
			tagWarnings(field, parts.unknownTags, parts.categories);
			if (parts.readers.length || parts.badges.length)
				issues.push({ field, message: "@leser und !badge gehören an Knoten, nicht an Verbindungen; ignoriert", severity: "warning" });
			const sides = chain.parts.map(sideNames);
			const empty = sides.findIndex((s) => !s.length);
			if (empty >= 0) {
				issues.push({ field, message: `Verbindung ohne Namen ${empty === 0 ? "vor dem ersten" : empty === sides.length - 1 ? "nach dem letzten" : "zwischen zwei"} Pfeil${empty === 0 || empty === sides.length - 1 ? "" : "en"}`, severity: "error" });
				return;
			}
			const catKey = parts.categories[0];
			if (catKey) usedCategories.add(catKey);
			for (let i = 0; i < chain.arrows.length; i++)
				for (const a of sides[i])
					for (const b of sides[i + 1]) {
						const from = getNode(a, line);
						const to = getNode(b, line);
						if (from === to) {
							issues.push({ field, message: `„${a}“ zeigt auf sich selbst; ignoriert`, severity: "warning" });
							continue;
						}
						edges.push({
							id: `e${edges.length}`,
							from: from.id,
							to: to.id,
							dashed: chain.arrows[i].dashed,
							both: chain.arrows[i].both,
							label: parts.desc,
							labelSegs: parts.desc ? parseInline(parts.desc) : [],
							category: catKey,
							color: colorOf(catKey),
							line,
						});
					}
			return;
		}

		// Node line
		if (!parts.name) {
			issues.push({ field, message: "Name fehlt (vor | oder den #/@/!-Angaben)", severity: "error" });
			return;
		}
		tagWarnings(field, parts.unknownTags, parts.categories);
		const indent = indentWidth(m[1]);
		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		const parent = stack.length ? stack[stack.length - 1].node : undefined;

		const existing = byName.get(parts.name);
		if (existing?.declared) {
			issues.push({ field, message: `„${parts.name}“ steht schon in Zeile ${existing.line}; diese Zeile wird ignoriert`, severity: "warning" });
			return;
		}
		const n = existing ?? getNode(parts.name, line);
		n.declared = true;
		n.line = line;
		n.desc = descLines(parts.desc);
		n.category = parts.categories[0];
		n.icon = catOf(n.category)?.icon;
		n.readers = [...new Set(parts.readers.filter((x) => x))];
		n.badges = [...new Set(parts.badges.filter((x) => x))];
		if (n.category) usedCategories.add(n.category);
		if (parent) {
			if (isAncestor(n, parent, byId(nodes))) {
				issues.push({ field, message: `„${n.name}“ kann nicht in sich selbst liegen`, severity: "error" });
			} else {
				n.parent = parent.id;
				parent.children.push(n.id);
			}
		}
		stack.push({ indent, node: n });
	});

	// Colours: own category, else inherited from the enclosing group.
	const ids = byId(nodes);
	for (const n of nodes) n.color = colorOf(n.category) ?? inheritedColor(n, ids, colorOf);

	// A node counts as connected when a connection touches it, a group around it (`A -> Gruppe`)
	// or, for a group, one of its members. Only the outermost unconnected node is reported.
	const touched = new Set(edges.flatMap((e) => [e.from, e.to]));
	const connected = (n: FlowNode): boolean => {
		for (let a: FlowNode | undefined = n, guard = 0; a && guard < nodes.length; a = a.parent ? ids.get(a.parent) : undefined, guard++)
			if (touched.has(a.id)) return true;
		return [...touched].some((t) => t !== n.id && isAncestor(n, ids.get(t)!, ids));
	};
	for (const n of nodes) {
		if (!n.declared || connected(n)) continue;
		const parent = n.parent ? ids.get(n.parent) : undefined;
		if (parent && !connected(parent)) continue;
		issues.push({ field: `Zeile ${n.line}`, message: `„${n.name}“ hat keine Verbindung (Tippfehler im Namen einer Verbindung?)`, severity: "warning" });
	}
	for (const e of edges) {
		const a = ids.get(e.from)!;
		const b = ids.get(e.to)!;
		const [group, member] = isAncestor(a, b, ids) ? [a, b] : isAncestor(b, a, ids) ? [b, a] : [];
		if (group && member)
			issues.push({ field: `Zeile ${e.line}`, message: `Verbindung zwischen der Gruppe „${group.name}“ und „${member.name}“, das in ihr liegt; bitte von außen an einen Knoten der Gruppe anschließen`, severity: "error" });
	}

	// Issues in line order (the checks after the loop would otherwise come last).
	const lineOf = (i: Issue) => Number(/\d+/.exec(i.field)?.[0] ?? 0);
	issues.sort((a, b) => lineOf(a) - lineOf(b));
	return { nodes, edges, issues, usedCategories, groups: nodes.filter((n) => n.children.length).length };
}

function byId(nodes: FlowNode[]): Map<string, FlowNode> {
	return new Map(nodes.map((n) => [n.id, n]));
}

/** True when `group` is `n` itself or one of the groups enclosing `n`. */
function isAncestor(group: FlowNode, n: FlowNode, ids: Map<string, FlowNode>): boolean {
	let cur: FlowNode | undefined = n;
	const seen = new Set<string>();
	while (cur && !seen.has(cur.id)) {
		if (cur.id === group.id) return true;
		seen.add(cur.id);
		cur = cur.parent ? ids.get(cur.parent) : undefined;
	}
	return false;
}

function inheritedColor(n: FlowNode, ids: Map<string, FlowNode>, colorOf: (k: string | undefined) => TreeColor | undefined): TreeColor | undefined {
	let cur = n.parent ? ids.get(n.parent) : undefined;
	while (cur) {
		const c = colorOf(cur.category);
		if (c) return c;
		cur = cur.parent ? ids.get(cur.parent) : undefined;
	}
	return undefined;
}
