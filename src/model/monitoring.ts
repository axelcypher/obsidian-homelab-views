/**
 * Monitoring and alerting of the homelab, schema 1, defined by this plugin
 * (vault: homelab-docs/projects/homelab-views/Frontmatter für Monitoring.md):
 *
 * - `alarmregeln` (exactly one note, the catalog): severity levels with their way (push, mail) and repeat,
 *   all alert rules with their levels and source, the Gatus checks per group, and the baseline sets
 *   ("Grundschutz") that every app of a platform gets without listing them.
 * - `monitoring` (one per component note): which Gatus checks, rules and baseline sets watch the
 *   component, dashboards, and what is knowingly not watched (`luecken`).
 * - `stoerung` (one per note of the trouble compendium): a case with its urgency, the alerts and Gatus
 *   checks that lead to it, symptoms and the components it concerns.
 *
 * Names are kept in German like the other parts of this schema family the vault shows to Tobias.
 */
import { Checker, Issue, blocksOf, isObject, show } from "./check";

export const ALARMREGELN_KEY = "alarmregeln";
export const MONITORING_KEY = "monitoring";
export const STOERUNG_KEY = "stoerung";

export const REGEL_QUELLEN = ["metriken", "logs", "gatus", "extern", "watchdog"] as const;

/** Default baseline set by `app.platform` (used when the block has no `grundschutz`). */
export const GRUNDSCHUTZ_FUER_PLATTFORM: Record<string, string> = { k3s: "k3s-app", docker: "docker-app" };

export interface AlarmStufe {
	name: string;
	weg?: string;
	wiederholung?: string;
}

export interface AlarmRegel {
	name: string;
	stufen: string[];
	quelle?: string;
	was?: string;
}

export interface GatusGruppe {
	gruppe: string;
	stufe?: string;
	nach?: string;
	checks: string[];
}

export interface Grundschutz {
	name: string;
	was?: string;
	regeln: string[];
}

export interface AlarmregelnBlock {
	schema?: number;
	stufen: AlarmStufe[];
	regeln: AlarmRegel[];
	gatus: GatusGruppe[];
	grundschutz: Grundschutz[];
}

export interface DashboardLink {
	url: string;
	title?: string;
}

export interface MonitoringBlock {
	schema?: number;
	/** undefined = by platform of the note's app profile */
	grundschutz?: string[];
	gatus?: string[];
	regeln?: string[];
	dashboards?: DashboardLink[];
	luecken?: string[];
}

export interface StoerungBlock {
	schema?: number;
	titel?: string;
	dringlichkeit?: string;
	symptome?: string[];
	alarme?: string[];
	gatus?: string[];
	komponenten?: string[];
}

export interface Parsed<B> {
	index: number;
	field: string;
	block: B;
	issues: Issue[];
}

function schemaOne(raw: Record<string, unknown>, c: Checker): number | undefined {
	if (raw.schema === undefined || raw.schema === null) return void c.missing("schema");
	if (raw.schema !== 1) {
		if (typeof raw.schema === "number") c.error("schema", `Version ${raw.schema} ist unbekannt (bekannt: 1)`);
		else c.wrongType("schema", "die Zahl 1", raw.schema);
		return undefined;
	}
	return 1;
}

/** A frontmatter value that may only hold one block (a list with one block is fine). */
function single(value: unknown, key: string): { raw: unknown; field: string; index: number }[] {
	return blocksOf(value, key);
}

function dupes(list: string[] | undefined, c: Checker, key: string): void {
	if (!list) return;
	const seen = new Set<string>();
	list.forEach((v, i) => {
		if (seen.has(v)) c.error(`${key}[${i}]`, `${show(v)} steht doppelt`);
		seen.add(v);
	});
}

export function parseAlarmregeln(value: unknown): Parsed<AlarmregelnBlock>[] {
	return single(value, ALARMREGELN_KEY).map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const c = new Checker(issues, field);
		const block: AlarmregelnBlock = { stufen: [], regeln: [], gatus: [], grundschutz: [] };
		if (!isObject(raw)) {
			c.error("", `ein Block muss ein Objekt sein, ist ${show(raw)}`);
			return { index, field, block, issues };
		}
		c.unknownKeys(raw, ["schema", "stufen", "regeln", "gatus", "grundschutz"]);
		block.schema = schemaOne(raw, c);

		(c.list(raw, "stufen", { required: true, nonEmpty: true }) ?? []).forEach((s, i) => {
			const sc = c.child(`stufen[${i}]`);
			if (!isObject(s)) return sc.wrongType("", "ein Objekt", s);
			sc.unknownKeys(s, ["name", "weg", "wiederholung"]);
			const name = sc.str(s, "name", { required: true });
			const weg = sc.str(s, "weg");
			const wiederholung = sc.str(s, "wiederholung");
			if (name) block.stufen.push({ name, ...(weg ? { weg } : {}), ...(wiederholung ? { wiederholung } : {}) });
		});
		const stufen = new Set(block.stufen.map((s) => s.name));
		dupes(block.stufen.map((s) => s.name), c, "stufen");

		(c.list(raw, "regeln", { required: true }) ?? []).forEach((r, i) => {
			const rc = c.child(`regeln[${i}]`);
			if (!isObject(r)) return rc.wrongType("", "ein Objekt", r);
			rc.unknownKeys(r, ["name", "stufen", "quelle", "was"]);
			const name = rc.str(r, "name", { required: true });
			const st = rc.strList(r, "stufen", { required: true, nonEmpty: true }) ?? [];
			st.forEach((s, j) => {
				if (stufen.size && !stufen.has(s)) rc.error(`stufen[${j}]`, `${show(s)} ist keine der Stufen (${[...stufen].join(", ")})`);
			});
			const quelle = rc.str(r, "quelle", { required: true, oneOf: REGEL_QUELLEN });
			const was = rc.str(r, "was");
			if (name) block.regeln.push({ name, stufen: st, ...(quelle ? { quelle } : {}), ...(was ? { was } : {}) });
		});
		block.regeln.forEach((r, i) => {
			if (block.regeln.findIndex((o) => o.name === r.name) !== i) c.error(`regeln[${i}].name`, `${show(r.name)} steht doppelt`);
		});

		const allChecks = new Map<string, string>();
		(c.list(raw, "gatus") ?? []).forEach((g, i) => {
			const gc = c.child(`gatus[${i}]`);
			if (!isObject(g)) return gc.wrongType("", "ein Objekt", g);
			gc.unknownKeys(g, ["gruppe", "stufe", "nach", "checks"]);
			const gruppe = gc.str(g, "gruppe", { required: true });
			const stufe = gc.str(g, "stufe");
			if (stufe && stufen.size && !stufen.has(stufe)) gc.error("stufe", `${show(stufe)} ist keine der Stufen (${[...stufen].join(", ")})`);
			const nach = gc.str(g, "nach");
			const checks = gc.strList(g, "checks", { required: true }) ?? [];
			checks.forEach((ch, j) => {
				const other = allChecks.get(ch);
				if (other !== undefined) gc.error(`checks[${j}]`, `${show(ch)} steht schon in der Gruppe ${show(other)}`);
				else allChecks.set(ch, gruppe ?? "");
			});
			if (gruppe) block.gatus.push({ gruppe, ...(stufe ? { stufe } : {}), ...(nach ? { nach } : {}), checks });
		});

		const regelNamen = new Set(block.regeln.map((r) => r.name));
		(c.list(raw, "grundschutz") ?? []).forEach((g, i) => {
			const gc = c.child(`grundschutz[${i}]`);
			if (!isObject(g)) return gc.wrongType("", "ein Objekt", g);
			gc.unknownKeys(g, ["name", "was", "regeln"]);
			const name = gc.str(g, "name", { required: true });
			const was = gc.str(g, "was");
			const regeln = gc.strList(g, "regeln", { required: true, nonEmpty: true }) ?? [];
			regeln.forEach((r, j) => {
				if (!regelNamen.has(r)) gc.error(`regeln[${j}]`, `unbekannte Regel ${show(r)}`);
			});
			dupes(regeln, gc, "regeln");
			if (name) block.grundschutz.push({ name, ...(was ? { was } : {}), regeln });
		});
		dupes(block.grundschutz.map((g) => g.name), c, "grundschutz");
		return { index, field, block, issues };
	});
}

export function parseMonitoring(value: unknown): Parsed<MonitoringBlock>[] {
	return single(value, MONITORING_KEY).map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const c = new Checker(issues, field);
		const block: MonitoringBlock = {};
		if (!isObject(raw)) {
			c.error("", `ein Block muss ein Objekt sein, ist ${show(raw)}`);
			return { index, field, block, issues };
		}
		c.unknownKeys(raw, ["schema", "grundschutz", "gatus", "regeln", "dashboards", "luecken"], {
			logs: "Log-Regeln stehen wie alle Regeln unter regeln",
			alarme: "Alarmregeln stehen unter regeln",
			checks: "Gatus-Checks stehen unter gatus",
		});
		block.schema = schemaOne(raw, c);
		block.grundschutz = c.strList(raw, "grundschutz");
		block.gatus = c.strList(raw, "gatus");
		block.regeln = c.strList(raw, "regeln");
		dupes(block.gatus, c, "gatus");
		dupes(block.regeln, c, "regeln");
		const dash = c.list(raw, "dashboards");
		if (dash) {
			block.dashboards = [];
			dash.forEach((d, i) => {
				const dc = c.child(`dashboards[${i}]`);
				if (typeof d === "string" && /^https?:\/\//.test(d)) return void block.dashboards?.push({ url: d });
				if (!isObject(d)) return dc.wrongType("", "eine URL oder ein Objekt", d);
				dc.unknownKeys(d, ["url", "title"]);
				const url = dc.str(d, "url", { required: true });
				const title = dc.str(d, "title");
				if (url && !/^https?:\/\//.test(url)) return dc.error("url", `${show(url)}: erwartet http(s)://…`);
				if (url) block.dashboards?.push({ url, ...(title ? { title } : {}) });
			});
		}
		block.luecken = c.strList(raw, "luecken");
		if (!block.gatus?.length && !block.regeln?.length && !block.grundschutz?.length && !block.luecken?.length)
			c.warn("", "weder Checks noch Regeln noch Lücken: was überwacht die Komponente?");
		return { index, field, block, issues };
	});
}

export function parseStoerung(value: unknown): Parsed<StoerungBlock>[] {
	return single(value, STOERUNG_KEY).map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const c = new Checker(issues, field);
		const block: StoerungBlock = {};
		if (!isObject(raw)) {
			c.error("", `ein Block muss ein Objekt sein, ist ${show(raw)}`);
			return { index, field, block, issues };
		}
		c.unknownKeys(raw, ["schema", "titel", "dringlichkeit", "symptome", "alarme", "gatus", "komponenten"]);
		block.schema = schemaOne(raw, c);
		block.titel = c.str(raw, "titel", { required: true });
		block.dringlichkeit = c.str(raw, "dringlichkeit", { required: true });
		block.symptome = c.strList(raw, "symptome");
		block.alarme = c.strList(raw, "alarme");
		block.gatus = c.strList(raw, "gatus");
		block.komponenten = c.strList(raw, "komponenten");
		dupes(block.alarme, c, "alarme");
		dupes(block.gatus, c, "gatus");
		dupes(block.komponenten, c, "komponenten");
		if (!block.alarme?.length && !block.gatus?.length && !block.symptome?.length) c.error("", "braucht alarme, gatus oder symptome: woran erkennt man den Fall?");
		return { index, field, block, issues };
	});
}

/** Link target of a component or case: note name without `[[ ]]` and alias. */
export function linkName(v: string): string {
	return v
		.replace(/^\[\[|\]\]$/g, "")
		.split("|")[0]
		.split("#")[0]
		.trim();
}
