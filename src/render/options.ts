/** Options of the code blocks, given as YAML inside the block. */
import { APP_PLATFORMS, APP_STATUSES, AppPlatform } from "../model/app";
import { BACKUP_SYSTEMS, BackupSystem } from "../model/backup";
import { isObject } from "../model/check";
import { ENERGY_KINDS, ENERGY_STATUSES, EnergyKind } from "../model/energy";
import { ENTRIES } from "../model/network";
import { HA_KINDS, HA_STATES, HaKind } from "../model/ha";
import { TASK_KINDS, TASK_RUNNERS, TaskKind, TaskRunnerKind } from "../model/tasks";

export interface CommonOptions {
	/** Folder filter; may also point outside the root folder. */
	path?: string;
}

export interface BackupsOptions extends CommonOptions {
	system?: BackupSystem[];
	group: boolean;
	jobs: boolean;
}

export interface ScheduleOptions extends CommonOptions {
	system?: BackupSystem[];
	jobs: boolean;
	view: "both" | "timeline" | "list";
	/** Scheduled tasks (host cron, k3s CronJobs, Komodo, app-internal) next to the backups */
	tasks: boolean;
	runner?: TaskRunnerKind[];
	backups: boolean;
}

export interface TasksOptions extends CommonOptions {
	runner?: TaskRunnerKind[];
	kind?: TaskKind[];
	group: boolean;
}

export type NetworkSection = "machines" | "apps" | "subnets" | "zigbee";

export interface NetworkOptions extends CommonOptions {
	show: NetworkSection[];
	entry?: string;
	runsOn?: string;
}

export interface CardBlockOptions {
	note?: string;
	network: boolean;
	backup: boolean;
	tasks: boolean;
	app: boolean;
	energy: boolean;
	ha: boolean;
	monitoring: boolean;
	/** Backups and tasks as compact rows; unset = compact on phones only. */
	compact?: boolean;
}

export interface AppsOptions extends CommonOptions {
	platform?: AppPlatform[];
	status?: string[];
	updates: boolean;
}

export interface EnergyOptions extends CommonOptions {
	site?: string[];
	kind?: EnergyKind[];
	status?: string[];
}

export type HaGroup = "category" | "area" | "label" | "kind" | "note" | "none";
export const HA_GROUPS: readonly HaGroup[] = ["category", "area", "label", "kind", "note", "none"];

export interface HaOptions extends CommonOptions {
	kind?: HaKind[];
	/** area ids, names or aliases */
	area?: string[];
	category?: string[];
	label?: string[];
	labelMode: "any" | "all";
	/** undefined = everything except orphaned */
	state?: string[];
	fixed: boolean;
	deviations: boolean;
	group: HaGroup;
	show: ("table" | "matrix")[];
}

export interface Parsed<T> {
	opts: T;
	problems: string[];
}

type Raw = Record<string, unknown>;

function asObject(raw: unknown, problems: string[]): Raw {
	if (raw === null || raw === undefined) return {};
	if (isObject(raw)) return raw;
	problems.push("Optionen müssen YAML-Schlüssel sein, z. B. system: dumps");
	return {};
}

function unknown(o: Raw, allowed: string[], problems: string[]): void {
	for (const k of Object.keys(o)) if (!allowed.includes(k)) problems.push(`unbekannte Option „${k}“ (erlaubt: ${allowed.join(", ")})`);
}

function list(v: unknown): unknown[] {
	return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
}

function strings<T extends string>(v: unknown, allowed: readonly T[], name: string, problems: string[]): T[] | undefined {
	if (v === undefined || v === null) return undefined;
	const out: T[] = [];
	for (const item of list(v)) {
		const s = String(item).trim();
		if ((allowed as readonly string[]).includes(s)) out.push(s as T);
		else problems.push(`${name}: „${s}“ unbekannt (erlaubt: ${allowed.join(", ")})`);
	}
	return out.length ? out : undefined;
}

function bool(v: unknown, name: string, fallback: boolean, problems: string[]): boolean {
	if (v === undefined || v === null) return fallback;
	if (typeof v === "boolean") return v;
	if (v === "ja" || v === "yes") return true;
	if (v === "nein" || v === "no") return false;
	problems.push(`${name}: true oder false erwartet`);
	return fallback;
}

function path(v: unknown, problems: string[]): string | undefined {
	if (v === undefined || v === null) return undefined;
	if (typeof v !== "string") {
		problems.push("path: Ordnerpfad als Text erwartet");
		return undefined;
	}
	return v.trim().replace(/^\/+|\/+$/g, "");
}

export function backupsOptions(raw: unknown): Parsed<BackupsOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["system", "path", "group", "jobs"], problems);
	return {
		opts: {
			system: strings(o.system, BACKUP_SYSTEMS, "system", problems),
			path: path(o.path, problems),
			group: bool(o.group, "group", true, problems),
			jobs: bool(o.jobs, "jobs", true, problems),
		},
		problems,
	};
}

export function scheduleOptions(raw: unknown): Parsed<ScheduleOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["system", "path", "jobs", "view", "tasks", "runner", "backups"], problems);
	const view = strings(o.view, ["both", "timeline", "list"] as const, "view", problems)?.[0] ?? "both";
	return {
		opts: {
			system: strings(o.system, BACKUP_SYSTEMS, "system", problems),
			path: path(o.path, problems),
			jobs: bool(o.jobs, "jobs", true, problems),
			view,
			tasks: bool(o.tasks, "tasks", true, problems),
			runner: strings(o.runner, TASK_RUNNERS, "runner", problems),
			backups: bool(o.backups, "backups", true, problems),
		},
		problems,
	};
}

export function tasksOptions(raw: unknown): Parsed<TasksOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["runner", "kind", "path", "group"], problems);
	return {
		opts: {
			runner: strings(o.runner, TASK_RUNNERS, "runner", problems),
			kind: strings(o.kind, TASK_KINDS, "kind", problems),
			path: path(o.path, problems),
			group: bool(o.group, "group", true, problems),
		},
		problems,
	};
}

export function networkOptions(raw: unknown): Parsed<NetworkOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["show", "path", "entry", "runs-on"], problems);
	const runsOn = o["runs-on"];
	return {
		opts: {
			show: strings(o.show, ["machines", "apps", "subnets", "zigbee"] as const, "show", problems) ?? ["machines", "apps", "subnets", "zigbee"],
			path: path(o.path, problems),
			entry: strings(o.entry, ENTRIES, "entry", problems)?.[0],
			runsOn: typeof runsOn === "string" && runsOn.trim() ? runsOn.trim() : undefined,
		},
		problems,
	};
}

export function cardOptions(raw: unknown): Parsed<CardBlockOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["note", "show", "compact"], problems);
	const show = strings(o.show, ["app", "energy", "network", "backup", "tasks", "ha", "monitoring"] as const, "show", problems);
	const compact = o.compact === undefined ? undefined : bool(o.compact, "compact", false, problems);
	let note: string | undefined;
	if (typeof o.note === "string") note = o.note.trim().replace(/^\[\[|\]\]$/g, "").split("|")[0];
	// YAML reads an unquoted [[Note]] as a nested list
	else if (Array.isArray(o.note) && Array.isArray(o.note[0])) note = String(o.note[0][0]);
	else if (o.note !== undefined) problems.push("note: Link oder Pfad erwartet, z. B. note: \"[[vm-docker-01]]\"");
	return {
		opts: {
			note,
			network: show ? show.includes("network") : true,
			backup: show ? show.includes("backup") : true,
			tasks: show ? show.includes("tasks") : true,
			app: show ? show.includes("app") : true,
			energy: show ? show.includes("energy") : true,
			ha: show ? show.includes("ha") : true,
			monitoring: show ? show.includes("monitoring") : true,
			compact,
		},
		problems,
	};
}

export function appsOptions(raw: unknown): Parsed<AppsOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["platform", "status", "updates", "path"], problems);
	return {
		opts: {
			platform: strings(o.platform, APP_PLATFORMS, "platform", problems),
			status: strings(o.status, APP_STATUSES, "status", problems),
			updates: bool(o.updates, "updates", false, problems),
			path: path(o.path, problems),
		},
		problems,
	};
}

export function energyOptions(raw: unknown): Parsed<EnergyOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["site", "kind", "status", "path"], problems);
	const sites = list(o.site)
		.map((v) => String(v).trim())
		.filter(Boolean);
	return {
		opts: {
			site: sites.length ? sites : undefined,
			kind: strings(o.kind, ENERGY_KINDS, "kind", problems),
			status: strings(o.status, ENERGY_STATUSES, "status", problems),
			path: path(o.path, problems),
		},
		problems,
	};
}

function texts(v: unknown): string[] | undefined {
	const out = list(v)
		.map((x) => String(x).trim())
		.filter(Boolean);
	return out.length ? out : undefined;
}

export function haOptions(raw: unknown): Parsed<HaOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["kind", "area", "category", "label", "label-mode", "state", "fixed", "deviations", "group", "show", "path"], problems);
	return {
		opts: {
			kind: strings(o.kind, HA_KINDS, "kind", problems),
			area: texts(o.area),
			category: texts(o.category),
			label: texts(o.label),
			labelMode: strings(o["label-mode"], ["any", "all"] as const, "label-mode", problems)?.[0] ?? "any",
			state: strings(o.state, HA_STATES, "state", problems),
			fixed: bool(o.fixed, "fixed", false, problems),
			deviations: bool(o.deviations, "deviations", false, problems),
			group: strings(o.group, HA_GROUPS, "group", problems)?.[0] ?? "kind",
			show: strings(o.show, ["table", "matrix"] as const, "show", problems) ?? ["table"],
			path: path(o.path, problems),
		},
		problems,
	};
}

export const MONITORING_VIEWS = ["komponenten", "regeln", "gatus", "stoerungen"] as const;
export type MonitoringView = (typeof MONITORING_VIEWS)[number];

export interface MonitoringOptions extends CommonOptions {
	ansicht?: MonitoringView;
	/** Komponenten: only those with gaps (`luecken`) */
	luecken: boolean;
}

export function monitoringOptions(raw: unknown): Parsed<MonitoringOptions> {
	const problems: string[] = [];
	const o = asObject(raw, problems);
	unknown(o, ["ansicht", "luecken", "path"], problems);
	let ansicht: MonitoringView | undefined;
	if (o.ansicht !== undefined) {
		if (typeof o.ansicht === "string" && (MONITORING_VIEWS as readonly string[]).includes(o.ansicht)) ansicht = o.ansicht as MonitoringView;
		else problems.push(`ansicht: erlaubt sind ${MONITORING_VIEWS.join(", ")}`);
	}
	return { opts: { ansicht, luecken: bool(o.luecken, "luecken", false, problems), path: path(o.path, problems) }, problems };
}
