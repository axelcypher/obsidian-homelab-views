/**
 * Home Assistant configs (`ha` frontmatter): one card per entry in the note card, the
 * registry (`ha-registry`) with usage counts, and the view `homelab-ha` – a filterable,
 * grouped table of all entries plus an area × label matrix and the deviation list.
 */
import { HaEntry, HaRegistryEntry, HomelabIndex, NoteRef, errorCount } from "../model/index";
import { DOCUMENTED_DOMAINS, HA_KINDS, HA_SCOPES, HaBlock, domainOf, haState, parseHaName } from "../model/ha";
import { HaArea, HaRegistryBlock, findArea, findLabel, labelColor } from "../model/ha-registry";
import { clear, el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { copyable, emptyState, icon, issueMarker, issuesView, problemsSection, scrollWrap } from "./common";
import { HA_HELPER_LABEL, HA_KIND_ICON, HA_KIND_LABEL, HA_MODE_LABEL, HA_SOURCE_LABEL, HA_STATE_LABEL, plural } from "./labels";
import type { HaGroup, HaOptions } from "./options";
import { Column, TableGroup, sortableTable } from "./table";

// ---------------------------------------------------------------------------
// Values

const norm = (s: string) => s.trim().toLowerCase();

function kindPlural(kind: string, n: number): string {
	const l = HA_KIND_LABEL[kind];
	return l ? plural(n, l[0], l[1]) : `${n} ${kind}`;
}

/** "Automation", "Helfer · Schalter". */
export function haKindText(b: HaBlock): string {
	const base = b.kind ? HA_KIND_LABEL[b.kind]?.[0] ?? b.kind : "ohne kind";
	const helper = b.kind === "helper" && b.entity ? HA_HELPER_LABEL[domainOf(b.entity)] : undefined;
	return helper ? `${base} · ${helper}` : base;
}

interface AreaInfo {
	/** registry id, else the written value in lower case; "" = none */
	key: string;
	name: string;
	area?: HaArea;
}

function areaInfo(b: HaBlock, reg: HaRegistryBlock | undefined): AreaInfo {
	if (!b.area) return { key: "", name: "" };
	const area = reg ? findArea(reg, b.area) : undefined;
	return area ? { key: area.id, name: area.name, area } : { key: norm(b.area), name: b.area };
}

function labelName(id: string, reg: HaRegistryBlock | undefined): string {
	return (reg && findLabel(reg, id)?.name) || id;
}

/** Link target of an entry: its heading in the note (or the note when the heading is missing). */
function headingRef(e: HaEntry): NoteRef {
	return e.heading ? { path: `${e.note.path}#${e.heading}`, name: e.note.name } : e.note;
}

/** The name, split into area › trigger@STATE → target@STATE when it follows the scheme. */
function nameView(parent: HTMLElement, b: HaBlock): void {
	const name = b.name ?? "ohne Namen";
	const parts = b.kind === "automation" && !b.legacyName ? parseHaName(name) : undefined;
	if (!parts) return void txt(parent, name.trim());
	const sideView = (s: { path: string[]; subject: string; state?: string }) => {
		for (const p of s.path) {
			el(parent, "span", { cls: "hv-ha-level", text: p });
			el(parent, "span", { cls: "hv-ha-sep", text: " › " });
		}
		txt(parent, s.subject);
		if (s.state) el(parent, "span", { cls: "hv-ha-state", text: s.state });
	};
	sideView(parts.trigger);
	el(parent, "span", { cls: "hv-ha-arrow", text: " → " });
	sideView(parts.target);
}

function badges(parent: HTMLElement, b: HaBlock): void {
	const st = haState(b);
	if (st !== "active") el(parent, "span", { cls: `hv-badge hv-ha-badge-state is-${st}`, text: HA_STATE_LABEL[st] ?? st });
	if (b.fixed) el(parent, "span", { cls: "hv-badge hv-ha-badge-fixed", text: "festgelegt", title: "Festgelegtes Verhalten: nicht ohne Rückfrage ändern" });
	if (b.hidden) el(parent, "span", { cls: "hv-badge hv-ha-badge-hidden", text: "versteckt", title: "hidden_by: user – erscheint nicht in automatischen Listen" });
	if (b.legacyName) el(parent, "span", { cls: "hv-badge hv-ha-badge-legacy", text: "Altname", title: "Name bewusst außerhalb des Schemas behalten" });
}

function labelChip(parent: HTMLElement, id: string, reg: HaRegistryBlock | undefined, extra = ""): HTMLElement {
	const l = reg ? findLabel(reg, id) : undefined;
	const color = labelColor(l);
	const chip = el(parent, "span", {
		cls: `hv-ha-label${color ? ` hv-lc hv-lc-${color}` : ""}${reg && !l ? " is-unknown" : ""} ${extra}`.trim(),
		text: l?.name ?? id,
		title: l ? `Label ${id}${l.icon ? ` · ${l.icon}` : ""}` : reg ? `Label ${id} steht nicht in ha-registry` : `Label ${id}`,
	});
	return chip;
}

function kvChip(parent: HTMLElement, k: string, v: string, title?: string, cls = ""): HTMLElement {
	const c = el(parent, "span", { cls: `hv-chip ${cls}`.trim(), title });
	el(c, "span", { cls: "hv-chip-k", text: k });
	el(c, "span", { cls: "hv-chip-v", text: v });
	return c;
}

function row(dl: HTMLElement, label: string): HTMLElement {
	const r = el(dl, "div", "hv-field");
	el(r, "div", { cls: "hv-field-k", text: label });
	return el(r, "div", "hv-field-v");
}

/** Link to another entry (text = its entity, or its name). */
function entryRef(parent: HTMLElement, target: HaEntry, env: RenderEnv, text: string, cls = "hv-ref"): void {
	env.link(parent, headingRef(target), text, cls);
}

// ---------------------------------------------------------------------------
// Note card

function haCard(parent: HTMLElement, e: HaEntry, index: HomelabIndex, env: RenderEnv): void {
	const b = e.block;
	const reg = index.haRegistry?.block;
	const st = haState(b);
	const card = el(parent, "div", `hv-card hv-ha is-${b.kind ?? "unknown"} is-state-${st}${errorCount(e.issues) ? " has-errors" : ""}`);
	const head = el(card, "div", "hv-card-head");
	icon(head, env, HA_KIND_ICON[b.kind ?? ""] ?? "home", "hv-icon hv-card-icon");
	const main = el(head, "div", "hv-card-head-main");
	const titleRow = el(main, "div", "hv-card-title-row");
	const title = env.link(titleRow, headingRef(e), "", "hv-card-title hv-ha-title");
	title.textContent = "";
	title.title = (b.name ?? "").trim();
	nameView(title, b);
	el(titleRow, "span", { cls: "hv-kind", text: haKindText(b) });
	badges(titleRow, b);
	if (b.what) el(main, "div", { cls: "hv-card-sub", text: b.what });

	const body = el(card, "div", "hv-card-body");
	const chips = el(body, "div", "hv-chips hv-ha-chips");
	const area = areaInfo(b, reg);
	if (b.area) {
		const c = kvChip(chips, "Bereich", area.name, area.area ? `Bereich ${area.area.id}` : reg ? "Bereich steht nicht in ha-registry" : undefined, reg && !area.area ? "is-unknown" : "");
		if (area.area?.aliases.length) el(c, "span", { cls: "hv-faint", text: area.area.aliases.join(", ") });
	}
	if (b.category) kvChip(chips, "Kategorie", b.category);
	for (const l of b.labels ?? []) labelChip(chips, l, reg);
	if (b.mode) kvChip(chips, "Modus", HA_MODE_LABEL[b.mode] ?? b.mode, `mode: ${b.mode}`);
	if (b.source && b.source !== "ui") kvChip(chips, "Quelle", HA_SOURCE_LABEL[b.source] ?? b.source);
	if (!chips.childElementCount) chips.remove();

	const dl = el(body, "div", "hv-fields");
	if (b.entity) copyable(row(dl, "Entität"), b.entity, env, "", "entity");
	if (b.id) copyable(row(dl, "ID"), b.id, env, "", "entity");
	if (b.blueprint) {
		const v = row(dl, b.kind === "blueprint" ? "Pfad" : "Blueprint");
		const target = b.kind === "blueprint" ? undefined : index.ha.find((o) => o.block.kind === "blueprint" && o.block.blueprint === b.blueprint);
		if (target) entryRef(v, target, env, b.blueprint, "hv-ref hv-mono");
		else copyable(v, b.blueprint, env, "", "path");
	}
	if (b.file) copyable(row(dl, "Datei"), b.file, env, "", "path");
	if (e.usedBy.length) {
		const v = el(row(dl, "Verwendet von"), "div", "hv-stack");
		for (const u of e.usedBy) {
			const line = el(v, "div", "hv-ha-line");
			entryRef(line, u, env, (u.block.name ?? u.block.entity ?? "?").trim());
			if (u.note.path !== e.note.path) el(line, "span", { cls: "hv-faint", text: ` · ${u.note.name}` });
		}
	}
	if (!dl.childElementCount) dl.remove();
	details(body, e, index, env);
	if (!body.childElementCount) body.remove();
	issuesView(card, e.issues, e.field, env);
}

/** Collapsible: triggers, prerequisites, devices, known problems, last change. */
function details(parent: HTMLElement, e: HaEntry, index: HomelabIndex, env: RenderEnv): void {
	const b = e.block;
	const parts: string[] = [];
	if (b.triggers?.length) parts.push(plural(b.triggers.length, "Auslöser", "Auslöser"));
	if (b.uses?.length) parts.push(plural(b.uses.length, "Voraussetzung", "Voraussetzungen"));
	if (b.devices?.length) parts.push(plural(b.devices.length, "Gerät", "Geräte"));
	if (b.knownIssues?.length) parts.push(plural(b.knownIssues.length, "bekanntes Problem", "bekannte Probleme"));
	if (b.changed || b.checkpoint) parts.push(b.changed ? `geändert ${b.changed}` : "Rücksprungpunkt");
	if (!parts.length) return;
	const d = el(parent, "details", `hv-ha-details${b.knownIssues?.length ? " has-known-issues" : ""}`);
	const summary = el(d, "summary", "hv-ha-summary");
	el(summary, "span", { cls: "hv-ha-summary-title", text: "Details" });
	el(summary, "span", { cls: "hv-faint", text: parts.join(" · ") });
	const dl = el(d, "div", "hv-fields");
	if (b.triggers?.length) {
		const v = el(row(dl, "Auslöser"), "div", "hv-stack");
		for (const t of b.triggers) el(v, "div", { cls: "hv-mono hv-ha-trigger", text: t });
	}
	if (b.uses?.length) {
		const v = el(row(dl, "Braucht"), "div", "hv-stack");
		for (const u of b.uses) {
			const line = el(v, "div", "hv-ha-line");
			const target = index.haByEntity.get(u);
			if (target && target !== e) {
				entryRef(line, target, env, u, "hv-ref hv-mono");
				if (target.block.name) el(line, "span", { cls: "hv-faint", text: ` ${target.block.name.trim()}` });
			} else if (DOCUMENTED_DOMAINS.includes(domainOf(u))) el(line, "span", { cls: "hv-ref hv-mono is-unresolved", text: u, title: "nicht als ha-Eintrag dokumentiert" });
			else el(line, "span", { cls: "hv-mono hv-faint-strong", text: u });
		}
	}
	if (b.devices?.length) {
		const v = el(row(dl, "Geräte"), "div", "hv-stack");
		const chips = el(v, "div", "hv-chips");
		for (const dev of b.devices) el(chips, "span", { cls: "hv-chip", text: dev });
		el(v, "div", { cls: "hv-faint hv-ha-hint", text: "per device_id angesprochen: bei Neuanlage des Geräts anpassen" });
	}
	if (b.knownIssues?.length) {
		const v = el(row(dl, "Probleme"), "div", "hv-stack");
		for (const p of b.knownIssues) {
			const line = el(v, "div", "hv-ha-known");
			icon(line, env, "alert-triangle", "hv-icon hv-icon-xs");
			el(line, "span", { text: p });
		}
	}
	if (b.changed || b.checkpoint) {
		const v = row(dl, "Stand");
		if (b.changed) txt(v, b.changed);
		if (b.checkpoint) {
			if (b.changed) txt(v, " · ");
			copyable(v, b.checkpoint, env);
		}
	}
	// Problems open the details on their own.
	if (b.knownIssues?.length) d.open = true;
}

/** Section of the note card: head with counts per kind, then one card per entry. */
export function haSection(parent: HTMLElement, entries: HaEntry[], index: HomelabIndex, env: RenderEnv): void {
	const section = el(parent, "div", "hv-section hv-section-ha");
	const head = el(section, "div", "hv-section-head");
	icon(head, env, "home", "hv-icon");
	el(head, "span", { cls: "hv-section-title", text: "Home Assistant" });
	const counts = HA_KINDS.map((k) => [k, entries.filter((e) => e.block.kind === k).length] as const)
		.filter(([, n]) => n)
		.map(([k, n]) => kindPlural(k, n));
	const inactive = entries.filter((e) => haState(e.block) !== "active").length;
	if (inactive) counts.push(`${inactive} nicht aktiv`);
	el(head, "span", { cls: "hv-section-meta", text: counts.join(" · ") });
	if (!index.haRegistry)
		el(head, "span", {
			cls: "hv-section-next",
			text: index.haRegistries.length > 1 ? "ha-registry mehrfach" : "ohne Prüfgrundlage",
			title: "Ohne genau eine Notiz mit ha-registry werden Bereich, Kategorie und Labels nicht geprüft.",
		});
	const grid = el(section, "div", "hv-bk-grid hv-ha-grid");
	for (const e of entries) haCard(grid, e, index, env);
}

// ---------------------------------------------------------------------------
// Registry card

const SCOPE_LABEL: Record<string, string> = { automation: "Automationen", script: "Skripte", scene: "Szenen", helper: "Helfer" };

/** The registry note: areas, categories per scope and labels, each with how often `ha` entries use it. */
export function haRegistrySection(parent: HTMLElement, r: HaRegistryEntry, index: HomelabIndex, env: RenderEnv): void {
	const reg = r.block;
	const live = index.ha.filter((e) => haState(e.block) !== "orphaned");
	const counted = index.haRegistry === r;
	const section = el(parent, "div", "hv-section hv-section-ha-registry");
	const head = el(section, "div", "hv-section-head");
	icon(head, env, "list-checks", "hv-icon");
	el(head, "span", { cls: "hv-section-title", text: "HA-Prüfgrundlage" });
	el(head, "span", {
		cls: "hv-section-meta",
		text: [plural(reg.areas.length, "Bereich", "Bereiche"), plural(reg.labels.length, "Label", "Labels"), reg.checked ? `Stand ${reg.checked}` : ""].filter(Boolean).join(" · "),
	});
	if (counted) el(head, "span", { cls: "hv-section-next", text: `prüft ${plural(live.length, "Eintrag", "Einträge")}` });
	const card = el(section, "div", "hv-card hv-ha-registry");
	const count = (n: number, chip: HTMLElement) => {
		if (!counted) return;
		el(chip, "span", { cls: "hv-chip-n", text: String(n) });
		if (!n) chip.classList.add("is-unused");
	};

	if (reg.areas.length) {
		el(card, "div", { cls: "hv-label", text: "Bereiche" });
		const chips = el(card, "div", "hv-chips");
		for (const a of reg.areas) {
			const n = live.filter((e) => e.block.area && findArea(reg, e.block.area) === a).length;
			const c = el(chips, "span", { cls: "hv-chip", title: `Bereich ${a.id}` });
			el(c, "span", { cls: "hv-chip-v", text: a.name });
			if (a.aliases.length) el(c, "span", { cls: "hv-chip-k", text: a.aliases.join(", ") });
			count(n, c);
		}
	}
	const scopes = HA_SCOPES.filter((s) => reg.categories[s] || reg.categories[`${s}-legacy`]);
	if (scopes.length) {
		el(card, "div", { cls: "hv-label", text: "Kategorien" });
		const dl = el(card, "div", "hv-fields hv-ha-cats");
		for (const s of scopes) {
			const chips = el(row(dl, SCOPE_LABEL[s] ?? s), "div", "hv-chips");
			const inScope = live.filter((e) => e.block.category && (e.block.kind === s || (s === "helper" && ["helper", "timer", "group", "template"].includes(e.block.kind ?? ""))));
			for (const cat of reg.categories[s] ?? []) {
				const c = el(chips, "span", { cls: "hv-chip" });
				el(c, "span", { cls: "hv-chip-v", text: cat });
				count(inScope.filter((e) => norm(e.block.category ?? "") === norm(cat)).length, c);
			}
			for (const cat of reg.categories[`${s}-legacy`] ?? []) {
				const c = el(chips, "span", { cls: "hv-chip is-legacy", title: "Altkategorie, nicht neu verwenden" });
				el(c, "span", { cls: "hv-chip-v", text: cat });
				count(inScope.filter((e) => norm(e.block.category ?? "") === norm(cat)).length, c);
			}
		}
	}
	if (reg.labels.length) {
		el(card, "div", { cls: "hv-label", text: "Labels" });
		const chips = el(card, "div", "hv-chips");
		for (const l of reg.labels) {
			const c = labelChip(chips, l.id, reg, "is-registry");
			count(live.filter((e) => e.block.labels?.includes(l.id)).length, c);
		}
	}
	issuesView(card, r.issues, r.field, env);
}

// ---------------------------------------------------------------------------
// homelab-ha

type Dim = "kind" | "area" | "category" | "label";
const DIMS: { dim: Dim; label: string }[] = [
	{ dim: "kind", label: "Art" },
	{ dim: "area", label: "Bereich" },
	{ dim: "category", label: "Kategorie" },
	{ dim: "label", label: "Label" },
];

interface Row {
	e: HaEntry;
	area: AreaInfo;
	/** keys per filter dimension; "" = none */
	keys: Record<Dim, string[]>;
	text: string;
}

function makeRow(e: HaEntry, reg: HaRegistryBlock | undefined): Row {
	const b = e.block;
	const area = areaInfo(b, reg);
	return {
		e,
		area,
		keys: {
			kind: [b.kind ?? ""],
			area: [area.key],
			category: [b.category ? norm(b.category) : ""],
			label: b.labels?.length ? b.labels : [""],
		},
		text: [b.name, b.entity, b.id, b.what].filter(Boolean).join(" ").toLowerCase(),
	};
}

function keyLabel(dim: Dim, key: string, rows: Row[], reg: HaRegistryBlock | undefined): string {
	if (!key) return { kind: "ohne Art", area: "ohne Bereich", category: "ohne Kategorie", label: "ohne Label" }[dim];
	switch (dim) {
		case "kind":
			return HA_KIND_LABEL[key]?.[1] ?? key;
		case "area":
			return rows.find((r) => r.area.key === key)?.area.name ?? key;
		case "category":
			return rows.find((r) => r.keys.category[0] === key)?.e.block.category ?? key;
		case "label":
			return labelName(key, reg);
	}
}

/** Distinct keys of a dimension in display order: kinds by schema order, areas and labels by registry order, rest by name; none last. */
function keysOf(dim: Dim, rows: Row[], reg: HaRegistryBlock | undefined): string[] {
	const set = new Set(rows.flatMap((r) => r.keys[dim]));
	const all = [...set];
	const order = (k: string): number => {
		if (dim === "kind") return (HA_KINDS as readonly string[]).indexOf(k);
		if (dim === "area" && reg) return reg.areas.findIndex((a) => a.id === k);
		if (dim === "label" && reg) return reg.labels.findIndex((l) => l.id === k);
		return -1;
	};
	return all.sort((a, b) => {
		if (!a !== !b) return a ? -1 : 1;
		const oa = order(a);
		const ob = order(b);
		if (oa >= 0 || ob >= 0) return (oa < 0 ? 1e6 : oa) - (ob < 0 ? 1e6 : ob);
		return keyLabel(dim, a, rows, reg).localeCompare(keyLabel(dim, b, rows, reg), "de");
	});
}

function optionFilter(rows: Row[], opts: HaOptions, reg: HaRegistryBlock | undefined): Row[] {
	let list = rows;
	if (opts.kind) list = list.filter((r) => r.e.block.kind && opts.kind?.includes(r.e.block.kind));
	list = list.filter((r) => (opts.state ? opts.state.includes(haState(r.e.block)) : haState(r.e.block) !== "orphaned"));
	if (opts.area) {
		const keys = opts.area.map((a) => (reg ? findArea(reg, a)?.id : undefined) ?? norm(a));
		list = list.filter((r) => keys.includes(r.area.key) || (r.e.block.area !== undefined && keys.includes(norm(r.e.block.area))));
	}
	if (opts.category) {
		const cats = opts.category.map(norm);
		list = list.filter((r) => cats.includes(r.keys.category[0]));
	}
	if (opts.label) {
		const want = opts.label;
		list = list.filter((r) => {
			const have = r.e.block.labels ?? [];
			return opts.labelMode === "all" ? want.every((l) => have.includes(l)) : want.some((l) => have.includes(l));
		});
	}
	if (opts.fixed) list = list.filter((r) => r.e.block.fixed);
	if (opts.deviations) list = list.filter((r) => r.e.issues.length);
	return list;
}

type Filter = Partial<Record<Dim, string[]>>;

function matches(r: Row, filter: Filter, query: string, skip: Dim[] = []): boolean {
	for (const { dim } of DIMS) {
		if (skip.includes(dim)) continue;
		const sel = filter[dim];
		if (sel?.length && !r.keys[dim].some((k) => sel.includes(k))) return false;
	}
	return !query || r.text.includes(query);
}

export function renderHa(parent: HTMLElement, entries: HaEntry[], index: HomelabIndex, env: RenderEnv, opts: HaOptions, state: ViewState): void {
	const root = el(parent, "div", "hv-root hv-view hv-ha-view");
	const reg = index.haRegistry?.block;
	if (entries.length && !reg) {
		const box = el(root, "div", "hv-notice");
		icon(box, env, "alert-triangle", "hv-icon hv-icon-xs");
		el(box, "span", {
			text: index.haRegistries.length > 1 ? "Mehrere Notizen tragen ha-registry; keine zählt, Bereich, Kategorie und Labels werden nicht geprüft." : "Keine Prüfgrundlage ha-registry gefunden: Bereich, Kategorie und Labels werden nicht geprüft.",
		});
	}
	const rows = optionFilter(
		entries.map((e) => makeRow(e, reg)),
		opts,
		reg,
	);
	if (!rows.length) return void emptyState(root, opts.deviations ? "Keine Abweichungen gefunden." : "Keine HA-Einträge gefunden.");

	const filter = ((state.haFilter as Filter | undefined) ?? {}) as Filter;
	state.haFilter = filter;
	const query = () => ((state.haQuery as string | undefined) ?? "").trim().toLowerCase();

	// Toolbar: chip rows per dimension, search, counts
	const bar = el(root, "div", "hv-ha-toolbar");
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
		const keys = keysOf(dim, rows, reg);
		if (keys.length < 2) continue;
		const line = el(filters, "div", { cls: "hv-ha-filter-row", attr: { role: "group", "aria-label": `Nach ${label} filtern` } });
		el(line, "span", { cls: "hv-ha-filter-label", text: label });
		const chips = el(line, "div", "hv-filter");
		for (const key of keys) {
			const lc = dim === "label" && reg ? labelColor(findLabel(reg, key)) : undefined;
			const b = el(chips, "button", { cls: `hv-filter-chip${lc ? ` hv-lc hv-lc-${lc}` : ""}`, attr: { type: "button", "aria-pressed": "false" } });
			if (lc) el(b, "span", { cls: "hv-dot", attr: { "aria-hidden": "true" } });
			el(b, "span", { text: keyLabel(dim, key, rows, reg) });
			el(b, "span", { cls: "hv-filter-count", text: String(rows.filter((r) => r.keys[dim].includes(key)).length) });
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
	const input = el(searchLine, "input", { cls: "hv-ha-search", attr: { type: "search", placeholder: "Name, Entität oder Beschreibung suchen …", "aria-label": "Suchen" } });
	input.value = (state.haQuery as string | undefined) ?? "";
	input.addEventListener("input", () => {
		state.haQuery = input.value;
		syncChips();
		draw();
	});
	const reset = el(searchLine, "button", { cls: "hv-ha-reset", text: "Filter zurücksetzen", attr: { type: "button" } });
	reset.addEventListener("click", () => {
		for (const { dim } of DIMS) delete filter[dim];
		state.haQuery = "";
		input.value = "";
		syncChips();
		draw();
	});
	const meta = el(searchLine, "span", "hv-toolbar-meta");
	syncChips();

	const body = el(root, "div", "hv-view-body");
	const draw = () => {
		clear(body);
		const q = query();
		const shown = rows.filter((r) => matches(r, filter, q));
		const deviating = shown.filter((r) => r.e.issues.length).length;
		meta.textContent = [
			shown.length === rows.length ? plural(rows.length, "Eintrag", "Einträge") : `${shown.length} von ${rows.length} Einträgen`,
			!opts.deviations && deviating ? `${deviating} mit Abweichungen` : "",
		]
			.filter(Boolean)
			.join(" · ");
		if (opts.show.includes("matrix"))
			matrix(
				body,
				rows.filter((r) => matches(r, filter, q, ["area", "label"])),
				filter,
				reg,
				() => {
					syncChips();
					draw();
				},
			);
		if (!opts.show.includes("table")) return;
		if (!shown.length) return void emptyState(body, "Kein Eintrag passt zu den Filtern.");
		table(body, shown, rows, opts, reg, env, state);
		if (!opts.deviations)
			problemsSection(
				body,
				shown.map((r) => ({ note: r.e.note, field: r.e.field, issues: r.e.issues, label: (r.e.block.name ?? r.e.block.entity)?.trim() })),
				env,
			);
	};
	draw();
}

function table(parent: HTMLElement, shown: Row[], all: Row[], opts: HaOptions, reg: HaRegistryBlock | undefined, env: RenderEnv, state: ViewState): void {
	const cols: Column<Row>[] = [
		{
			key: "name",
			label: "Name",
			cls: "hv-ha-col-name",
			render: (td, r) => {
				const b = r.e.block;
				env.link(el(td, "div", "hv-name-cell"), headingRef(r.e), (b.name ?? "ohne Namen").trim(), "hv-note-link hv-strong");
				if (b.entity) el(td, "div", { cls: "hv-faint hv-mono hv-ha-entity", text: b.entity });
				if (!opts.deviations) issueMarker(td, r.e.issues, r.e.field, env);
			},
			sort: (r) => (r.e.block.name ?? "").trim().toLowerCase(),
		},
		{
			key: "kind",
			label: "Art",
			cls: "hv-nowrap",
			render: (td, r) => void (td.textContent = haKindText(r.e.block)),
			sort: (r) => (HA_KINDS as readonly string[]).indexOf(r.e.block.kind ?? ""),
		},
		{ key: "area", label: "Bereich", cls: "hv-nowrap", render: (td, r) => void (td.textContent = r.area.name || "–"), sort: (r) => r.area.name },
		{ key: "category", label: "Kategorie", cls: "hv-nowrap", render: (td, r) => void (td.textContent = r.e.block.category ?? "–"), sort: (r) => r.e.block.category ?? "" },
		{
			key: "labels",
			label: "Labels",
			render: (td, r) => {
				if (!r.e.block.labels?.length) return void el(td, "span", { cls: "hv-faint", text: "–" });
				const chips = el(td, "div", "hv-chips");
				for (const l of r.e.block.labels) labelChip(chips, l, reg, "is-small");
			},
			sort: (r) => r.e.block.labels?.[0] ?? "",
		},
		{
			key: "state",
			label: "Status",
			render: (td, r) => {
				const b = r.e.block;
				const st = haState(b);
				if (st === "active") el(td, "span", { cls: "hv-faint", text: HA_STATE_LABEL.active });
				badges(td, { ...b, legacyName: false });
			},
			sort: (r) => (["active", "planned", "disabled", "orphaned"] as string[]).indexOf(haState(r.e.block)),
		},
		{ key: "note", label: "Thema", cls: "hv-nowrap", render: (td, r) => void env.link(td, r.e.note, r.e.note.name, "hv-note-link"), sort: (r) => r.e.note.name },
		{ key: "changed", label: "Geändert", cls: "hv-nowrap", render: (td, r) => void (td.textContent = r.e.block.changed ?? "–"), sort: (r) => r.e.block.changed ?? "" },
	];
	if (opts.deviations)
		cols.push({
			key: "why",
			label: "Warum",
			cls: "hv-ha-col-why",
			render: (td, r) => {
				for (const i of r.e.issues) {
					const line = el(td, "div", { cls: `hv-ha-why is-${i.severity}`, title: i.field });
					icon(line, env, "alert-triangle", "hv-icon hv-icon-xs");
					el(line, "span", { text: i.message });
				}
			},
			sort: (r) => -r.e.issues.length,
		});
	sortableTable(parent, shown, cols, state, "sortHa", {
		tableClass: "hv-ha-table",
		initial: { key: "name", dir: 1 },
		rowClass: (r) => [errorCount(r.e.issues) ? "has-errors" : "", haState(r.e.block) === "active" ? "" : "is-muted"].filter(Boolean).join(" "),
		tiebreak: (r) => r.e.key,
		groups: groupsOf(opts.group, all, reg),
	});
}

function groupsOf(group: HaGroup, rows: Row[], reg: HaRegistryBlock | undefined): { list: TableGroup[]; of: (r: Row) => string[] } | undefined {
	switch (group) {
		case "none":
			return undefined;
		case "note": {
			const notes = [...new Map(rows.map((r) => [r.e.note.path, r.e.note])).values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
			return { list: notes.map((n) => ({ key: n.path, label: n.name })), of: (r) => [r.e.note.path] };
		}
		default: {
			const dim: Dim = group;
			return {
				list: keysOf(dim, rows, reg).map((k) => {
					const lc = dim === "label" && reg ? labelColor(findLabel(reg, k)) : undefined;
					return { key: k, label: keyLabel(dim, k, rows, reg), ...(lc ? { cls: `hv-lc hv-lc-${lc} has-dot` } : {}) };
				}),
				of: (r) => r.keys[dim],
			};
		}
	}
}

/** Areas × labels, cells = number of automations; a click filters the table to that cell. */
function matrix(parent: HTMLElement, base: Row[], filter: Filter, reg: HaRegistryBlock | undefined, changed: () => void): void {
	const autos = base.filter((r) => r.e.block.kind === "automation");
	const sec = el(parent, "div", "hv-ha-matrix-wrap");
	const head = el(sec, "div", "hv-subsection-head");
	el(head, "span", { cls: "hv-subsection-title", text: "Automationen je Bereich und Label" });
	el(head, "span", { cls: "hv-subsection-meta", text: "Klick auf eine Zelle filtert die Tabelle" });
	if (!autos.length) return void emptyState(sec, "Keine Automationen in der Auswahl.");
	const areas = keysOf("area", autos, reg);
	const labels = keysOf("label", autos, reg);
	const wrap = scrollWrap(sec);
	const t = el(wrap, "table", "hv-table hv-ha-matrix");
	const hr = el(el(t, "thead"), "tr");
	el(hr, "th", { cls: "hv-ha-matrix-corner", text: "Bereich" });
	for (const l of labels) {
		const th = el(hr, "th", "hv-ha-matrix-col");
		if (l) labelChip(th, l, reg, "is-small");
		else el(th, "span", { cls: "hv-faint", text: "ohne Label" });
	}
	const tbody = el(t, "tbody");
	for (const a of areas) {
		const tr = el(tbody, "tr");
		el(tr, "th", { cls: "hv-ha-matrix-row", text: keyLabel("area", a, autos, reg), attr: { scope: "row" } });
		for (const l of labels) {
			const n = autos.filter((r) => r.keys.area.includes(a) && r.keys.label.includes(l)).length;
			const active = filter.area?.length === 1 && filter.area[0] === a && filter.label?.length === 1 && filter.label[0] === l;
			const td = el(tr, "td", `hv-ha-cell${n ? "" : " is-zero"}${active ? " is-active" : ""}`);
			const b = el(td, "button", { cls: "hv-ha-cell-btn", text: n ? String(n) : "·", attr: { type: "button", "aria-pressed": String(active) } });
			b.addEventListener("click", () => {
				if (active) {
					delete filter.area;
					delete filter.label;
				} else {
					filter.area = [a];
					filter.label = [l];
				}
				changed();
			});
		}
	}
}
