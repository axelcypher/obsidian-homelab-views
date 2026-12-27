/**
 * Doku-Navigation, shared module: identical in obsidian-homelab-views and obsidian-work-cards
 * (src/nav/). Change it in one repo, copy it to the other.
 *
 * Every `_nav.md` in the vault is one navigation set: the folder that holds it is the set's
 * folder, its headings are sections, its (nested) Markdown list is the tree. Items link to notes
 * with wikilinks or Markdown links; items without a link are groups. No Obsidian imports here.
 */

export const NAV_FILE = "_nav.md";

export type NavLink =
	/** A note: `target` as written (without `#…`), `subpath` = `#Heading` or `#^block` or "". */
	| { kind: "note"; target: string; subpath: string }
	| { kind: "url"; url: string };

export interface NavItem {
	label: string;
	link?: NavLink;
	/** Text after the link (`[[Note]] – what it is`), shown as tooltip. */
	desc?: string;
	children: NavItem[];
	/** 1-based line in the `_nav.md`. */
	line: number;
	/** Stable key for the open/closed state (section and label path). */
	key: string;
}

export interface NavSection {
	/** Heading text; null for items before the first heading or after `---`. */
	title: string | null;
	items: NavItem[];
	line: number;
	key: string;
}

export interface NavIssue {
	line: number;
	message: string;
}

export interface NavSet {
	/** Path of the `_nav.md`. */
	path: string;
	/** Folder that holds it ("" = vault root). */
	folder: string;
	title: string;
	icon: string | null;
	order: number | null;
	/** `readonly: true`: the notes of the set open in reading view only. */
	readonly: boolean;
	sections: NavSection[];
	issues: NavIssue[];
}

/** Frontmatter keys: canonical English names, German names accepted as well. */
const FM_KEYS: Record<string, "title" | "icon" | "order" | "readonly"> = {
	title: "title",
	titel: "title",
	icon: "icon",
	symbol: "icon",
	order: "order",
	reihenfolge: "order",
	readonly: "readonly",
	"nur-lesen": "readonly",
};
const YES = new Set(["true", "ja", "yes"]);
const NO = new Set(["false", "nein", "no", ""]);
/** Obsidian's own properties, ignored without a warning. */
const FM_IGNORED = new Set(["tags", "tag", "aliases", "alias", "cssclasses", "cssclass", "publish", "stand", "agent"]);

export function isNavPath(path: string): boolean {
	return path === NAV_FILE || path.endsWith("/" + NAV_FILE);
}

export function navFolder(path: string): string {
	const i = path.lastIndexOf("/");
	return i < 0 ? "" : path.slice(0, i);
}

function folderName(folder: string): string {
	return folder === "" ? "Vault" : folder.slice(folder.lastIndexOf("/") + 1);
}

/** A frontmatter value without its quotes and without a comment behind it (`1   # lower first`). */
function plainValue(v: string): string {
	const quoted = /^\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)')\s*(?:\s#.*)?$/.exec(v);
	if (quoted) return quoted[1]?.replace(/\\(["\\])/g, "$1") ?? quoted[2].replace(/''/g, "'");
	return v.replace(/(^|\s)#.*$/, "").trim();
}

/** Width of leading whitespace, a tab counts as 4. */
function indentOf(s: string): number {
	let n = 0;
	for (const ch of s) {
		if (ch === " ") n++;
		else if (ch === "\t") n += 4 - (n % 4);
		else break;
	}
	return n;
}

const WIKILINK = /!?\[\[([^\]]*?)\]\]/;
/** The target may stand in `<…>` or hold pairs of brackets (`Plan%20(alt).md`). */
const MDLINK = /!?\[([^\]]*)\]\((<[^>]*>(?:\s+"[^"]*")?|(?:[^()]|\([^()]*\))*|[^)]*)\)/;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Display text of a note link as Obsidian shows it: alias, else basename (and › heading). */
function linkText(target: string, subpath: string): string {
	const base = target.replace(/\.md$/i, "").split("/").pop() ?? target;
	const sub = subpath.replace(/^#\^?/, "").split("#").filter(Boolean).join(" › ");
	if (!base) return sub;
	return sub ? `${base} › ${sub}` : base;
}

function splitSubpath(raw: string): { target: string; subpath: string } {
	const i = raw.indexOf("#");
	return i < 0 ? { target: raw.trim(), subpath: "" } : { target: raw.slice(0, i).trim(), subpath: raw.slice(i).trim() };
}

/** Strips simple Markdown emphasis and code marks from a label. */
function plain(s: string): string {
	return s
		.replace(/(\*\*|__)(.+?)\1/g, "$2")
		.replace(/(^|\s)\*(\S(?:.*?\S)?)\*(?=\s|$)/g, "$1$2")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
}

interface ParsedText {
	label: string;
	link?: NavLink;
	desc?: string;
	problem?: string;
}

/** Splits the text of one list item into label, link and description. */
export function parseItemText(text: string): ParsedText {
	let s = text.trim().replace(/^\[[ xX]\]\s+/, "");
	let link: NavLink | undefined;
	let problem: string | undefined;
	let linkLabel = "";
	let start = -1;
	let end = -1;
	const wl = WIKILINK.exec(s);
	const ml = MDLINK.exec(s);
	if (wl && (!ml || wl.index <= ml.index)) {
		const inner = wl[1];
		const bar = inner.indexOf("|");
		const raw = bar < 0 ? inner : inner.slice(0, bar);
		const alias = bar < 0 ? "" : inner.slice(bar + 1).trim();
		const { target, subpath } = splitSubpath(raw);
		if (!target) problem = subpath ? `Link „[[${inner}]]“ zeigt nur auf eine Stelle dieser Datei` : "leerer Link [[]]";
		else link = { kind: "note", target, subpath };
		linkLabel = alias || linkText(target, subpath);
		start = wl.index;
		end = wl.index + wl[0].length;
	} else if (ml) {
		const shown = ml[1].trim();
		let dest = ml[2].trim();
		dest = dest.replace(/\s+"[^"]*"$/, "");
		if (dest.startsWith("<") && dest.endsWith(">")) dest = dest.slice(1, -1);
		if (URL_SCHEME.test(dest)) link = { kind: "url", url: dest };
		else {
			let decoded = dest;
			try {
				decoded = decodeURI(dest);
			} catch {
				// keep as written
			}
			const { target, subpath } = splitSubpath(decoded);
			if (!target) problem = `Link „${dest}“ ohne Notiz`;
			else link = { kind: "note", target, subpath };
			if (!shown && target) linkLabel = linkText(target, subpath);
		}
		linkLabel = shown || linkLabel || dest;
		start = ml.index;
		end = ml.index + ml[0].length;
	}
	if (start < 0) return { label: plain(s) };
	const before = s.slice(0, start).trim();
	const after = s.slice(end).trim();
	// "[[Note]] – what it is": the link names the item, the rest describes it.
	const sep = /^(?:[–—:]|-(?=\s))\s*/.exec(after);
	if (!before && sep) {
		const desc = plain(after.slice(sep[0].length));
		return { label: plain(linkLabel), link, desc: desc || undefined, problem };
	}
	s = `${before} ${linkLabel} ${after}`;
	// Further links in the text show their display text.
	s = s.replace(new RegExp(WIKILINK.source, "g"), (_m, inner: string) => {
		const bar = inner.indexOf("|");
		if (bar >= 0) return inner.slice(bar + 1);
		const { target, subpath } = splitSubpath(inner);
		return linkText(target, subpath);
	});
	s = s.replace(new RegExp(MDLINK.source, "g"), (_m, shown: string) => shown);
	return { label: plain(s), link, problem };
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST = /^(\s*)(?:[-*+]|\d{1,9}[.)])(?:\s+(.*))?$/;
const RULE = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const FENCE = /^\s*(`{3,}|~{3,})/;

/** Parses the text of one `_nav.md`. */
export function parseNav(text: string, path: string): NavSet {
	const folder = navFolder(path);
	const lines = text.split(/\r?\n/);
	const issues: NavIssue[] = [];
	let title: string | null = null;
	let icon: string | null = null;
	let order: number | null = null;
	let readonly = false;
	let i = 0;

	// Frontmatter: simple `key: value` lines; list continuations and nested values are skipped.
	if (lines[0]?.trim() === "---") {
		let end = -1;
		for (let j = 1; j < lines.length; j++)
			if (lines[j].trim() === "---" || lines[j].trim() === "...") {
				end = j;
				break;
			}
		if (end < 0) issues.push({ line: 1, message: "Frontmatter ohne schließendes ---" });
		else {
			for (let j = 1; j < end; j++) {
				const line = lines[j];
				if (!line.trim() || /^\s/.test(line) || line.trim().startsWith("#")) continue;
				const m = /^([^:]+):(.*)$/.exec(line);
				if (!m) {
					issues.push({ line: j + 1, message: `Frontmatter-Zeile nicht lesbar: „${line.trim()}“` });
					continue;
				}
				const key = m[1].trim();
				const lower = key.toLowerCase();
				const value = plainValue(m[2]);
				const known = FM_KEYS[lower];
				if (!known) {
					if (!FM_IGNORED.has(lower)) issues.push({ line: j + 1, message: `unbekannte Angabe „${key}“ (bekannt: title, icon, order, readonly)` });
					continue;
				}
				if (known === "title") title = value || null;
				else if (known === "icon") icon = value || null;
				else if (known === "readonly") {
					readonly = YES.has(value.toLowerCase());
					if (!readonly && !NO.has(value.toLowerCase())) issues.push({ line: j + 1, message: `${key} muss true oder false sein, nicht „${value}“` });
				} else if (value) {
					const n = Number(value);
					if (Number.isFinite(n)) order = n;
					else issues.push({ line: j + 1, message: `order muss eine Zahl sein, nicht „${value}“` });
				}
			}
			i = end + 1;
		}
	}

	const sections: NavSection[] = [];
	let section: NavSection | null = null;
	const newSection = (t: string | null, line: number): NavSection => {
		const s: NavSection = { title: t, items: [], line, key: `s${sections.length}` };
		sections.push(s);
		return s;
	};
	// Open list items with their indentation; the list is a tree by indentation.
	let stack: { indent: number; item: NavItem }[] = [];
	let fence: string | null = null;
	let inComment = false;
	let sawH1 = false;
	const used = new Map<string, number>();
	const keyFor = (parentKey: string, label: string): string => {
		const base = `${parentKey}/${label}`;
		const n = (used.get(base) ?? 0) + 1;
		used.set(base, n);
		return n === 1 ? base : `${base}~${n}`;
	};

	for (; i < lines.length; i++) {
		const line = lines[i];
		const no = i + 1;
		const f = FENCE.exec(line);
		if (fence) {
			if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
			continue;
		}
		if (f) {
			fence = f[1];
			continue;
		}
		// Obsidian comments %% … %% and HTML comments, also over several lines.
		let rest = line;
		if (inComment) {
			const close = rest.search(/%%|-->/);
			if (close < 0) continue;
			inComment = false;
			rest = rest.slice(close + (rest.startsWith("%%", close) ? 2 : 3));
		}
		rest = rest.replace(/%%.*?%%/g, "").replace(/<!--.*?-->/g, "");
		const open = rest.search(/%%|<!--/);
		if (open >= 0) {
			inComment = true;
			rest = rest.slice(0, open);
		}
		if (!rest.trim()) continue;

		if (RULE.test(rest)) {
			section = newSection(null, no);
			stack = [];
			continue;
		}
		const h = HEADING.exec(rest);
		if (h) {
			const text = plain(parseItemText(h[2]).label);
			// The first H1 names the file (and the set, if the frontmatter has no title); it is no section.
			if (h[1].length === 1 && !sawH1) {
				if (!title) title = text;
				sawH1 = true;
			} else section = newSection(text, no);
			stack = [];
			continue;
		}
		const l = LIST.exec(rest);
		if (!l) continue; // Paragraphs are notes for the reader of the file.
		const indent = indentOf(l[1]);
		const parsed = parseItemText(l[2] ?? "");
		if (parsed.problem) issues.push({ line: no, message: parsed.problem });
		if (!parsed.label && !parsed.link) {
			if (!parsed.problem) issues.push({ line: no, message: "Listenpunkt ohne Text" });
			continue;
		}
		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		const parent = stack[stack.length - 1]?.item;
		if (!section) section = newSection(null, no);
		const item: NavItem = {
			label: parsed.label,
			link: parsed.link,
			desc: parsed.desc,
			children: [],
			line: no,
			key: keyFor(parent ? parent.key : section.key, parsed.label),
		};
		(parent ? parent.children : section.items).push(item);
		stack.push({ indent, item });
	}

	const kept = sections.filter((s) => s.items.length || s.title);
	return { path, folder, title: title || folderName(folder), icon, order, readonly, sections: kept, issues };
}

/** Sets in display order: `order` first (lower first, without order last), then by title. */
export function sortSets(sets: NavSet[]): NavSet[] {
	return [...sets].sort((a, b) => {
		const oa = a.order ?? Number.POSITIVE_INFINITY;
		const ob = b.order ?? Number.POSITIVE_INFINITY;
		if (oa !== ob) return oa - ob;
		return a.title.localeCompare(b.title, "de") || a.path.localeCompare(b.path);
	});
}

/** The set whose folder holds `notePath` most closely (nearest `_nav.md` above the note). */
export function setForPath<T extends Pick<NavSet, "folder">>(sets: T[], notePath: string): T | undefined {
	let best: T | undefined;
	for (const s of sets) {
		const inside = s.folder === "" || notePath.startsWith(s.folder + "/");
		if (inside && (!best || s.folder.length > best.folder.length)) best = s;
	}
	return best;
}

/**
 * Whether the note at `notePath` opens in reading view only: its set (nearest `_nav.md` above it)
 * says `readonly`. The `_nav.md` itself stays editable, so that the setting can be taken back.
 */
export function isReadOnlyPath(sets: Pick<NavSet, "folder" | "readonly">[], notePath: string): boolean {
	return !isNavPath(notePath) && setForPath(sets, notePath)?.readonly === true;
}

/** Every item with its ancestors, depth first. */
export function walkItems(set: NavSet, fn: (item: NavItem, ancestors: NavItem[], section: NavSection) => void): void {
	const visit = (items: NavItem[], anc: NavItem[], s: NavSection) => {
		for (const it of items) {
			fn(it, anc, s);
			visit(it.children, [...anc, it], s);
		}
	};
	for (const s of set.sections) visit(s.items, [], s);
}

/** Number of items with a note link (for summaries). */
export function countLinks(set: NavSet): number {
	let n = 0;
	walkItems(set, (it) => {
		if (it.link?.kind === "note") n++;
	});
	return n;
}
