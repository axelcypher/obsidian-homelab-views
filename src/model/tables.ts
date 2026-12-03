/**
 * Table cards: code blocks for the kinds of Markdown tables that recur in the homelab docs
 * (table of contents, key facts, schema fields, MCP tools, parts, versions, steps, comparisons,
 * decisions, problems, commands). They show the same content as the table, but as cards that
 * also read well on a phone.
 *
 *     ```homelab-toc
 *     title: VMs
 *     ---
 *     [[vm-docker-01]] | Docker-Host mit Komodo Core
 *     [[k3s-magi-01]], [[k3s-magi-02]] | Control Planes mit etcd !kritisch
 *     ```
 *
 * Every kind has optional YAML options above a line `---` and below one entry per line, the
 * cells separated by `|` like a table row without the outer pipes. A `|` inside `code`, inside
 * [[link|alias]] or written as `\|` does not split. Trailing `!badge` / `!"two words"` tokens
 * become badges of the entry. Indented lines belong to the entry above (sub-entries, parameters
 * of a tool). Lines starting with `//` are comments. `columns` names the cells; the first cell is
 * the title, the last the description, cells in between show as labelled values, and some
 * column names get their own look (Pflicht, Typ, Standard, Version, Neu, Status, Befehl …).
 */
import { Issue, isObject, show, typeName } from "./check";

export const TABLE_KINDS = ["toc", "facts", "fields", "tools", "parts", "versions", "steps", "compare", "decisions", "problems", "commands"] as const;
export type TableKind = (typeof TABLE_KINDS)[number];

/** Code block names, `homelab-<kind>`. */
export const TABLE_BLOCKS = TABLE_KINDS.map((k) => `homelab-${k}`);

export interface TableSpec {
	/** German name of the card (references, empty states). */
	name: string;
	/** Lucide icon of the card head. */
	icon: string;
	/** Default column names. */
	columns: string[];
	/** Cells an entry needs at least. */
	min: number;
	/** Whether indented lines are allowed: "same" = sub-entries with the same columns, a list = own columns. */
	children?: "same" | string[];
	/** Options beyond `title` and `columns`. */
	options: string[];
	/** Entry noun: [singular, plural]. */
	noun: [string, string];
}

export const TABLE_SPECS: Record<TableKind, TableSpec> = {
	toc: { name: "Inhaltsverzeichnis", icon: "list", columns: ["Notiz", "Beschreibung"], min: 1, children: "same", options: ["layout", "auto"], noun: ["Eintrag", "Einträge"] },
	facts: { name: "Eckdaten", icon: "info", columns: ["Eigenschaft", "Wert"], min: 2, options: ["layout"], noun: ["Angabe", "Angaben"] },
	fields: { name: "Felder und Optionen", icon: "list-tree", columns: ["Feld", "Pflicht", "Inhalt"], min: 1, children: "same", options: [], noun: ["Feld", "Felder"] },
	tools: {
		name: "MCP-Tools",
		icon: "wrench",
		columns: ["Tool", "Zugriff", "Beschreibung"],
		min: 2,
		children: ["Parameter", "Typ", "Pflicht", "Beschreibung"],
		options: ["prefix", "open"],
		noun: ["Tool", "Tools"],
	},
	parts: { name: "Aufbau", icon: "component", columns: ["Teil", "Wo", "Beschreibung"], min: 1, children: "same", options: ["layout"], noun: ["Teil", "Teile"] },
	versions: { name: "Komponenten und Versionen", icon: "package", columns: ["Komponente", "Version", "Verwaltet von", "Hinweis"], min: 2, options: [], noun: ["Komponente", "Komponenten"] },
	steps: { name: "Ablauf", icon: "list-ordered", columns: ["Schritt", "Inhalt"], min: 1, children: "same", options: ["start"], noun: ["Schritt", "Schritte"] },
	compare: { name: "Gegenüberstellung", icon: "columns-3", columns: [], min: 3, options: ["chosen"], noun: ["Merkmal", "Merkmale"] },
	decisions: { name: "Offene Entscheidungen", icon: "circle-help", columns: ["Frage", "Empfehlung", "Entscheidung"], min: 1, options: [], noun: ["Frage", "Fragen"] },
	problems: { name: "Probleme und Abhilfe", icon: "alert-triangle", columns: ["Problem", "Ursache", "Abhilfe"], min: 2, options: [], noun: ["Problem", "Probleme"] },
	commands: { name: "Befehle", icon: "terminal", columns: ["Befehl", "Wirkung"], min: 1, options: [], noun: ["Befehl", "Befehle"] },
};

/** `homelab-toc` → `toc`. */
export function tableKind(block: string): TableKind | undefined {
	const k = block.replace(/^homelab-/, "");
	return (TABLE_KINDS as readonly string[]).includes(k) ? (k as TableKind) : undefined;
}

// ---------------------------------------------------------------------------
// Inline Markdown of a cell

export type RichSeg =
	| { kind: "text"; text: string }
	| { kind: "code"; text: string }
	| { kind: "link"; target: string; sub?: string; text: string }
	| { kind: "url"; href: string; text: string }
	| { kind: "strong"; segs: RichSeg[] }
	| { kind: "em"; segs: RichSeg[] }
	| { kind: "br" };

const RICH_RE = /`([^`]+)`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)|\*\*(.+?)\*\*|(?<![\w*])\*(?!\s)([^*]+?)\*(?![\w*])|<br\s*\/?>/g;

/** `code`, [[note#heading|alias]], [text](https://…), **bold**, *italic* and <br>; everything else is text. */
export function parseRich(s: string): RichSeg[] {
	const segs: RichSeg[] = [];
	let last = 0;
	let m: RegExpExecArray | null;
	const re = new RegExp(RICH_RE.source, "g");
	while ((m = re.exec(s))) {
		if (m.index > last) segs.push({ kind: "text", text: s.slice(last, m.index) });
		if (m[1] !== undefined) segs.push({ kind: "code", text: m[1] });
		else if (m[2] !== undefined) {
			const full = m[2].trim();
			const hash = full.indexOf("#");
			const target = hash >= 0 ? full.slice(0, hash).trim() : full;
			const sub = hash >= 0 ? full.slice(hash + 1).trim() : undefined;
			const fallback = sub && !target ? sub : sub ? `${target.split("/").pop()} › ${sub}` : (target.split("/").pop() ?? target);
			segs.push({ kind: "link", target, ...(sub ? { sub } : {}), text: (m[3] ?? fallback).trim() });
		} else if (m[4] !== undefined) segs.push({ kind: "url", href: m[5], text: m[4] });
		else if (m[6] !== undefined) segs.push({ kind: "strong", segs: parseRich(m[6]) });
		else if (m[7] !== undefined) segs.push({ kind: "em", segs: parseRich(m[7]) });
		else segs.push({ kind: "br" });
		last = re.lastIndex;
	}
	if (last < s.length) segs.push({ kind: "text", text: s.slice(last) });
	return segs;
}

/** Plain text of segments (for search, titles, comparisons). */
export function richText(segs: RichSeg[]): string {
	return segs
		.map((s) => (s.kind === "strong" || s.kind === "em" ? richText(s.segs) : s.kind === "br" ? " " : s.text))
		.join("");
}

/** Links of a cell, in order. */
export function richLinks(segs: RichSeg[]): { target: string; sub?: string; text: string }[] {
	const out: { target: string; sub?: string; text: string }[] = [];
	for (const s of segs) {
		if (s.kind === "link") out.push(s);
		else if (s.kind === "strong" || s.kind === "em") out.push(...richLinks(s.segs));
	}
	return out;
}

// ---------------------------------------------------------------------------
// Lines and cells

/** Splits a row at `|`, except inside `code`, [[…]] and after a backslash; trims the cells. */
export function splitCells(line: string): string[] {
	const cells: string[] = [];
	let cur = "";
	let code = false;
	let link = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (ch === "\\" && line[i + 1] === "|") {
			cur += "|";
			i++;
			continue;
		}
		if (ch === "`") code = !code;
		else if (!code && ch === "[" && line[i + 1] === "[") {
			link++;
			cur += "[[";
			i++;
			continue;
		} else if (!code && link && ch === "]" && line[i + 1] === "]") {
			link--;
			cur += "]]";
			i++;
			continue;
		} else if (ch === "|" && !code && !link) {
			cells.push(cur.trim());
			cur = "";
			continue;
		}
		cur += ch;
	}
	cells.push(cur.trim());
	// Tolerate table-style outer pipes: "| a | b |"
	if (cells.length > 1 && cells[0] === "" && /^\s*\|/.test(line)) cells.shift();
	if (cells.length > 1 && cells[cells.length - 1] === "" && /\|\s*$/.test(line) && !/\\\|\s*$/.test(line)) cells.pop();
	return cells;
}

/** Removes trailing `!badge` / `!"two words"` tokens (outside code) from the last cell. */
export function takeBadges(cell: string): { text: string; badges: string[] } {
	const badges: string[] = [];
	let text = cell;
	for (;;) {
		const m = /(^|\s)!(?:"([^"]+)"|([^\s!"`|]+))\s*$/.exec(text);
		if (!m) break;
		// Not inside an open code span
		const before = text.slice(0, m.index + m[1].length);
		if ((before.match(/`/g) ?? []).length % 2) break;
		badges.unshift((m[2] ?? m[3]).trim());
		text = before.trimEnd();
	}
	return { text, badges };
}

export interface TableCell {
	raw: string;
	segs: RichSeg[];
	/** Empty, `-` or `–`. */
	empty: boolean;
}

export interface TableRow {
	/** 1-based line in the block source. */
	line: number;
	depth: number;
	cells: TableCell[];
	badges: string[];
	children: TableRow[];
}

export interface TableOptions {
	title?: string;
	columns: string[];
	/** Columns set in the block (not the defaults). */
	ownColumns: boolean;
	layout: "kacheln" | "liste";
	/** toc: platform, type and status from the frontmatter of the linked note. */
	auto: boolean;
	/** tools: prefix shown faint before the tool names. */
	prefix?: string;
	/** tools: parameters open from the start. */
	open: boolean;
	/** steps: number of the first step. */
	start: number;
	/** compare: name of the chosen column. */
	chosen?: string;
}

export interface ParsedTable {
	kind: TableKind;
	rows: TableRow[];
	issues: Issue[];
	/** Entries on the top level. */
	count: number;
}

function cell(raw: string): TableCell {
	return { raw, segs: parseRich(raw), empty: raw === "" || raw === "-" || raw === "–" };
}

/** Options of a table card (the YAML part above `---`). */
export function tableOptions(kind: TableKind, raw: unknown): { opts: TableOptions; problems: string[] } {
	const spec = TABLE_SPECS[kind];
	const problems: string[] = [];
	const opts: TableOptions = {
		columns: [...spec.columns],
		ownColumns: false,
		layout: kind === "toc" || kind === "parts" ? "kacheln" : "liste",
		auto: true,
		open: false,
		start: 1,
	};
	const allowed = ["title", "columns", ...spec.options];
	if (raw === null || raw === undefined) {
		if (kind === "compare") problems.push("columns fehlt: erst das Merkmal, dann je Spalte, was verglichen wird, z. B. columns: [Merkmal, Docker, k3s]");
		return { opts, problems };
	}
	if (!isObject(raw)) {
		problems.push("Optionen über der Zeile --- müssen YAML-Schlüssel sein, z. B. title: VMs");
		return { opts, problems };
	}
	for (const k of Object.keys(raw)) if (!allowed.includes(k)) problems.push(`unbekannte Option „${k}“ (erlaubt: ${allowed.join(", ")})`);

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
	const cols = raw.columns;
	if (cols !== undefined && cols !== null) {
		const list = typeof cols === "string" ? cols.split("|").map((c) => c.trim()) : cols;
		if (!Array.isArray(list) || list.some((c) => typeof c !== "string" && typeof c !== "number")) problems.push(`columns muss eine Liste von Spaltennamen sein, z. B. [Notiz, Rolle]; ist ${typeName(cols)}`);
		else if (list.length < Math.max(spec.min, 1)) problems.push(`columns braucht mindestens ${spec.min} Spalten, hat ${list.length}`);
		else {
			opts.columns = list.map((c) => String(c).trim());
			opts.ownColumns = true;
		}
	}
	if (kind === "compare" && !opts.ownColumns && !problems.some((p) => p.startsWith("columns")))
		problems.push("columns fehlt: erst das Merkmal, dann je Spalte, was verglichen wird, z. B. columns: [Merkmal, Docker, k3s]");

	if (spec.options.includes("layout")) {
		const l = text("layout");
		if (l !== undefined) {
			const v = l.toLowerCase();
			if (v === "kacheln" || v === "tiles") opts.layout = "kacheln";
			else if (v === "liste" || v === "list") opts.layout = "liste";
			else problems.push(`layout muss kacheln oder liste sein, ist ${show(l)}`);
		}
	}
	if (spec.options.includes("auto")) opts.auto = flag("auto", true);
	if (spec.options.includes("open")) opts.open = flag("open", false);
	if (spec.options.includes("prefix")) opts.prefix = text("prefix");
	if (spec.options.includes("start")) {
		const s = raw.start;
		if (s !== undefined && s !== null) {
			if (typeof s === "number" && Number.isInteger(s) && s >= 0) opts.start = s;
			else problems.push(`start muss eine ganze Zahl ≥ 0 sein, ist ${show(s)}`);
		}
	}
	if (spec.options.includes("chosen")) {
		opts.chosen = text("chosen");
		if (opts.chosen && opts.ownColumns && !opts.columns.slice(1).includes(opts.chosen))
			problems.push(`chosen „${opts.chosen}“ ist keine der Spalten (${opts.columns.slice(1).join(", ")})`);
	}
	return { opts, problems };
}

/** Indentation width: a tab counts as four spaces. */
function indentOf(line: string): number {
	let n = 0;
	for (const ch of line) {
		if (ch === " ") n++;
		else if (ch === "\t") n += 4;
		else break;
	}
	return n;
}

/** Entries of a table card. `bodyLine` is the 1-based line of the block where `body` starts. */
export function parseTable(kind: TableKind, body: string, opts: TableOptions, bodyLine = 1): ParsedTable {
	const spec = TABLE_SPECS[kind];
	const issues: Issue[] = [];
	const rows: TableRow[] = [];
	const stack: { indent: number; row: TableRow }[] = [];
	const lines = body.split(/\r?\n/);
	const err = (line: number, message: string, severity: "error" | "warning" = "error") => issues.push({ field: `Zeile ${line}`, message, severity });

	lines.forEach((text, i) => {
		const line = bodyLine + i;
		if (!text.trim() || text.trim().startsWith("//")) return;
		// A separator row copied from a Markdown table
		if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(text)) return;
		const indent = indentOf(text);
		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		const parent = stack.length ? stack[stack.length - 1].row : undefined;
		const depth = stack.length;

		const parts = splitCells(text.trim());
		const { text: lastText, badges } = takeBadges(parts[parts.length - 1]);
		parts[parts.length - 1] = lastText;
		const row: TableRow = { line, depth, cells: parts.map(cell), badges, children: [] };

		const columns = parent && Array.isArray(spec.children) ? spec.children : opts.columns;
		if (parent && !spec.children) {
			err(line, `eingerückt, aber ${spec.name} kennt keine Unterpunkte; Einrückung entfernen`);
		}
		if (parent && Array.isArray(spec.children) && depth > 1) err(line, "zu tief eingerückt: Parameter gehören direkt unter ihr Tool");
		const min = parent && Array.isArray(spec.children) ? 1 : spec.min;
		if (row.cells.length > columns.length && columns.length)
			err(line, `${row.cells.length} Zellen, erwartet höchstens ${columns.length} (${columns.join(" | ")})${opts.ownColumns || parent ? "" : "; weitere Spalten mit columns benennen"}`);
		if (row.cells.filter((c) => !c.empty).length === 0) err(line, "leere Zeile ohne Inhalt");
		else if (row.cells.length < min) err(line, `${row.cells.length} ${row.cells.length === 1 ? "Zelle" : "Zellen"}, erwartet mindestens ${min} (${columns.slice(0, Math.max(min, 1)).join(" | ")})`);
		if (row.cells[0]?.empty && kind !== "compare") err(line, `erste Zelle (${columns[0] ?? "Titel"}) ist leer`);

		if (kind === "tools" && !parent && row.cells[1] && !row.cells[1].empty && !accessOf(row.cells[1].raw).known)
			err(line, `Zugriff ${show(row.cells[1].raw)} unbekannt (read, write, destructive bzw. lesend, schreibend, destruktiv)`, "warning");

		if (parent) parent.children.push(row);
		else rows.push(row);
		stack.push({ indent, row });
	});
	return { kind, rows, issues, count: rows.length };
}

// ---------------------------------------------------------------------------
// Column roles

export type ColumnRole =
	| "required"
	| "type"
	| "default"
	| "version"
	| "latest"
	| "managed"
	| "status"
	| "note"
	| "cause"
	| "fix"
	| "command"
	| "decision"
	| "recommendation"
	| "location"
	| "access"
	| "plain";

const ROLE_PATTERNS: [ColumnRole, RegExp][] = [
	["required", /^(pflicht|required|pflichtfeld|muss)\b/i],
	["type", /^(typ|type|datentyp)$/i],
	["default", /^(standard|default|vorgabe|voreinstellung)\b/i],
	["latest", /^(neu|neueste|ziel|soll|verfügbar|latest|new)\b/i],
	["version", /^(version|läuft|installiert|ist-stand|aktuell|running)\b/i],
	["managed", /(verwaltet|installiert über|woher|managed)/i],
	["status", /^(status|stufe|zustand|state)$/i],
	["note", /^(hinweise?|was beachten|bemerkung|anmerkung|notes?)$/i],
	["cause", /^(ursache|wirkung|folge|grund|cause)\b/i],
	["fix", /^(abhilfe|gegenmittel|lösung|maßnahme|weiter|fix)\b/i],
	["command", /(befehl|command|aufruf|kommando)/i],
	["decision", /^(entscheidung|beschluss|decision)\b/i],
	["recommendation", /^(empfehlung|vorschlag|recommendation)\b/i],
	["location", /^(wo|ort|läuft auf|where)\b/i],
	["access", /^(zugriff|access|rechte)$/i],
];

/** Role of a column by its name; `plain` when the name means nothing special. */
export function columnRole(name: string): ColumnRole {
	for (const [role, re] of ROLE_PATTERNS) if (re.test(name.trim())) return role;
	return "plain";
}

/** ja/yes/true → true, nein/no/false → false, else undefined. */
export function yesNo(v: string): boolean | undefined {
	const k = v.trim().toLowerCase();
	if (["ja", "yes", "true", "pflicht", "x", "✓", "✔"].includes(k)) return true;
	if (["nein", "no", "false", "optional", "-", "–", ""].includes(k)) return false;
	return undefined;
}

export type Access = "read" | "write" | "destructive";

/** MCP access text → kinds ("write und destructive" → write + destructive). */
export function accessOf(v: string): { kinds: Access[]; known: boolean } {
	const k = v.toLowerCase();
	const kinds: Access[] = [];
	if (/\b(read|lesend|lesen|ro)\b/.test(k)) kinds.push("read");
	if (/\b(write|schreibend|schreiben|rw)\b/.test(k)) kinds.push("write");
	if (/\b(destructive|destruktiv|löschend)\b/.test(k)) kinds.push("destructive");
	return { kinds, known: kinds.length > 0 };
}

/** Status meaning of a badge or status text, for its colour. */
export function statusTone(v: string): "done" | "open" | "active" | "blocked" | "planned" | "danger" | undefined {
	const k = v.trim().toLowerCase();
	if (/^(erledigt|done|fertig|umgesetzt|aktiv|läuft seit|ok|grün|gewählt|entschieden)\b/.test(k)) return "done";
	if (/^(offen|open|todo|ausstehend)\b/.test(k)) return "open";
	if (/^(läuft|in arbeit|running|laufend|jetzt)\b/.test(k)) return "active";
	if (/^(blockiert|wartet|blocked|warten|freigabe)\b/.test(k)) return "blocked";
	if (/^(geplant|planned|plan|später|nur plan)\b/.test(k)) return "planned";
	if (/^(kritisch|dringend|gefahr|critical|eol|rot|verworfen|abgelehnt|obsolet)\b/.test(k)) return "danger";
	return undefined;
}

/** Semantic version found in a text: "v1.21.3", "Chart 39.0.9", "2.15". */
export function versionOf(v: string): number[] | undefined {
	const m = /(?:^|[^\d.])v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(v);
	if (!m) return undefined;
	return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}

/** patch, minor, major between two version texts; undefined when not comparable or not newer. */
export function updateKind(current: string, latest: string): "none" | "patch" | "minor" | "major" | undefined {
	const a = versionOf(current);
	const b = versionOf(latest);
	if (!a || !b) return undefined;
	if (b[0] !== a[0]) return b[0] > a[0] ? "major" : undefined;
	if (b[1] !== a[1]) return b[1] > a[1] ? "minor" : undefined;
	if (b[2] !== a[2]) return b[2] > a[2] ? "patch" : undefined;
	return "none";
}

/** "Tobias 01.12.: beides" → who, date and the rest. */
export function decisionParts(v: string): { who?: string; date?: string; text: string } {
	const m = /^(?:\*\*)?([A-ZÄÖÜ][\p{L}-]+)\s+(\d{1,2}\.\d{1,2}\.(?:\d{2,4})?)(?:\*\*)?\s*[:,–-]\s*/u.exec(v.trim());
	if (!m) return { text: v.trim() };
	return { who: m[1], date: m[2], text: v.trim().slice(m[0].length) };
}

/** Whether a decision cell means "not decided yet". */
export function isOpenDecision(v: string): boolean {
	const k = v.trim().toLowerCase();
	return k === "" || k === "-" || k === "–" || k === "?" || /^(offen|open|steht aus|ausstehend)\b/.test(k);
}
