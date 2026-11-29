/**
 * Frontmatter key `ha`, schema 1: Home Assistant configs – automations, scripts, helpers,
 * timers, scenes, groups, blueprints and template entities
 * (vault: homelab-docs/projects/homelab-views/Frontmatter für HA-Configs.md).
 *
 * One entry per config, in the note that holds its YAML block. The YAML stays in the text of
 * the note; the frontmatter only says what the config is, where it belongs (area, category,
 * labels) and what it depends on. The naming rules of the vault note
 * `benennung-kategorien-labels` are checked here (syntax) and in the index (against `ha-registry`).
 */
import { Checker, Issue, blocksOf, dateText, isObject, show } from "./check";

export const HA_KINDS = ["automation", "script", "helper", "timer", "scene", "group", "blueprint", "template"] as const;
export type HaKind = (typeof HA_KINDS)[number];

export const HA_STATES = ["active", "disabled", "orphaned", "planned"] as const;
export type HaState = (typeof HA_STATES)[number];

export const HA_MODES = ["single", "restart", "queued", "parallel"] as const;
export const HA_SOURCES = ["ui", "package", "alarmo"] as const;

/** Category scopes of Home Assistant (a config has at most one category per scope). */
export const HA_SCOPES = ["automation", "script", "scene", "helper"] as const;
export type HaScope = (typeof HA_SCOPES)[number];

/** Domains of the helpers created under Settings › Helpers (and in YAML/packages). */
export const HELPER_DOMAINS: readonly string[] = [
	"input_boolean", "input_number", "input_text", "input_select", "input_datetime", "input_button", "counter", "schedule",
];
/** Domains a group helper can have (old-style `group.` and the platform groups). */
export const GROUP_DOMAINS: readonly string[] = [
	"group", "binary_sensor", "button", "cover", "event", "fan", "light", "lock", "media_player", "notify", "sensor", "switch",
];
/** Domains whose entities should be documented as an `ha` entry when another config uses them. */
export const DOCUMENTED_DOMAINS: readonly string[] = ["automation", "script", "scene", "timer", "group", ...HELPER_DOMAINS];

export const ENTITY_PATTERN = /^[a-z_]+\.[a-z0-9_]+$/;

export interface HaBlock {
	schema?: number;
	kind?: HaKind;
	name?: string;
	entity?: string;
	id?: string;
	what?: string;
	area?: string;
	category?: string;
	labels?: string[];
	/** kept even when invalid, for display; absent = active */
	state?: string;
	mode?: string;
	source?: string;
	file?: string;
	/** path of the blueprint an automation/script uses, or the own path of `kind: blueprint` */
	blueprint?: string;
	triggers?: string[];
	uses?: string[];
	devices?: string[];
	fixed?: boolean;
	hidden?: boolean;
	legacyName?: boolean;
	section?: string;
	changed?: string;
	checkpoint?: string;
	/** `issues` in the frontmatter: known logic problems (not validation issues) */
	knownIssues?: string[];
}

export interface ParsedHa {
	index: number;
	/** `ha` or `ha[2]` */
	field: string;
	block: HaBlock;
	issues: Issue[];
}

const HA_FIELDS = [
	"schema", "kind", "name", "entity", "id", "what", "area", "category", "labels", "state", "mode", "source", "file",
	"blueprint", "triggers", "uses", "devices", "fixed", "hidden", "legacy-name", "section", "changed", "checkpoint", "issues",
] as const;

const HINTS: Record<string, string> = {
	alias: "heißt hier name",
	description: "heißt hier what",
	entity_id: "heißt hier entity",
	"entity-id": "heißt hier entity",
	label: "heißt labels (eine Liste)",
	areas: "heißt area (ein Bereich)",
	trigger: "heißt triggers (Kurzform als Liste von Texten)",
	actions: "der YAML-Block gehört in den Text der Notiz",
	action: "der YAML-Block gehört in den Text der Notiz",
	conditions: "der YAML-Block gehört in den Text der Notiz",
	condition: "der YAML-Block gehört in den Text der Notiz",
	sequence: "der YAML-Block gehört in den Text der Notiz",
	variables: "der YAML-Block gehört in den Text der Notiz",
	use_blueprint: "heißt hier blueprint (Pfad des Blueprints)",
	schedule: "zeitgesteuert? Auslöser kurz unter triggers, z. B. „time 12:00“; einen Wochenplan gibt es für HA-Configs nicht",
	icon: "Icons gehören nicht in die Doku; die Karte zeigt ein Icon je kind",
	legacy_name: "heißt legacy-name",
	device_id: "Geräte unter devices als „Raum/Gerät“",
};

/** Category scope of a kind; blueprints have no category. */
export function scopeOf(kind: string | undefined): HaScope | undefined {
	switch (kind) {
		case "automation":
			return "automation";
		case "script":
			return "script";
		case "scene":
			return "scene";
		case "helper":
		case "timer":
		case "group":
		case "template":
			return "helper";
		default:
			return undefined;
	}
}

export function domainOf(entity: string): string {
	return entity.includes(".") ? entity.slice(0, entity.indexOf(".")) : "";
}

/** Whether an entity domain fits the kind (`template` takes any domain). */
export function domainFits(kind: HaKind, domain: string): boolean {
	switch (kind) {
		case "automation":
		case "script":
		case "timer":
		case "scene":
			return domain === kind;
		case "helper":
			return HELPER_DOMAINS.includes(domain);
		case "group":
			return GROUP_DOMAINS.includes(domain);
		case "template":
			return true;
		case "blueprint":
			return false;
	}
}

function expectedDomain(kind: HaKind): string {
	switch (kind) {
		case "helper":
			return "input_*., counter. oder schedule.";
		case "group":
			return "group., light., switch., binary_sensor., cover., fan., lock., media_player., sensor., …";
		default:
			return `${kind}.`;
	}
}

/** Parses the value of the frontmatter key `ha` (one object or a list of objects). */
export function parseHa(value: unknown): ParsedHa[] {
	return blocksOf(value, "ha").map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const block = validateHaBlock(raw, new Checker(issues, field));
		return { index, field, block, issues };
	});
}

export function validateHaBlock(raw: unknown, c: Checker): HaBlock {
	const block: HaBlock = {};
	if (!isObject(raw)) {
		c.error("", `ein Eintrag muss ein Objekt sein, ist ${show(raw)}`);
		return block;
	}
	c.unknownKeys(raw, HA_FIELDS, HINTS);

	if (raw.schema === undefined || raw.schema === null) c.missing("schema");
	else if (raw.schema !== 1) {
		if (typeof raw.schema === "number") c.error("schema", `Version ${raw.schema} ist unbekannt (bekannt: 1)`);
		else c.wrongType("schema", "die Zahl 1", raw.schema);
	} else block.schema = 1;

	const kindRaw = c.str(raw, "kind", { required: true, oneOf: HA_KINDS });
	const kind = kindRaw && (HA_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as HaKind) : undefined;
	if (kind) block.kind = kind;

	block.name = c.str(raw, "name", { required: true });
	block.what = c.str(raw, "what", { required: true });

	// entity: required except for blueprints, which have none
	if (kind === "blueprint") {
		if (raw.entity !== undefined) c.error("entity", "Blueprints haben keine Entität; ihr Pfad steht unter blueprint");
	} else {
		const entity = c.str(raw, "entity", { required: !!kind, pattern: ENTITY_PATTERN, patternMsg: "erwartet eine Entity-ID, z. B. automation.kuche_fenster_heizung" });
		if (entity && ENTITY_PATTERN.test(entity)) {
			block.entity = entity;
			if (kind && !domainFits(kind, domainOf(entity))) c.error("entity", `${show(entity)} passt nicht zu kind ${kind} (erwartet ${expectedDomain(kind)})`);
		}
	}

	// id: config id from automations.yaml/scripts.yaml; a number means YAML read it unquoted
	if (typeof raw.id === "number") c.error("id", `${raw.id} ohne Anführungszeichen: YAML liest eine Zahl; id: "${raw.id}" schreiben`);
	else {
		const required = kind === "automation" || kind === "script";
		block.id = c.str(raw, "id", { required });
	}

	block.area = c.str(raw, "area");
	block.category = c.str(raw, "category");
	if (block.category && kind === "blueprint") c.error("category", "Blueprints haben keine Kategorie");
	const labels = c.strList(raw, "labels");
	if (labels) block.labels = labels;

	block.state = c.str(raw, "state", { oneOf: HA_STATES });
	const mode = c.str(raw, "mode", { oneOf: HA_MODES });
	if (mode && kind && kind !== "automation" && kind !== "script") c.error("mode", "mode gibt es nur bei Automationen und Skripten");
	else block.mode = mode;

	if (raw.source === "blueprint") c.error("source", "aus einem Blueprint erzeugt? Den Pfad unter blueprint eintragen, source bleibt ui");
	const source = raw.source === "blueprint" ? undefined : c.str(raw, "source", { oneOf: HA_SOURCES });
	block.source = source;
	block.file = c.str(raw, "file");
	if (source === "package" && !block.file) c.error("file", "Pflichtfeld bei source: package, z. B. packages/wohnzimmer.yaml");

	const blueprint = c.str(raw, "blueprint");
	if (kind === "blueprint" && !blueprint) c.missing("blueprint", ": Pfad des Blueprints, z. B. axelcypher/action_switch_hue_dimmer.yaml");
	else if (blueprint && kind && kind !== "automation" && kind !== "script" && kind !== "blueprint")
		c.error("blueprint", "nur bei Automationen und Skripten (genutzter Blueprint) und bei kind: blueprint (eigener Pfad)");
	else block.blueprint = blueprint;

	const triggers = c.strList(raw, "triggers");
	if (triggers && kind && kind !== "automation" && kind !== "blueprint" && kind !== "template")
		c.error("triggers", "Auslöser gibt es nur bei Automationen, Blueprints und Template-Entitäten");
	else if (triggers) block.triggers = triggers;

	const uses = c.strList(raw, "uses", { pattern: ENTITY_PATTERN, patternMsg: "erwartet eine Entity-ID, z. B. script.wecker_schlafzimmer" });
	if (uses) block.uses = uses;
	const devices = c.strList(raw, "devices");
	if (devices) block.devices = devices;

	block.fixed = c.bool(raw, "fixed");
	block.hidden = c.bool(raw, "hidden");
	block.legacyName = c.bool(raw, "legacy-name");
	block.section = c.str(raw, "section");
	block.changed = dateText(c, raw, "changed");
	block.checkpoint = c.str(raw, "checkpoint");
	const known = c.strList(raw, "issues");
	if (known) block.knownIssues = known;
	return block;
}

// ---------------------------------------------------------------------------
// Naming scheme `Bereich/Auslöser@ZUSTAND >> Ziel@ZUSTAND`

export interface HaNameSide {
	/** levels before the subject (area, device, person); only on the trigger side */
	path: string[];
	subject: string;
	state?: string;
}

export interface HaNameParts {
	trigger: HaNameSide;
	target: HaNameSide;
}

/** `/` separates levels, except in a German hyphen ellipsis like „Fenster-/Türsensor“. */
const LEVEL_SEP = /(?<!-)\//;

function side(text: string, levels: boolean): HaNameSide {
	const t = text.trim();
	const segs = levels ? t.split(LEVEL_SEP).map((s) => s.trim()) : [t];
	const last = segs.pop() ?? "";
	const at = last.lastIndexOf("@");
	const state = at >= 0 ? last.slice(at + 1).trim() : "";
	return { path: segs.filter(Boolean), subject: at >= 0 && state ? last.slice(0, at).trim() : last, ...(at >= 0 && state ? { state } : {}) };
}

/** Splits a name with exactly one `>>` into trigger and target; undefined otherwise. */
export function parseHaName(name: string): HaNameParts | undefined {
	const parts = name.split(">>");
	if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return undefined;
	return { trigger: side(parts[0], true), target: side(parts[1], false) };
}

/** Syntax problems of an automation name (warnings); empty when it follows the scheme. */
export function automationNameProblems(name: string): string[] {
	const out: string[] = [];
	if (name !== name.trim()) out.push("Leerzeichen am Anfang oder Ende");
	if (/\S\s{2,}\S/.test(name)) out.push("doppeltes Leerzeichen");
	const arrows = name.split(">>").length - 1;
	if (arrows === 0) {
		out.push(/(^|[^>])>([^>]|$)/.test(name) ? "einfaches „>“ statt „ >> “" : "kein „ >> “ zwischen Auslöser und Ziel");
	} else if (arrows > 1) out.push("mehr als ein „>>“");
	else {
		if (!/(^|\s)>>(\s|$)/.test(name) || /\S>>|>>\S/.test(name)) out.push("„>>“ ohne Leerzeichen davor oder danach");
		const [a, b] = name.split(">>");
		if (!a.trim()) out.push("Auslöser fehlt vor „>>“");
		if (!b.trim()) out.push("Ziel fehlt nach „>>“");
	}
	for (const part of name.split(">>")) {
		const at = part.lastIndexOf("@");
		if (at < 0) continue;
		const state = part.slice(at + 1).trim();
		if (!state) out.push("leerer Zustand nach „@“");
		else if (/\p{Ll}/u.test(state)) out.push(`Zustand „@${state}“ nicht in Großbuchstaben`);
	}
	return out;
}

/** Helpers and groups are named `Bereich/Name`. */
export function helperNameProblems(name: string): string[] {
	const out: string[] = [];
	if (name !== name.trim()) out.push("Leerzeichen am Anfang oder Ende");
	const segs = name.trim().split("/");
	if (segs.length < 2 || segs.some((s) => !s.trim())) out.push("nicht nach „Bereich/Name“ aufgebaut");
	return out;
}

/** Whether the kind's name is checked as a helper name. */
export function hasHelperName(kind: string | undefined): boolean {
	return kind === "helper" || kind === "timer" || kind === "group";
}

/** Effective state (`active` when not set). */
export function haState(b: HaBlock): string {
	return b.state ?? "active";
}
