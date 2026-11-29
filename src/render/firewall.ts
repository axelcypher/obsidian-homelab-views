/**
 * `homelab-firewall`: a block with rule lines shows its rules as a table at its place in the note;
 * a block without rule lines collects the rules of all notes (filter chips, search, groups by
 * evaluation stage, interface or note) and lists their problems.
 */
import { HomelabIndex, NoteRef, noteRef } from "../model/index";
import { FwCollection, FwEndpoint, FwEntry, FwOperand, FwOptions, FwRule, FwStage, fwNames, fwPortText, fwStage } from "../model/firewall";
import { clear, el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { emptyState, icon, issueMarker, issuesView, problemsSection } from "./common";
import { plural } from "./labels";
import { Column, TableGroup, sortableTable } from "./table";

const STAGE_LABEL: Record<FwStage, string> = { nat: "Port-Forward", floating: "Floating", group: "Gruppe", interface: "Interface" };
const STAGE_ORDER: Record<FwStage, number> = { nat: 0, floating: 1, group: 2, interface: 3 };
const ACTION_LABEL: Record<string, string> = { pass: "PASS", block: "BLOCK", reject: "REJECT", nat: "NAT" };

interface Row {
	rule: FwRule;
	stage: FwStage;
	note?: NoteRef;
	heading?: string;
	noteLine?: number;
	key: string;
}

// ---------------------------------------------------------------------------
// Addresses: what network-flow knows about an address, network or net alias

interface Known {
	name: string;
	note: NoteRef;
	/** network of a subnet, for the tooltip */
	network?: string;
}

function knownAddresses(index: HomelabIndex): { byIp: Map<string, Known>; bySubnet: Map<string, Known>; byNetwork: Map<string, Known> } {
	const byIp = new Map<string, Known>();
	const bySubnet = new Map<string, Known>();
	const byNetwork = new Map<string, Known>();
	for (const e of index.network) {
		const r = e.res;
		if (!r.name) continue;
		if (r.kind === "subnet") {
			const k = { name: r.name, note: e.note, network: r.network };
			bySubnet.set(r.name.toLowerCase(), k);
			if (r.network) byNetwork.set(r.network, k);
			continue;
		}
		for (const a of r.addresses ?? []) if (a.ip && !byIp.has(a.ip)) byIp.set(a.ip, { name: r.name, note: e.note });
		for (const lb of r.lbIps ?? []) if (lb.ip && !byIp.has(lb.ip)) byIp.set(lb.ip, { name: `${r.name} (LB)`, note: e.note });
	}
	return { byIp, bySubnet, byNetwork };
}

type Lookup = ReturnType<typeof knownAddresses>;

/** Subnet behind `net_<name>` or an interface name like `LANfluorite` / `WGneon`. */
function subnetOf(op: FwOperand, look: Lookup): Known | undefined {
	if (op.kind === "alias") {
		const m = /^net_(.+)$/i.exec(op.text);
		return m ? look.bySubnet.get(m[1].toLowerCase()) : undefined;
	}
	if (op.kind === "ifnet") {
		const m = /^(?:LAN|WLAN|WG|VPN)(.+)$/.exec(op.text);
		return m ? look.bySubnet.get(m[1].toLowerCase()) : undefined;
	}
	if (op.kind === "cidr") return look.byNetwork.get(op.text);
	return undefined;
}

/** Address part `a,b:443` in monospace plus what network-flow knows about each operand. */
function endpointView(parent: HTMLElement, e: FwEndpoint | undefined, look: Lookup, env: RenderEnv): void {
	const box = el(parent, "span", "hv-fw-ep");
	if (!e) return void el(box, "span", { cls: "hv-faint", text: "–" });
	if (e.not) el(box, "span", { cls: "hv-fw-not", text: "nicht", title: "alles außer" });
	const code = el(box, "span", "hv-fw-addr");
	const hints: (() => void)[] = [];
	e.items.forEach((op, i) => {
		if (i) el(code, "span", { cls: "hv-sep", text: "," });
		if (op.kind === "any") return void el(code, "span", { cls: "hv-mono hv-faint", text: "any" });
		if (op.kind === "self") {
			const b = el(code, "span", { cls: "hv-badge hv-fw-self", title: "Die Firewall selbst (This Firewall)" });
			icon(b, env, "shield", "hv-icon hv-icon-xs");
			txt(b, "Firewall");
			return;
		}
		const name = el(code, "span", { cls: `hv-mono hv-fw-op is-${op.kind}`, text: op.text });
		const net = subnetOf(op, look);
		if (op.kind === "ifnet") name.title = `Netz des Interfaces ${op.text}${net ? ` · ${net.network ?? net.name}` : ""}`;
		else if (op.kind === "ifaddr") name.title = `Adresse des Interfaces ${op.text.replace(/-IP$/, "")}`;
		else if (net) name.title = `${net.name}${net.network ? ` · ${net.network}` : ""}`;
		if (op.kind === "ip") {
			const k = look.byIp.get(op.text);
			if (k) hints.push(() => env.link(box, k.note, k.name, "hv-fw-known"));
			else {
				name.classList.add("is-unknown");
				name.title = "Adresse steht in keinem network-flow-Eintrag";
			}
		}
		if (op.kind === "cidr" && net) hints.push(() => void el(box, "span", { cls: "hv-fw-hint", text: net.name }));
		if (op.kind === "ifnet") hints.push(() => void el(box, "span", { cls: "hv-fw-hint", text: "Netz" }));
	});
	if (e.ports.length) {
		el(code, "span", { cls: "hv-sep", text: ":" });
		e.ports.forEach((p, i) => {
			if (i) el(code, "span", { cls: "hv-sep", text: "," });
			el(code, "span", { cls: `hv-mono hv-fw-port is-${p.kind}`, text: fwPortText(p), title: p.kind === "service" ? p.text : p.kind === "alias" ? "Port-Alias" : undefined });
		});
	}
	for (const h of hints) h();
}

/** Quelle above, → Ziel below, then the gateway of a policy-routing rule. */
function routeView(parent: HTMLElement, r: FwRule, look: Lookup, env: RenderEnv): void {
	const box = el(parent, "div", "hv-fw-route");
	endpointView(el(box, "div", "hv-fw-src"), r.source, look, env);
	const dst = el(box, "div", "hv-fw-dst");
	el(dst, "span", { cls: "hv-fw-arrow", text: "→", attr: { "aria-label": "nach" } });
	endpointView(dst, r.destination, look, env);
	if (r.redirect) {
		const rdr = el(box, "div", { cls: "hv-fw-dst hv-fw-rdr", title: "Port-Forward: weiter an" });
		el(rdr, "span", { cls: "hv-fw-arrow", text: "⇒", attr: { "aria-label": "weiter an" } });
		endpointView(rdr, r.redirect, look, env);
	}
	if (r.gateway) {
		const via = el(box, "div", { cls: "hv-fw-via", title: "Policy-Routing über dieses Gateway" });
		txt(via, "über ");
		el(via, "span", { cls: "hv-mono", text: r.gateway });
	}
}

function interfacesView(parent: HTMLElement, r: FwRule): void {
	const box = el(parent, "div", "hv-fw-ifaces");
	if (r.allInterfaces) {
		el(box, "span", { cls: "hv-chip", text: "alle", title: "Floating-Regel ohne Interface" });
		return;
	}
	const max = 3;
	r.interfaces.slice(0, r.interfaces.length > max + 1 ? max : undefined).forEach((i) => el(box, "span", { cls: "hv-chip", text: i }));
	if (r.interfaces.length > max + 1) el(box, "span", { cls: "hv-chip is-more", text: `+${r.interfaces.length - max}`, title: r.interfaces.join(", ") });
}

function actionView(parent: HTMLElement, r: FwRule): void {
	const box = el(parent, "div", "hv-fw-action");
	el(box, "span", { cls: `hv-badge hv-fw-act is-${r.action ?? "unknown"}`, text: r.action ? ACTION_LABEL[r.action] : "?" });
	el(box, "span", { cls: "hv-mono hv-fw-proto", text: protoText(r) });
	if (r.disabled) el(box, "span", { cls: "hv-badge hv-fw-off", text: "aus", title: "Regel ist abgeschaltet" });
	if (r.log) el(box, "span", { cls: "hv-badge hv-fw-flag", text: "Log", title: "Treffer werden protokolliert" });
	if (r.reflection) el(box, "span", { cls: "hv-badge hv-fw-flag", text: "Reflexion", title: "NAT-Reflexion an" });
}

function protoText(r: FwRule): string {
	const p = (r.protocol ?? "?").toUpperCase();
	return r.ip === "v46" ? `${p} · v4+v6` : r.ip === "v6" ? `${p} · v6` : p;
}

function purposeView(parent: HTMLElement, r: FwRule): void {
	const box = el(parent, "div", "hv-fw-purpose");
	if (r.purpose) el(box, "span", { cls: "hv-fw-tag hv-mono", text: r.purpose });
	if (r.note) el(box, "span", { cls: "hv-fw-note", text: r.note });
}

function headingRef(row: Row): NoteRef | undefined {
	if (!row.note) return undefined;
	return row.heading ? { path: `${row.note.path}#${row.heading}`, name: row.note.name } : row.note;
}

/** Interface rules sort by interface (WAN first); floating and group rules only by sequence. */
function ifaceSortKey(r: FwRule, stage: FwStage): string {
	if (stage !== "interface") return "-";
	const first = r.interfaces[0] ?? "-";
	return first === "WAN" ? " WAN" : first.toLowerCase();
}

function columns(look: Lookup, env: RenderEnv, show: { iface: boolean; note: boolean }): Column<Row>[] {
	const cols: Column<Row>[] = [
		{
			key: "seq",
			label: "Seq",
			cls: "hv-fw-col-seq",
			render: (td, r) => {
				el(td, "span", { cls: "hv-mono hv-num", text: r.rule.seq === undefined ? "?" : String(r.rule.seq) });
				issueMarker(td, r.rule.issues, `Zeile ${r.rule.line}`, env);
			},
			sort: (r) => [STAGE_ORDER[r.stage], ifaceSortKey(r.rule, r.stage), r.rule.seq ?? 1e9],
		},
	];
	if (show.iface)
		cols.push({
			key: "iface",
			label: "Interface",
			cls: "hv-fw-col-iface",
			render: (td, r) => interfacesView(td, r.rule),
			sort: (r) => [STAGE_ORDER[r.stage], ifaceSortKey(r.rule, r.stage), r.rule.seq ?? 1e9],
		});
	cols.push(
		{ key: "action", label: "Aktion", cls: "hv-fw-col-action", render: (td, r) => actionView(td, r.rule), sort: (r) => [r.rule.action ?? "-", r.rule.protocol ?? "-", r.rule.seq ?? 1e9] },
		{
			key: "route",
			label: "Quelle → Ziel",
			cls: "hv-fw-col-route",
			render: (td, r) => routeView(td, r.rule, look, env),
			sort: (r) => [r.rule.destination?.items[0]?.text.toLowerCase() ?? "-", r.rule.source?.items[0]?.text.toLowerCase() ?? "-"],
		},
		{ key: "purpose", label: "Zweck", cls: "hv-fw-col-purpose", render: (td, r) => purposeView(td, r.rule), sort: (r) => [(r.rule.purpose ?? "").toLowerCase()] },
	);
	if (show.note)
		cols.push({
			key: "note",
			label: "Notiz",
			cls: "hv-fw-col-note",
			render: (td, r) => {
				const target = headingRef(r);
				if (!target) return;
				const box = el(td, "div", "hv-fw-where");
				env.link(box, target, r.note?.name);
				if (r.heading) el(box, "span", { cls: "hv-fw-hint", text: r.heading });
			},
			sort: (r) => [r.note?.name.toLowerCase() ?? "", r.noteLine ?? 0],
		});
	return cols;
}

function counts(rows: Row[]): string {
	const off = rows.filter((r) => r.rule.disabled).length;
	return [plural(rows.length, "Regel", "Regeln"), off ? `${off} aus` : ""].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// Block with rule lines: the rules of this place

export function renderFirewallBlock(
	parent: HTMLElement,
	rules: FwRule[],
	blockIssues: { field: string; message: string; severity: "error" | "warning" }[],
	index: HomelabIndex,
	env: RenderEnv,
	opts: FwOptions,
	state: ViewState,
): void {
	const root = el(parent, "div", "hv-root hv-view hv-fw-view is-block");
	const look = knownAddresses(index);
	const rows: Row[] = rules.map((rule, i) => ({ rule, stage: fwStage(rule, opts.groups), key: String(i) }));
	const ifaceSets = new Set(rows.map((r) => (r.rule.allInterfaces ? "*" : r.rule.interfaces.join(","))));
	const single = ifaceSets.size === 1 && !rows[0]?.rule.allInterfaces && rows[0]?.rule.interfaces.length === 1 ? rows[0].rule.interfaces[0] : undefined;

	const head = el(root, "div", "hv-fw-head");
	icon(head, env, "shield", "hv-icon hv-fw-head-icon");
	el(head, "span", { cls: "hv-fw-title", text: opts.title ?? "Firewall-Regeln" });
	const meta = el(head, "span", "hv-toolbar-meta");
	meta.textContent = [counts(rows), single ? `auf ${single}` : ""].filter(Boolean).join(" · ");

	if (rows.length) {
		const shown = opts.disabled ? rows : rows.filter((r) => !r.rule.disabled);
		sortableTable(root, shown, columns(look, env, { iface: !single, note: false }), state, "fwSort", {
			initial: { key: "seq", dir: 1 },
			rowClass: (r) => (r.rule.disabled ? "is-disabled" : ""),
			tableClass: "hv-fw-table",
		});
	}
	const all = [...blockIssues, ...rules.flatMap((r) => r.issues)];
	issuesView(root, all, "", env);
}

// ---------------------------------------------------------------------------
// Block without rule lines: all rules (or those touching an alias)

type Dim = "action" | "state" | "stage" | "iface";
const DIMS: { dim: Dim; label: string }[] = [
	{ dim: "action", label: "Aktion" },
	{ dim: "state", label: "Zustand" },
	{ dim: "stage", label: "Stufe" },
	{ dim: "iface", label: "Interface" },
];
type Filter = Partial<Record<Dim, string[]>>;

function keysOf(r: Row, dim: Dim): string[] {
	switch (dim) {
		case "action":
			return [r.rule.action ?? "?"];
		case "state":
			return [r.rule.disabled ? "aus" : "aktiv"];
		case "stage":
			return [r.stage];
		case "iface":
			return r.rule.allInterfaces ? ["*"] : r.rule.interfaces;
	}
}

function keyLabel(dim: Dim, key: string): string {
	if (dim === "action") return ACTION_LABEL[key] ?? key;
	if (dim === "stage") return STAGE_LABEL[key as FwStage] ?? key;
	if (dim === "iface" && key === "*") return "alle (ohne Interface)";
	return key;
}

function matches(r: Row, filter: Filter, q: string): boolean {
	for (const { dim } of DIMS) {
		const sel = filter[dim];
		if (sel?.length && !keysOf(r, dim).some((k) => sel.includes(k))) return false;
	}
	if (!q) return true;
	const hay = [r.rule.raw, r.note?.name ?? "", r.heading ?? "", r.rule.note ?? ""].join(" ").toLowerCase();
	return q.split(/\s+/).every((w) => hay.includes(w));
}

function groupsOf(opts: FwOptions, rows: Row[]): { list: TableGroup[]; of: (r: Row) => string[] } | undefined {
	if (opts.group === "none") return undefined;
	if (opts.group === "note") {
		const names = [...new Set(rows.map((r) => r.note?.path ?? ""))].sort((a, b) => noteRef(a).name.localeCompare(noteRef(b).name));
		return { list: names.map((p) => ({ key: p, label: noteRef(p).name })), of: (r) => [r.note?.path ?? ""] };
	}
	const ifaces = [...new Set(rows.flatMap((r) => (r.rule.allInterfaces ? ["*"] : r.rule.interfaces)))].sort((a, b) => {
		const w = (x: string) => (x === "*" ? 0 : x === "WAN" ? 1 : 2);
		return w(a) - w(b) || a.localeCompare(b);
	});
	if (opts.group === "interface")
		return {
			list: ifaces.map((i) => ({ key: i, label: i === "*" ? "Alle Interfaces (Floating ohne Interface)" : i })),
			of: (r) => (r.rule.allInterfaces ? ["*"] : r.rule.interfaces),
		};
	// stage: Floating, then the groups, then each interface
	const list: TableGroup[] = [
		{ key: "nat", label: "Port-Forwards (NAT)", cls: "is-nat" },
		{ key: "floating", label: "Floating", cls: "is-floating" },
	];
	for (const g of opts.groups) list.push({ key: `group:${g}`, label: `${g} (Gruppe)`, cls: "is-group" });
	for (const i of ifaces) if (i !== "*" && !opts.groups.includes(i) && rows.some((r) => r.stage === "interface" && r.rule.interfaces[0] === i)) list.push({ key: `iface:${i}`, label: i });
	return {
		list,
		of: (r) => (r.stage === "nat" || r.stage === "floating" ? [r.stage] : r.stage === "group" ? [`group:${r.rule.interfaces[0]}`] : [`iface:${r.rule.interfaces[0]}`]),
	};
}

export function renderFirewallView(parent: HTMLElement, collection: FwCollection | undefined, index: HomelabIndex, env: RenderEnv, opts: FwOptions, state: ViewState): void {
	const root = el(parent, "div", "hv-root hv-view hv-fw-view is-collection");
	if (!collection) return void emptyState(root, "Firewall-Regeln werden gelesen …");
	const look = knownAddresses(index);
	const touches = opts.touches?.map((t) => t.toLowerCase());
	let rows: Row[] = collection.entries.map((e: FwEntry) => ({
		rule: e.rule,
		stage: fwStage(e.rule, opts.groups),
		note: noteRef(e.path),
		heading: e.heading,
		noteLine: e.noteLine,
		key: e.key,
	}));
	if (opts.path) rows = rows.filter((r) => r.note && (r.note.path === opts.path || r.note.path.startsWith(opts.path + "/")));
	if (opts.interface) rows = rows.filter((r) => r.rule.allInterfaces || r.rule.interfaces.some((i) => opts.interface?.includes(i)));
	if (opts.action) rows = rows.filter((r) => r.rule.action && opts.action?.includes(r.rule.action));
	if (touches) rows = rows.filter((r) => fwNames(r.rule).some((n) => touches.includes(n)));
	if (!opts.disabled) rows = rows.filter((r) => !r.rule.disabled);

	if (opts.title) {
		const head = el(root, "div", "hv-fw-head");
		icon(head, env, "shield", "hv-icon hv-fw-head-icon");
		el(head, "span", { cls: "hv-fw-title", text: opts.title });
	}
	if (!rows.length) {
		emptyState(root, touches ? `Keine Regel nennt ${opts.touches?.join(", ")}.` : "Keine Firewall-Regeln gefunden (Codeblöcke homelab-firewall mit Regelzeilen).");
		problemsList(root, collection, env);
		return;
	}

	const filter = ((state.fwFilter as Filter | undefined) ?? {}) as Filter;
	state.fwFilter = filter;
	const query = () => ((state.fwQuery as string | undefined) ?? "").trim().toLowerCase();

	const bar = el(root, "div", "hv-ha-toolbar hv-fw-toolbar");
	const chipEls = new Map<string, HTMLElement>();
	const syncChips = () => {
		for (const [k, b] of chipEls) {
			const [dim, key] = k.split("\u0000") as [Dim, string];
			b.setAttribute("aria-pressed", String(!!filter[dim]?.includes(key)));
		}
		reset.hidden = !Object.values(filter).some((v) => v?.length) && !query();
	};
	const filters = el(bar, "div", "hv-ha-filters");
	for (const { dim, label } of DIMS) {
		const keys = [...new Set(rows.flatMap((r) => keysOf(r, dim)))];
		if (keys.length < 2) continue;
		if (dim === "stage") keys.sort((a, b) => STAGE_ORDER[a as FwStage] - STAGE_ORDER[b as FwStage]);
		else if (dim === "iface") keys.sort((a, b) => (a === "*" ? -1 : b === "*" ? 1 : a === "WAN" ? -1 : b === "WAN" ? 1 : a.localeCompare(b)));
		else keys.sort();
		const line = el(filters, "div", { cls: "hv-ha-filter-row", attr: { role: "group", "aria-label": `Nach ${label} filtern` } });
		el(line, "span", { cls: "hv-ha-filter-label", text: label });
		const chips = el(line, "div", "hv-filter");
		for (const key of keys) {
			const b = el(chips, "button", { cls: `hv-filter-chip${dim === "action" ? ` hv-fw-act-chip is-${key}` : ""}`, attr: { type: "button", "aria-pressed": "false" } });
			el(b, "span", { text: keyLabel(dim, key) });
			el(b, "span", { cls: "hv-filter-count", text: String(rows.filter((r) => keysOf(r, dim).includes(key)).length) });
			chipEls.set(`${dim}\u0000${key}`, b);
			b.addEventListener("click", () => {
				const sel = filter[dim] ?? [];
				filter[dim] = sel.includes(key) ? sel.filter((k) => k !== key) : [...sel, key];
				syncChips();
				draw();
			});
		}
	}
	if (!filters.childElementCount) filters.remove();
	const searchLine = el(bar, "div", "hv-ha-search-line");
	const input = el(searchLine, "input", { cls: "hv-ha-search", attr: { type: "search", placeholder: "Alias, Adresse, Zweck oder Notiz suchen …", "aria-label": "Suchen" } });
	input.value = (state.fwQuery as string | undefined) ?? "";
	input.addEventListener("input", () => {
		state.fwQuery = input.value;
		syncChips();
		draw();
	});
	const reset = el(searchLine, "button", { cls: "hv-ha-reset", text: "Filter zurücksetzen", attr: { type: "button" } });
	reset.addEventListener("click", () => {
		for (const { dim } of DIMS) delete filter[dim];
		state.fwQuery = "";
		input.value = "";
		syncChips();
		draw();
	});
	const meta = el(searchLine, "span", "hv-toolbar-meta");
	syncChips();

	const notes = new Set(rows.map((r) => r.note?.path)).size;
	const body = el(root, "div", "hv-view-body");
	const draw = () => {
		clear(body);
		const q = query();
		const shown = rows.filter((r) => matches(r, filter, q));
		meta.textContent = [
			shown.length === rows.length ? counts(rows) : `${shown.length} von ${plural(rows.length, "Regel", "Regeln")}`,
			plural(notes, "Notiz", "Notizen"),
		].join(" · ");
		if (!shown.length) return void emptyState(body, "Keine Regel passt zu den Filtern.");
		sortableTable(body, shown, columns(look, env, { iface: opts.group !== "interface", note: true }), state, "fwSort", {
			initial: { key: "seq", dir: 1 },
			rowClass: (r) => (r.rule.disabled ? "is-disabled" : ""),
			tableClass: "hv-fw-table",
			groups: groupsOf(opts, shown),
		});
		problemsList(body, collection, env, touches ? new Set(shown.map((r) => r.key)) : undefined);
	};
	draw();
}

function problemsList(parent: HTMLElement, c: FwCollection, env: RenderEnv, only?: Set<string>): void {
	const list = c.problems
		.filter((p) => !only || c.entries.some((e) => only.has(e.key) && e.path === p.path))
		.map((p) => ({ note: noteRef(p.path), field: "", issues: p.issues, label: p.heading ? `${p.heading} (Zeile ${p.line})` : `Zeile ${p.line}` }));
	problemsSection(parent, list, env);
}
