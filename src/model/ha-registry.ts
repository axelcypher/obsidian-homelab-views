/**
 * Frontmatter key `ha-registry`, schema 1: the areas, categories (per scope) and labels that
 * exist in Home Assistant – the basis for checking `ha` entries
 * (vault: homelab-docs/projects/homelab-views/Frontmatter für HA-Configs.md).
 * Exactly one note carries it (`benennung-kategorien-labels`); Smarthome keeps it in sync
 * with the area, category and label registries of Home Assistant.
 */
import { Checker, Issue, dateText, isObject, show } from "./check";
import { HA_SCOPES, HaScope } from "./ha";

export interface HaArea {
	id: string;
	name: string;
	aliases: string[];
}

export interface HaLabel {
	id: string;
	name?: string;
	icon?: string;
	color?: string;
}

export interface HaRegistryBlock {
	schema?: number;
	checked?: string;
	areas: HaArea[];
	/** `automation`, `automation-legacy`, `script`, … → category names */
	categories: Record<string, string[]>;
	labels: HaLabel[];
}

export interface ParsedHaRegistry {
	field: string;
	block: HaRegistryBlock;
	issues: Issue[];
}

export const HA_REGISTRY_FIELD = "ha-registry";
const REGISTRY_KEYS = ["schema", "checked", "areas", "categories", "labels"] as const;
const CATEGORY_KEYS: readonly string[] = HA_SCOPES.flatMap((s) => [s, `${s}-legacy`]);

/** Parses the value of `ha-registry` (one object). */
export function parseHaRegistry(value: unknown): ParsedHaRegistry | undefined {
	if (value === undefined || value === null) return undefined;
	const issues: Issue[] = [];
	const c = new Checker(issues, HA_REGISTRY_FIELD);
	const block: HaRegistryBlock = { areas: [], categories: {}, labels: [] };
	if (!isObject(value)) {
		c.error("", `muss ein Objekt sein (genau eine Prüfgrundlage), ist ${show(value)}`);
		return { field: HA_REGISTRY_FIELD, block, issues };
	}
	c.unknownKeys(value, REGISTRY_KEYS, { helpers: "Helfer-Kategorien stehen unter categories.helper", floors: "Etagen werden nicht geprüft" });
	if (value.schema === undefined || value.schema === null) c.missing("schema");
	else if (value.schema !== 1) c.error("schema", `${show(value.schema)}: bekannt ist nur 1`);
	else block.schema = 1;
	block.checked = dateText(c, value, "checked");

	const areas = c.list(value, "areas");
	const ids = new Set<string>();
	areas?.forEach((a, i) => {
		const ac = c.child(`areas[${i}]`);
		if (!isObject(a)) return ac.wrongType("", "ein Objekt { id, name, alias }", a);
		ac.unknownKeys(a, ["id", "name", "alias"], { aliases: "heißt alias (Text oder Liste)", floor: "Etagen werden nicht geprüft" });
		const id = ac.str(a, "id", { required: true, pattern: /^[a-z0-9_]+$/, patternMsg: "Bereichs-ID aus HA, z. B. wohnzimmer" });
		const name = ac.str(a, "name", { required: true });
		let aliases: string[] = [];
		if (typeof a.alias === "string") aliases = a.alias.trim() ? [a.alias.trim()] : [];
		else if (a.alias !== undefined) aliases = ac.strList(a, "alias") ?? [];
		if (!id || !name) return;
		if (ids.has(id)) return ac.error("id", `Bereich ${id} steht doppelt`);
		ids.add(id);
		block.areas.push({ id, name, aliases });
	});

	const cats = c.obj(value, "categories");
	if (cats) {
		const cc = c.child("categories");
		cc.unknownKeys(cats, CATEGORY_KEYS, { helpers: "heißt helper", automations: "heißt automation", scripts: "heißt script" });
		for (const key of CATEGORY_KEYS) {
			const list = cc.strList(cats, key);
			if (list) block.categories[key] = list;
		}
	}

	const labels = c.list(value, "labels");
	const labelIds = new Set<string>();
	labels?.forEach((l, i) => {
		const lc = c.child(`labels[${i}]`);
		if (!isObject(l)) return lc.wrongType("", "ein Objekt { id, name, icon, color }", l);
		lc.unknownKeys(l, ["id", "name", "icon", "color"], { description: "Beschreibungen stehen in der Tabelle der Notiz" });
		const id = lc.str(l, "id", { required: true, pattern: /^[a-z0-9_]+$/, patternMsg: "Label-ID aus HA, z. B. beleuchtung" });
		if (!id) return;
		if (labelIds.has(id)) return lc.error("id", `Label ${id} steht doppelt`);
		labelIds.add(id);
		const name = lc.str(l, "name");
		const icon = lc.str(l, "icon");
		const color = lc.str(l, "color");
		block.labels.push({ id, ...(name ? { name } : {}), ...(icon ? { icon } : {}), ...(color ? { color } : {}) });
	});
	return { field: HA_REGISTRY_FIELD, block, issues };
}

const norm = (s: string) => s.trim().toLowerCase();

/** Finds an area by id, name or alias (case-insensitive). */
export function findArea(reg: HaRegistryBlock, value: string): HaArea | undefined {
	const v = norm(value);
	return reg.areas.find((a) => a.id === v || norm(a.name) === v || a.aliases.some((x) => norm(x) === v));
}

/** Categories of a scope; `legacy` ones may exist but must not be used for new configs. */
export function categoryStatus(reg: HaRegistryBlock, scope: HaScope, category: string): "ok" | "legacy" | "unknown" | "no-scope" {
	const cur = reg.categories[scope];
	const old = reg.categories[`${scope}-legacy`];
	if (!cur && !old) return "no-scope";
	const v = norm(category);
	if (cur?.some((x) => norm(x) === v)) return "ok";
	if (old?.some((x) => norm(x) === v)) return "legacy";
	return "unknown";
}

/** An area is a room (for the rule „Raum vor Funktion“) when the scope has a category with its name. */
export function isRoom(reg: HaRegistryBlock, area: HaArea, scope: HaScope): boolean {
	const n = norm(area.name);
	return !!reg.categories[scope]?.some((x) => norm(x) === n);
}

/** The room (area) whose name equals the category, if any. */
export function roomOfCategory(reg: HaRegistryBlock, scope: HaScope, category: string): HaArea | undefined {
	const v = norm(category);
	const area = reg.areas.find((a) => norm(a.name) === v);
	return area && isRoom(reg, area, scope) ? area : undefined;
}

export function findLabel(reg: HaRegistryBlock, id: string): HaLabel | undefined {
	return reg.labels.find((l) => l.id === id);
}

/** Home Assistant label colours mapped to the Obsidian palette. */
const LABEL_COLORS: Record<string, string> = {
	red: "red",
	pink: "pink",
	purple: "purple",
	"deep-purple": "purple",
	indigo: "blue",
	blue: "blue",
	"light-blue": "cyan",
	cyan: "cyan",
	teal: "cyan",
	green: "green",
	"light-green": "green",
	lime: "green",
	yellow: "yellow",
	amber: "yellow",
	orange: "orange",
	"deep-orange": "orange",
	brown: "orange",
	primary: "blue",
	accent: "orange",
};

export function labelColor(l: HaLabel | undefined): string | undefined {
	return l?.color ? LABEL_COLORS[l.color.toLowerCase()] : undefined;
}
