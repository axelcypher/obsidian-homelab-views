/**
 * Monitoring and alerting (`monitoring`, `stoerung`, `alarmregeln` frontmatter): the sections of the note
 * card and the code block `homelab-monitoring` with the views Komponenten, Regeln, Gatus and Störungen.
 */
import { AlarmregelnEntry, HomelabIndex, MonitoringEntry, StoerungEntry, errorCount, regelnOf } from "../model/index";
import type { AlarmStufe } from "../model/monitoring";
import { el, txt } from "./dom";
import type { RenderEnv, ViewState } from "./env";
import { emptyState, externalLink, icon, issueMarker, issuesView, problemsSection } from "./common";
import { plural } from "./labels";
import type { MonitoringOptions } from "./options";
import { Column, sortableTable } from "./table";

const STUFE_RANG: Record<string, number> = { notfall: 0, kritisch: 1, warnung: 2, watchdog: 3 };

function rang(stufe: string | undefined): number {
	return stufe === undefined ? 9 : (STUFE_RANG[stufe] ?? 5);
}

export function stufeBadge(parent: HTMLElement, stufe: string | undefined, index: HomelabIndex): HTMLElement | null {
	if (!stufe) return null;
	const def = index.alarmregeln?.block.stufen.find((s) => s.name === stufe);
	return el(parent, "span", {
		cls: `hv-badge hv-badge-stufe is-${stufe.replace(/[^a-z0-9-]/gi, "")}`,
		text: stufe,
		...(def ? { title: wegText(def) } : {}),
	});
}

function wegText(s: AlarmStufe): string {
	return [s.weg, s.wiederholung ? `Wiederholung ${s.wiederholung}` : ""].filter(Boolean).join(", ");
}

function field(dl: HTMLElement, label: string): HTMLElement {
	const r = el(dl, "div", "hv-field");
	el(r, "div", { cls: "hv-field-k", text: label });
	return el(r, "div", "hv-field-v");
}

function faelleLinks(parent: HTMLElement, list: StoerungEntry[], env: RenderEnv, sep = " · "): void {
	list.forEach((s, i) => {
		if (i) txt(parent, sep);
		env.link(parent, s.note, s.block.titel ?? s.note.name, "hv-ref");
	});
}

/** One rule as a line: name, levels, what it means, and the case it leads to. */
function regelLine(parent: HTMLElement, name: string, index: HomelabIndex, env: RenderEnv, here?: StoerungEntry): void {
	const line = el(parent, "div", "hv-mon-line");
	const r = index.regelByName.get(name);
	el(line, "span", { cls: `hv-mono hv-mon-name${r || !index.alarmregeln ? "" : " is-unresolved"}`, text: name });
	for (const s of r?.stufen ?? []) stufeBadge(line, s, index);
	if (r?.was) el(line, "span", { cls: "hv-faint", text: ` ${r.was}` });
	const faelle = (index.faelleByRegel.get(name) ?? []).filter((s) => s !== here);
	if (faelle.length) {
		const f = el(line, "span", "hv-mon-fall");
		icon(f, env, "life-buoy", "hv-icon hv-icon-xs");
		faelleLinks(f, faelle, env);
	}
}

function checkLine(parent: HTMLElement, name: string, index: HomelabIndex, env: RenderEnv, opts: { komponente?: boolean; here?: StoerungEntry } = {}): void {
	const line = el(parent, "div", "hv-mon-line");
	const g = index.gatusGruppe.get(name);
	el(line, "span", { cls: `hv-mon-name${g || !index.alarmregeln ? "" : " is-unresolved"}`, text: name });
	stufeBadge(line, g?.stufe, index);
	if (g) el(line, "span", { cls: "hv-faint", text: ` ${g.gruppe}${g.stufe ? (g.nach ? `, nach ${g.nach}` : "") : ", kein Alarm"}` });
	if (opts.komponente) {
		const k = index.komponenteByCheck.get(name);
		if (k) {
			txt(line, " · ");
			env.link(line, k.note, k.note.name, "hv-ref");
		}
	}
	const faelle = (index.faelleByCheck.get(name) ?? []).filter((s) => s !== opts.here);
	if (faelle.length) {
		const f = el(line, "span", "hv-mon-fall");
		icon(f, env, "life-buoy", "hv-icon hv-icon-xs");
		faelleLinks(f, faelle, env);
	}
}

/** The levels a set of rules and checks can reach, with their way. */
function wegView(parent: HTMLElement, stufen: Set<string>, index: HomelabIndex): void {
	const defs = (index.alarmregeln?.block.stufen ?? []).filter((s) => stufen.has(s.name));
	for (const s of defs) {
		const line = el(parent, "div", "hv-mon-line");
		stufeBadge(line, s.name, index);
		txt(line, ` ${wegText(s)}`);
	}
}

function fold(parent: HTMLElement, key: string, summary: string, env: RenderEnv): HTMLElement {
	const d = el(parent, "details", "hv-fold");
	d.setAttribute("data-hv-key", key);
	const s = el(d, "summary", "hv-fold-sum");
	icon(s, env, "chevron-right", "hv-icon hv-icon-xs hv-fold-chevron");
	el(s, "span", { cls: "hv-fold-text", text: summary });
	return el(d, "div", "hv-fold-body");
}

/** Section „Überwachung“ of the note card (`monitoring`). */
export function monitoringSection(root: HTMLElement, entries: MonitoringEntry[], index: HomelabIndex, env: RenderEnv): void {
	const section = el(root, "div", "hv-section hv-section-monitoring");
	for (const m of entries) {
		const b = m.block;
		const regeln = regelnOf(m, index);
		const own = regeln.filter((r) => !r.grundschutz);
		const head = el(section, "div", "hv-section-head");
		icon(head, env, "activity", "hv-icon");
		el(head, "span", { cls: "hv-section-title", text: "Überwachung" });
		el(head, "span", {
			cls: "hv-section-meta",
			text: [
				b.gatus?.length ? plural(b.gatus.length, "Gatus-Check", "Gatus-Checks") : "",
				own.length ? plural(own.length, "Regel", "Regeln") : "",
				m.grundschutz.length ? `Grundschutz ${m.grundschutz.join(", ")}` : "",
				m.faelle.length ? plural(m.faelle.length, "Störungsfall", "Störungsfälle") : "",
			]
				.filter(Boolean)
				.join(" · "),
		});

		const card = el(section, "div", `hv-card hv-mon${errorCount(m.issues) ? " has-errors" : ""}`);
		const dl = el(card, "div", "hv-fields");
		if (b.gatus?.length) {
			const v = field(dl, "Gatus");
			for (const ch of b.gatus) checkLine(v, ch, index, env);
		}
		if (own.length) {
			const v = field(dl, "Regeln");
			for (const r of own) regelLine(v, r.name, index, env);
		}
		for (const g of m.grundschutz) {
			const set = index.alarmregeln?.block.grundschutz.find((x) => x.name === g);
			const list = regeln.filter((r) => r.grundschutz === g);
			const v = field(dl, "Grundschutz");
			const summary = `${g}: ${plural(list.length, "Regel", "Regeln")}${m.grundschutzAuto ? " (nach Plattform)" : ""}${set?.was ? ` · ${set.was}` : ""}`;
			const body = fold(v, `mon-gs:${m.key}:${g}`, summary, env);
			for (const r of list) regelLine(body, r.name, index, env);
		}
		const stufen = new Set<string>();
		for (const r of regeln) for (const s of index.regelByName.get(r.name)?.stufen ?? []) stufen.add(s);
		for (const ch of b.gatus ?? []) {
			const s = index.gatusGruppe.get(ch)?.stufe;
			if (s) stufen.add(s);
		}
		if (stufen.size && index.alarmregeln) wegView(field(dl, "Meldeweg"), stufen, index);
		if (m.faelle.length) faelleLinks(field(dl, "Störungsfälle"), m.faelle, env);
		if (b.dashboards?.length) {
			const v = field(dl, "Dashboards");
			b.dashboards.forEach((d, i) => {
				if (i) txt(v, " · ");
				externalLink(v, d.url, d.title ?? d.url.replace(/^https?:\/\//, "").replace(/\/$/, ""), env);
			});
		}
		if (b.luecken?.length) {
			const v = field(dl, "Lücken");
			for (const l of b.luecken) {
				const line = el(v, "div", "hv-mon-line hv-mon-luecke");
				icon(line, env, "eye-off", "hv-icon hv-icon-xs");
				txt(line, ` ${l}`);
			}
		}
		if (!dl.childElementCount) el(dl, "div", { cls: "hv-faint", text: "nichts eingetragen" });
		issuesView(card, m.issues, m.field, env);
	}
}

/** Section „Störung“ of the note card (`stoerung`). */
export function stoerungSection(root: HTMLElement, entries: StoerungEntry[], index: HomelabIndex, env: RenderEnv): void {
	const section = el(root, "div", "hv-section hv-section-stoerung");
	for (const s of entries) {
		const b = s.block;
		const card = el(section, "div", `hv-card hv-stoerung is-${(b.dringlichkeit ?? "").replace(/[^a-z0-9-]/gi, "")}${errorCount(s.issues) ? " has-errors" : ""}`);
		const head = el(card, "div", "hv-card-head");
		icon(head, env, "life-buoy", "hv-icon hv-card-icon");
		const main = el(head, "div", "hv-card-head-main");
		const titleRow = el(main, "div", "hv-card-title-row");
		el(titleRow, "span", { cls: "hv-card-title", text: b.titel ?? s.note.name });
		stufeBadge(titleRow, b.dringlichkeit, index);
		const dl = el(card, "div", "hv-fields");
		if (b.symptome?.length) {
			const v = field(dl, "Woran man es merkt");
			for (const x of b.symptome) el(v, "div", { cls: "hv-mon-line", text: x });
		}
		if (b.alarme?.length) {
			const v = field(dl, "Alarme");
			for (const a of b.alarme) regelLine(v, a, index, env, s);
		}
		if (b.gatus?.length) {
			const v = field(dl, "Gatus");
			for (const ch of b.gatus) checkLine(v, ch, index, env, { komponente: true, here: s });
		}
		if (s.komponenten.length) {
			const v = field(dl, "Komponenten");
			s.komponenten.forEach((k, i) => {
				if (i) txt(v, " · ");
				env.link(v, k.note, k.note.name, "hv-ref");
			});
		}
		const stufen = new Set<string>();
		for (const a of b.alarme ?? []) for (const x of index.regelByName.get(a)?.stufen ?? []) stufen.add(x);
		for (const ch of b.gatus ?? []) {
			const x = index.gatusGruppe.get(ch)?.stufe;
			if (x) stufen.add(x);
		}
		if (stufen.size && index.alarmregeln) wegView(field(dl, "Meldeweg"), stufen, index);
		issuesView(card, s.issues, s.field, env);
	}
}

/** Section „Alarmregeln“ of the catalog note: levels and counts (the lists are in `homelab-monitoring`). */
export function alarmregelnSection(root: HTMLElement, entries: AlarmregelnEntry[], index: HomelabIndex, env: RenderEnv): void {
	const section = el(root, "div", "hv-section hv-section-alarmregeln");
	for (const e of entries) {
		const b = e.block;
		const checks = b.gatus.reduce((n, g) => n + g.checks.length, 0);
		const head = el(section, "div", "hv-section-head");
		icon(head, env, "siren", "hv-icon");
		el(head, "span", { cls: "hv-section-title", text: "Alarmregeln" });
		el(head, "span", {
			cls: "hv-section-meta",
			text: [plural(b.regeln.length, "Regel", "Regeln"), plural(checks, "Gatus-Check", "Gatus-Checks"), plural(b.grundschutz.length, "Grundschutz", "Grundschutz-Sätze"), plural(index.stoerungen.length, "Störungsfall", "Störungsfälle")].join(" · "),
		});
		const card = el(section, "div", `hv-card hv-mon${errorCount(e.issues) ? " has-errors" : ""}`);
		const wrap = el(card, "div", "hv-table-wrap hv-card-table");
		const table = el(wrap, "table", "hv-table is-compact");
		const tr = el(el(table, "thead"), "tr");
		for (const h of ["Stufe", "Weg", "Wiederholung"]) el(tr, "th", { text: h });
		const tbody = el(table, "tbody");
		for (const s of b.stufen) {
			const r = el(tbody, "tr");
			stufeBadge(el(r, "td"), s.name, index);
			el(r, "td", { text: s.weg ?? "–" });
			el(r, "td", { text: s.wiederholung ?? "–" });
		}
		issuesView(card, e.issues, e.field, env);
	}
}

// ---------------------------------------------------------------------------
// Code block homelab-monitoring

interface RegelRow {
	name: string;
	stufen: string[];
	quelle?: string;
	was?: string;
}

interface CheckRow {
	name: string;
	gruppe: string;
	stufe?: string;
	/** index of the catalog entry (a Gatus group may have entries with different levels) */
	key: string;
}

export function renderMonitoring(parent: HTMLElement, index: HomelabIndex, env: RenderEnv, opts: MonitoringOptions, state: ViewState): void {
	const root = el(parent, "div", "hv-root hv-view hv-monitoring");
	const inPath = (p: string) => !opts.path || p === opts.path || p.startsWith(opts.path.replace(/\/+$/, "") + "/");
	const ansicht = opts.ansicht ?? "komponenten";
	const head = el(root, "div", "hv-subsection-head");

	if (ansicht === "komponenten") {
		const list = index.monitoring.filter((m) => inPath(m.note.path) && (!opts.luecken || m.block.luecken?.length));
		el(head, "span", { cls: "hv-subsection-title", text: plural(list.length, "Komponente", "Komponenten") });
		const ohne = list.filter((m) => !m.block.gatus?.length).length;
		el(head, "span", { cls: "hv-subsection-meta", text: ohne ? `${ohne} ohne Gatus-Check` : "alle mit Gatus-Check" });
		if (!list.length) return void emptyState(root, "Keine monitoring-Blöcke gefunden.");
		const cols: Column<MonitoringEntry>[] = [
			{
				key: "name",
				label: "Komponente",
				render: (td, m) => {
					env.link(el(td, "div", "hv-name-cell"), m.note, m.note.name, "hv-note-link hv-strong");
					issueMarker(td, m.issues, m.field, env);
				},
				sort: (m) => m.note.name.toLowerCase(),
			},
			{
				key: "gatus",
				label: "Gatus",
				render: (td, m) => {
					if (!m.block.gatus?.length) return void el(td, "span", { cls: "hv-faint", text: "–" });
					for (const ch of m.block.gatus) {
						const line = el(td, "div", "hv-mon-line");
						el(line, "span", { text: ch });
						stufeBadge(line, index.gatusGruppe.get(ch)?.stufe, index);
					}
				},
				sort: (m) => -(m.block.gatus?.length ?? 0),
			},
			{
				key: "regeln",
				label: "Regeln",
				render: (td, m) => {
					const own = m.block.regeln ?? [];
					for (const r of own) el(td, "div", { cls: "hv-mon-line hv-mono", text: r });
					if (m.grundschutz.length) el(td, "div", { cls: "hv-faint", text: `+ Grundschutz ${m.grundschutz.join(", ")}` });
					if (!own.length && !m.grundschutz.length) el(td, "span", { cls: "hv-faint", text: "–" });
				},
				sort: (m) => -(m.block.regeln?.length ?? 0),
			},
			{
				key: "faelle",
				label: "Störungsfälle",
				render: (td, m) => (m.faelle.length ? faelleLinks(td, m.faelle, env, ", ") : void el(td, "span", { cls: "hv-faint", text: "–" })),
				sort: (m) => -m.faelle.length,
			},
			{
				key: "luecken",
				label: "Lücken",
				render: (td, m) => {
					if (!m.block.luecken?.length) return void el(td, "span", { cls: "hv-faint", text: "–" });
					for (const l of m.block.luecken) el(td, "div", { cls: "hv-mon-line hv-mon-luecke", text: l });
				},
				sort: (m) => -(m.block.luecken?.length ?? 0),
			},
		];
		sortableTable(root, list, cols, state, "sortMonitoring", {
			tableClass: "hv-monitoring-table",
			initial: { key: "name", dir: 1 },
			rowClass: (m) => (errorCount(m.issues) ? "has-errors" : ""),
			tiebreak: (m) => m.note.path,
		});
		problemsSection(root, list.map((m) => ({ note: m.note, field: m.field, issues: m.issues })), env);
		return;
	}

	const reg = index.alarmregeln;
	if (!reg && ansicht !== "stoerungen") {
		emptyState(root, index.alarmregelnAll.length > 1 ? "Mehr als ein alarmregeln-Block: keiner zählt." : "Kein alarmregeln-Block gefunden.");
		return;
	}

	if (ansicht === "regeln" && reg) {
		const rows: RegelRow[] = reg.block.regeln;
		el(head, "span", { cls: "hv-subsection-title", text: plural(rows.length, "Regel", "Regeln") });
		const ohne = rows.filter((r) => r.quelle !== "watchdog" && !index.faelleByRegel.has(r.name)).length;
		el(head, "span", { cls: "hv-subsection-meta", text: ohne ? `${ohne} ohne Störungsfall` : "jede mit Störungsfall" });
		const schutzOf = (name: string) => reg.block.grundschutz.filter((g) => g.regeln.includes(name)).map((g) => g.name);
		const cols: Column<RegelRow>[] = [
			{ key: "name", label: "Regel", render: (td, r) => void el(td, "span", { cls: "hv-mono hv-strong", text: r.name }), sort: (r) => r.name.toLowerCase() },
			{
				key: "stufen",
				label: "Stufe",
				render: (td, r) => {
					for (const s of r.stufen) stufeBadge(td, s, index);
				},
				sort: (r) => Math.min(...r.stufen.map(rang)),
			},
			{ key: "quelle", label: "Quelle", render: (td, r) => void (td.textContent = r.quelle ?? "–"), sort: (r) => r.quelle ?? "" },
			{ key: "was", label: "Bedeutung", render: (td, r) => void (td.textContent = r.was ?? "–") },
			{
				key: "wo",
				label: "Komponenten",
				render: (td, r) => {
					const ks = index.komponentenByRegel.get(r.name) ?? [];
					ks.forEach((k, i) => {
						if (i) txt(td, ", ");
						env.link(td, k.note, k.note.name, "hv-ref");
					});
					const gs = schutzOf(r.name);
					if (gs.length) el(td, "div", { cls: "hv-faint", text: `Grundschutz ${gs.join(", ")}` });
				},
			},
			{
				key: "fall",
				label: "Störungsfall",
				render: (td, r) => {
					const f = index.faelleByRegel.get(r.name) ?? [];
					if (f.length) faelleLinks(td, f, env, ", ");
					else el(td, "span", { cls: "hv-faint", text: "–" });
				},
			},
		];
		sortableTable(root, rows, cols, state, "sortRegeln", { initial: { key: "name", dir: 1 }, tableClass: "hv-monitoring-table" });
		problemsSection(root, [{ note: reg.note, field: reg.field, issues: reg.issues }], env);
		return;
	}

	if (ansicht === "gatus" && reg) {
		const rows: CheckRow[] = reg.block.gatus.flatMap((g, i) => g.checks.map((name) => ({ name, gruppe: g.gruppe, stufe: g.stufe, key: String(i) })));
		el(head, "span", { cls: "hv-subsection-title", text: plural(rows.length, "Gatus-Check", "Gatus-Checks") });
		const ohne = rows.filter((r) => !index.komponenteByCheck.has(r.name)).length;
		el(head, "span", { cls: "hv-subsection-meta", text: ohne ? `${ohne} ohne Komponente` : "jeder mit Komponente" });
		const cols: Column<CheckRow>[] = [
			{ key: "name", label: "Check", render: (td, r) => void el(td, "span", { cls: "hv-strong", text: r.name }), sort: (r) => r.name.toLowerCase() },
			{ key: "stufe", label: "Stufe", render: (td, r) => void stufeBadge(td, r.stufe, index), sort: (r) => rang(r.stufe) },
			{
				key: "komponente",
				label: "Komponente",
				render: (td, r) => {
					const k = index.komponenteByCheck.get(r.name);
					if (k) env.link(td, k.note, k.note.name, "hv-ref");
					else el(td, "span", { cls: "hv-faint", text: "–" });
				},
				sort: (r) => index.komponenteByCheck.get(r.name)?.note.name.toLowerCase() ?? "",
			},
			{
				key: "fall",
				label: "Störungsfall",
				render: (td, r) => {
					const f = index.faelleByCheck.get(r.name) ?? [];
					if (f.length) faelleLinks(td, f, env, ", ");
					else el(td, "span", { cls: "hv-faint", text: "–" });
				},
			},
		];
		const groups = reg.block.gatus.map((g, i) => ({ key: String(i), label: `${g.gruppe} · ${g.stufe ?? "kein Alarm"}${g.nach ? ` nach ${g.nach}` : ""}` }));
		sortableTable(root, rows, cols, state, "sortGatus", { initial: { key: "name", dir: 1 }, tableClass: "hv-monitoring-table", groups: { list: groups, of: (r) => [r.key] } });
		return;
	}

	// Störungen
	const list = index.stoerungen.filter((s) => inPath(s.note.path));
	el(head, "span", { cls: "hv-subsection-title", text: plural(list.length, "Störungsfall", "Störungsfälle") });
	if (!list.length) return void emptyState(root, "Keine stoerung-Blöcke gefunden.");
	const cols: Column<StoerungEntry>[] = [
		{
			key: "titel",
			label: "Fall",
			render: (td, s) => {
				env.link(el(td, "div", "hv-name-cell"), s.note, s.block.titel ?? s.note.name, "hv-note-link hv-strong");
				issueMarker(td, s.issues, s.field, env);
			},
			sort: (s) => (s.block.titel ?? s.note.name).toLowerCase(),
		},
		{ key: "stufe", label: "Dringlichkeit", render: (td, s) => void stufeBadge(td, s.block.dringlichkeit, index), sort: (s) => rang(s.block.dringlichkeit) },
		{
			key: "symptome",
			label: "Woran man es merkt",
			render: (td, s) => {
				for (const x of s.block.symptome ?? []) el(td, "div", { cls: "hv-mon-line", text: x });
			},
		},
		{
			key: "alarme",
			label: "Alarme",
			render: (td, s) => {
				for (const a of s.block.alarme ?? []) el(td, "div", { cls: "hv-mon-line hv-mono", text: a });
				if (s.block.gatus?.length) el(td, "div", { cls: "hv-faint", text: `Gatus: ${s.block.gatus.join(", ")}` });
			},
		},
		{
			key: "komponenten",
			label: "Komponenten",
			render: (td, s) => {
				s.komponenten.forEach((k, i) => {
					if (i) txt(td, ", ");
					env.link(td, k.note, k.note.name, "hv-ref");
				});
			},
		},
	];
	sortableTable(root, list, cols, state, "sortStoerungen", {
		tableClass: "hv-monitoring-table",
		initial: { key: "stufe", dir: 1 },
		rowClass: (s) => (errorCount(s.issues) ? "has-errors" : ""),
		tiebreak: (s) => (s.block.titel ?? s.note.name).toLowerCase(),
	});
	problemsSection(root, list.map((s) => ({ note: s.note, field: s.field, issues: s.issues, label: s.block.titel })), env);
}
