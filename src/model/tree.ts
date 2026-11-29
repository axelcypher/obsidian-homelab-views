/**
 * `homelab-tree`: tree and structure views (folders, Vault paths, hierarchies, "who reads what").
 *
 * A block has optional YAML options, a line `---`, and the tree as an indented list:
 *
 *     title: Zielbild Vault-KV
 *     categories:
 *       server: { color: blau, label: "server/ – läuft auf Servern" }
 *     ---
 *     apps | ein KV
 *       server/ | Docker, k3s #server
 *         <app>/
 *           oauth | CLIENT_ID, CLIENT_SECRET @authentik !geteilt
 *       + windows/
 *
 * Per line: `[- |+ ]Name [| Beschreibung] [#kategorie] [@leser] [!badge]`. Indentation makes the
 * tree; `+` starts a branch collapsed; `#` sets the colour (inherited by the branch below), `@` adds
 * a reader badge, `!` a free badge; `@"…"`/`!"…"` for values with spaces; `\#`, `\@`, `\!` and `\|`
 * keep the character. Lines starting with `//` are comments.
 */
import { Issue, isObject, show, typeName } from "./check";

export const TREE_COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "gray"] as const;
export type TreeColor = (typeof TREE_COLORS)[number];

/** German colour names accepted next to the English ones. */
const COLOR_ALIASES: Record<string, TreeColor> = {
	rot: "red",
	gelb: "yellow",
	grün: "green",
	gruen: "green",
	türkis: "cyan",
	tuerkis: "cyan",
	blau: "blue",
	lila: "purple",
	violett: "purple",
	rosa: "pink",
	grau: "gray",
	grey: "gray",
};

export function treeColor(v: string): TreeColor | undefined {
	const k = v.trim().toLowerCase();
	if ((TREE_COLORS as readonly string[]).includes(k)) return k as TreeColor;
	return COLOR_ALIASES[k];
}

export interface TreeCategory {
	key: string;
	color?: TreeColor;
	label?: string;
	/** Lucide icon for nodes that name this category themselves. */
	icon?: string;
}

export interface TreeOptions {
	title?: string;
	/** Levels open at the start (1 = only the roots show their children); undefined = all open. */
	open?: number;
	/** Names in monospace (paths, keys). */
	mono: boolean;
	categories: TreeCategory[];
	/** Heading of the reader chips in the legend. */
	readers: string;
	legend: boolean;
}

export type InlineSeg = { kind: "text"; text: string } | { kind: "code"; text: string } | { kind: "link"; target: string; text: string };

export interface TreeNode {
	/** Position in the tree, e.g. "0.2.1" (stable while the block source is unchanged). */
	id: string;
	depth: number;
	/** 1-based line in the block source. */
	line: number;
	name: string;
	nameSegs: InlineSeg[];
	desc?: string;
	descSegs: InlineSeg[];
	/** Category named on this line. */
	category?: string;
	/** Effective colour: own category or inherited from the parent. */
	color?: TreeColor;
	icon?: string;
	readers: string[];
	badges: string[];
	/** Starts collapsed (`+` marker or below `open`). */
	collapsed: boolean;
	children: TreeNode[];
}

export interface ParsedTree {
	roots: TreeNode[];
	issues: Issue[];
	/** Reader → number of nodes, in order of first appearance. */
	readers: Map<string, number>;
	/** Categories actually used on a line. */
	usedCategories: Set<string>;
	count: number;
	depth: number;
}

export interface TreeSource {
	header: string | null;
	body: string;
	/** 1-based line of the block source where `body` starts. */
	bodyLine: number;
}

/** Splits the block into the YAML options and the tree at the first line `---` (a leading `---` opens the options). */
export function splitTreeSource(source: string): TreeSource {
	const lines = source.split(/\r?\n/);
	let start = 0;
	while (start < lines.length && !lines[start].trim()) start++;
	const isSep = (l: string) => /^-{3,}\s*$/.test(l);
	if (start < lines.length && isSep(lines[start])) {
		const end = lines.findIndex((l, i) => i > start && isSep(l));
		if (end > start) return { header: lines.slice(start + 1, end).join("\n"), body: lines.slice(end + 1).join("\n"), bodyLine: end + 2 };
		return { header: null, body: lines.slice(start + 1).join("\n"), bodyLine: start + 2 };
	}
	const sep = lines.findIndex(isSep);
	if (sep < 0) return { header: null, body: source, bodyLine: 1 };
	return { header: lines.slice(0, sep).join("\n"), body: lines.slice(sep + 1).join("\n"), bodyLine: sep + 2 };
}

const OPTION_KEYS = ["title", "open", "mono", "categories", "readers", "legend"];
const CATEGORY_KEYS = ["color", "label", "icon"];
const KEY_RE = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;
const ICON_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Options of a `homelab-tree` block (the YAML part above `---`). */
export function treeOptions(raw: unknown): { opts: TreeOptions; problems: string[] } {
	const problems: string[] = [];
	const opts: TreeOptions = { mono: false, categories: [], readers: "Wer liest mit", legend: true };
	if (raw === null || raw === undefined) return { opts, problems };
	if (!isObject(raw)) {
		problems.push("Optionen über der Zeile --- müssen YAML-Schlüssel sein, z. B. title: Vault-KV");
		return { opts, problems };
	}
	for (const k of Object.keys(raw)) if (!OPTION_KEYS.includes(k)) problems.push(`unbekannte Option „${k}“ (erlaubt: ${OPTION_KEYS.join(", ")})`);

	const text = (k: string): string | undefined => {
		const v = raw[k];
		if (v === undefined || v === null) return undefined;
		if (typeof v === "string" || typeof v === "number") return String(v);
		problems.push(`${k} muss Text sein, ist ${typeName(v)}`);
		return undefined;
	};
	const flag = (k: string, def: boolean): boolean => {
		const v = raw[k];
		if (v === undefined || v === null) return def;
		if (typeof v === "boolean") return v;
		problems.push(`${k} muss true oder false sein, ist ${show(v)}`);
		return def;
	};

	opts.title = text("title");
	opts.readers = text("readers") ?? opts.readers;
	opts.mono = flag("mono", false);
	opts.legend = flag("legend", true);

	const open = raw.open;
	if (open !== undefined && open !== null) {
		if (open === true || open === "all" || open === "alle") opts.open = undefined;
		else if (typeof open === "number" && Number.isInteger(open) && open >= 0) opts.open = open;
		else problems.push(`open muss eine ganze Zahl ≥ 0 (Ebenen) oder „alle“ sein, ist ${show(open)}`);
	}

	const cats = raw.categories;
	if (cats !== undefined && cats !== null) {
		if (!isObject(cats)) problems.push(`categories muss je Kategorie einen Schlüssel haben, z. B. server: blau; ist ${typeName(cats)}`);
		else {
			for (const [key, v] of Object.entries(cats)) {
				if (!KEY_RE.test(key)) {
					problems.push(`Kategorie „${key}“: Name nur aus Buchstaben, Ziffern, - und _`);
					continue;
				}
				const cat: TreeCategory = { key };
				if (typeof v === "string") {
					cat.color = treeColor(v);
					if (!cat.color) problems.push(`Kategorie „${key}“: unbekannte Farbe ${show(v)} (${colorList()})`);
				} else if (isObject(v)) {
					for (const k of Object.keys(v)) if (!CATEGORY_KEYS.includes(k)) problems.push(`Kategorie „${key}“: unbekannter Schlüssel „${k}“ (erlaubt: ${CATEGORY_KEYS.join(", ")})`);
					if (v.color !== undefined && v.color !== null) {
						cat.color = typeof v.color === "string" ? treeColor(v.color) : undefined;
						if (!cat.color) problems.push(`Kategorie „${key}“: unbekannte Farbe ${show(v.color)} (${colorList()})`);
					}
					if (v.label !== undefined && v.label !== null) {
						if (typeof v.label === "string" || typeof v.label === "number") cat.label = String(v.label);
						else problems.push(`Kategorie „${key}“: label muss Text sein`);
					}
					if (v.icon !== undefined && v.icon !== null) {
						if (typeof v.icon === "string" && ICON_RE.test(v.icon)) cat.icon = v.icon;
						else problems.push(`Kategorie „${key}“: icon muss ein Lucide-Name sein, z. B. database`);
					}
				} else if (v !== null) problems.push(`Kategorie „${key}“: Farbe oder { color, label, icon } erwartet, ist ${typeName(v)}`);
				opts.categories.push(cat);
			}
		}
	}
	return { opts, problems };
}

function colorList(): string {
	return "rot, orange, gelb, grün, türkis, blau, lila, pink, grau";
}

/** `text` with `code` spans and [[links]] / [[target|alias]]. */
export function parseInline(s: string): InlineSeg[] {
	const segs: InlineSeg[] = [];
	const re = /`([^`]+)`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
	let last = 0;
	let m: RegExpExecArray | null;
	while ((m = re.exec(s))) {
		if (m.index > last) segs.push({ kind: "text", text: s.slice(last, m.index) });
		if (m[1] !== undefined) segs.push({ kind: "code", text: m[1] });
		else {
			const target = m[2].trim();
			segs.push({ kind: "link", target, text: (m[3] ?? target.split("/").pop() ?? target).trim() });
		}
		last = re.lastIndex;
	}
	if (last < s.length) segs.push({ kind: "text", text: s.slice(last) });
	return segs;
}

export function plainText(segs: InlineSeg[]): string {
	return segs.map((s) => s.text).join("");
}

interface LineParts {
	name: string;
	desc?: string;
	categories: string[];
	readers: string[];
	badges: string[];
	/** `#word` that names no category or colour. */
	unknownTags: string[];
}

/**
 * Splits one tree line (without indentation and list marker) into name, description and tokens.
 * Tokens start after whitespace (or at the line start) and are ignored inside backticks.
 */
export function parseTreeLine(s: string, isCategory: (k: string) => boolean): LineParts {
	const out: LineParts = { name: "", categories: [], readers: [], badges: [], unknownTags: [] };
	let text = "";
	let inCode = false;
	let i = 0;
	while (i < s.length) {
		const c = s[i];
		if (!inCode && c === "[" && s[i + 1] === "[") {
			// [[target|alias]]: the "|" belongs to the link, as do # and @ inside it.
			const end = s.indexOf("]]", i + 2);
			if (end > i) {
				text += s.slice(i, end + 2).replace(/\\?\|/g, "\u0001");
				i = end + 2;
				continue;
			}
		}
		if (c === "\\" && i + 1 < s.length && "#@!|`\\".includes(s[i + 1]) && !inCode) {
			// Escaped token character: keep it, marked so that "|" no longer splits.
			text += s[i + 1] === "|" ? "\u0001" : s[i + 1];
			i += 2;
			continue;
		}
		if (c === "`") inCode = !inCode;
		const atStart = i === 0 || /\s/.test(s[i - 1]);
		if (!inCode && atStart && (c === "#" || c === "@" || c === "!")) {
			let j = i + 1;
			let value = "";
			if (s[j] === '"') {
				const end = s.indexOf('"', j + 1);
				if (end > j) {
					value = s.slice(j + 1, end);
					j = end + 1;
				}
			}
			if (!value) {
				while (j < s.length && !/\s/.test(s[j])) j++;
				value = s.slice(i + 1, j);
			}
			if (value && (j >= s.length || /\s/.test(s[j]))) {
				if (c === "@") {
					out.readers.push(value.trim());
					i = j;
					continue;
				}
				if (c === "!") {
					out.badges.push(value.trim());
					i = j;
					continue;
				}
				if (isCategory(value)) {
					out.categories.push(value);
					i = j;
					continue;
				}
				if (/^\p{L}[\p{L}\p{N}_-]*$/u.test(value)) out.unknownTags.push(value);
			}
		}
		text += c;
		i++;
	}
	// Name | description: the first unescaped "|" outside backticks.
	let split = -1;
	inCode = false;
	for (let k = 0; k < text.length; k++) {
		if (text[k] === "`") inCode = !inCode;
		else if (text[k] === "|" && !inCode) {
			split = k;
			break;
		}
	}
	const clean = (t: string) => t.replace(/\u0001/g, "|").replace(/\s+/g, " ").trim();
	if (split >= 0) {
		out.name = clean(text.slice(0, split));
		const desc = clean(text.slice(split + 1));
		if (desc) out.desc = desc;
	} else out.name = clean(text);
	return out;
}

function indentWidth(ws: string): number {
	let w = 0;
	for (const ch of ws) w += ch === "\t" ? 4 - (w % 4) : 1;
	return w;
}

/** Parses the tree part of a block. `firstLine` is the block line of the first body line (for messages). */
export function parseTree(body: string, opts: TreeOptions, firstLine = 1): ParsedTree {
	const issues: Issue[] = [];
	const readers = new Map<string, number>();
	const usedCategories = new Set<string>();
	const cats = new Map(opts.categories.map((c) => [c.key, c]));
	const isCategory = (k: string) => cats.has(k) || !!treeColor(k);
	const roots: TreeNode[] = [];
	// Stack of open ancestors with their indentation.
	const stack: { indent: number; node: TreeNode }[] = [];
	const indents = new Map<TreeNode, number>();
	let count = 0;
	let maxDepth = 0;

	body.split(/\r?\n/).forEach((raw, idx) => {
		const line = firstLine + idx;
		if (!raw.trim() || raw.trim().startsWith("//")) return;
		const m = /^([ \t]*)(?:([-*+])[ \t]+)?(.*)$/.exec(raw);
		if (!m) return;
		const indent = indentWidth(m[1]);
		const marker = m[2];
		const parts = parseTreeLine(m[3], isCategory);
		const field = `Zeile ${line}`;
		if (!parts.name) {
			issues.push({ field, message: "Name fehlt (vor | oder den #/@/!-Angaben)", severity: "error" });
			return;
		}
		for (const t of parts.unknownTags)
			issues.push({
				field,
				message: `#${t} ist keine Kategorie und keine Farbe${cats.size ? ` (Kategorien: ${[...cats.keys()].join(", ")})` : ""}; als Text gemeint: \\#${t}`,
				severity: "warning",
			});
		if (parts.categories.length > 1)
			issues.push({ field, message: `mehrere Kategorien (${parts.categories.map((c) => "#" + c).join(", ")}); es gilt die erste`, severity: "warning" });

		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		const parent = stack.length ? stack[stack.length - 1].node : undefined;
		const depth = stack.length;
		const siblings = parent ? parent.children : roots;
		const prev = siblings[siblings.length - 1];
		if (prev && indents.get(prev) !== indent)
			issues.push({
				field,
				message: `Einrückung (${indent}) passt nicht zur Zeile ${prev.line} auf derselben Ebene (${indents.get(prev)}); ${
					parent ? `die Zeile hängt unter „${parent.name}“ (Zeile ${parent.line})` : "die Zeile steht auf der obersten Ebene"
				}`,
				severity: "warning",
			});

		const catKey = parts.categories[0];
		const cat = catKey ? cats.get(catKey) : undefined;
		const color = catKey ? (cat ? cat.color : treeColor(catKey)) ?? parent?.color : parent?.color;
		if (catKey) usedCategories.add(catKey);
		const node: TreeNode = {
			id: parent ? `${parent.id}.${siblings.length}` : String(siblings.length),
			depth,
			line,
			name: parts.name,
			nameSegs: parseInline(parts.name),
			desc: parts.desc,
			descSegs: parts.desc ? parseInline(parts.desc) : [],
			category: catKey,
			color,
			icon: cat?.icon,
			readers: dedupe(parts.readers),
			badges: dedupe(parts.badges),
			collapsed: marker === "+" || (opts.open !== undefined && depth >= opts.open),
			children: [],
		};
		for (const r of node.readers) readers.set(r, (readers.get(r) ?? 0) + 1);
		siblings.push(node);
		indents.set(node, indent);
		stack.push({ indent, node });
		count++;
		maxDepth = Math.max(maxDepth, depth + 1);
	});
	return { roots, issues, readers, usedCategories, count, depth: maxDepth };
}

function dedupe(list: string[]): string[] {
	return [...new Set(list.filter((x) => x))];
}

/** All nodes in document order. */
export function walkTree(nodes: TreeNode[], visit: (n: TreeNode, ancestors: TreeNode[]) => void, ancestors: TreeNode[] = []): void {
	for (const n of nodes) {
		visit(n, ancestors);
		walkTree(n.children, visit, [...ancestors, n]);
	}
}
