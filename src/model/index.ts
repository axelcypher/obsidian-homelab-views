/**
 * Builds a vault-wide index from note frontmatter and adds the checks that need
 * more than one block: duplicate `id`, `copy-of` targets, duplicate resources
 * and hostnames, energy devices and their network addresses.
 */
import { Issue } from "./check";
import { BackupBlock, ParsedBackup, parseBackups, targetKey } from "./backup";
import { NO_CARD_ROLES, NetworkResource, ParsedResource, parseNetwork } from "./network";
import { ParsedTask, TaskBlock, parseTasks } from "./tasks";
import { ParsedApp, parseApps } from "./app";
import { ParsedEnergy, needsAddress, parseEnergy } from "./energy";
import { DOCUMENTED_DOMAINS, ParsedHa, automationNameProblems, domainOf, hasHelperName, haState, helperNameProblems, parseHa, parseHaName, scopeOf } from "./ha";
import { ParsedHaRegistry, categoryStatus, findArea, findLabel, isRoom, parseHaRegistry, roomOfCategory } from "./ha-registry";
import {
	ALARMREGELN_KEY,
	AlarmRegel,
	AlarmregelnBlock,
	GRUNDSCHUTZ_FUER_PLATTFORM,
	GatusGruppe,
	MONITORING_KEY,
	MonitoringBlock,
	Parsed,
	STOERUNG_KEY,
	StoerungBlock,
	linkName,
	parseAlarmregeln,
	parseMonitoring,
	parseStoerung,
} from "./monitoring";

export interface NoteRecord {
	path: string;
	frontmatter: Record<string, unknown> | null | undefined;
	/** Headings of the note (text after the #), for links from `ha` entries; undefined = unknown */
	headings?: string[];
}

export interface NoteRef {
	path: string;
	/** File name without folder and `.md` */
	name: string;
}

export interface BackupEntry extends ParsedBackup {
	note: NoteRef;
	/** Unique key within the index: `path#index` */
	key: string;
	/** Location of the copies (backup) or of what a job works on */
	target?: string;
	/** Set when `copy-of` resolves */
	original?: BackupEntry;
	copies: BackupEntry[];
}

export interface NetworkEntry extends ParsedResource {
	note: NoteRef;
	key: string;
}

export interface TaskEntry extends ParsedTask {
	note: NoteRef;
	key: string;
}

export interface AppEntry extends ParsedApp {
	note: NoteRef;
	key: string;
}

export interface EnergyEntry extends ParsedEnergy {
	note: NoteRef;
	key: string;
}

export interface HaEntry extends ParsedHa {
	note: NoteRef;
	key: string;
	/** The heading of the note the entry links to (`section`, else `name`), when found */
	heading?: string;
	/** Other entries that name this one in `uses` (or use this blueprint) */
	usedBy: HaEntry[];
}

export interface HaRegistryEntry extends ParsedHaRegistry {
	note: NoteRef;
	key: string;
}

export interface MonitoringEntry extends Parsed<MonitoringBlock> {
	note: NoteRef;
	key: string;
	/** Baseline sets that apply: `grundschutz` of the block, else the default of the app's platform */
	grundschutz: string[];
	/** True when `grundschutz` came from the platform, not from the block */
	grundschutzAuto: boolean;
	/** Cases of the compendium that name this component, one of its rules or one of its checks */
	faelle: StoerungEntry[];
}

export interface StoerungEntry extends Parsed<StoerungBlock> {
	note: NoteRef;
	key: string;
	/** Resolved `komponenten` (notes with a `monitoring` block) */
	komponenten: MonitoringEntry[];
}

export interface AlarmregelnEntry extends Parsed<AlarmregelnBlock> {
	note: NoteRef;
	key: string;
}

export interface NoteData {
	backups: BackupEntry[];
	network: NetworkEntry[];
	tasks: TaskEntry[];
	apps: AppEntry[];
	energy: EnergyEntry[];
	ha: HaEntry[];
	haRegistry?: HaRegistryEntry;
	monitoring?: MonitoringEntry[];
	stoerungen?: StoerungEntry[];
	alarmregeln?: AlarmregelnEntry[];
}

export interface HomelabIndex {
	backups: BackupEntry[];
	network: NetworkEntry[];
	tasks: TaskEntry[];
	apps: AppEntry[];
	energy: EnergyEntry[];
	ha: HaEntry[];
	/** All `ha-registry` blocks (more than one is an error) */
	haRegistries: HaRegistryEntry[];
	/** The registry the `ha` entries are checked against (only when there is exactly one) */
	haRegistry?: HaRegistryEntry;
	/** `ha` entries by entity id (only ids that occur once) */
	haByEntity: Map<string, HaEntry>;
	/** Blocks by `id` (only ids that occur once) */
	backupById: Map<string, BackupEntry>;
	/** Resources by name (all kinds) */
	networkByName: Map<string, NetworkEntry[]>;
	/** Energy devices by name (only names that occur once) */
	energyByName: Map<string, EnergyEntry>;
	byNote: Map<string, NoteData>;
	monitoring: MonitoringEntry[];
	stoerungen: StoerungEntry[];
	/** All `alarmregeln` blocks (more than one is an error) */
	alarmregelnAll: AlarmregelnEntry[];
	/** The catalog the other blocks are checked against (only when there is exactly one) */
	alarmregeln?: AlarmregelnEntry;
	regelByName: Map<string, AlarmRegel>;
	/** Gatus check name → its group in the catalog */
	gatusGruppe: Map<string, GatusGruppe>;
	/** Gatus check name → the component that lists it */
	komponenteByCheck: Map<string, MonitoringEntry>;
	/** Rule name → components that list it themselves */
	komponentenByRegel: Map<string, MonitoringEntry[]>;
	/** Rule name → cases of the compendium */
	faelleByRegel: Map<string, StoerungEntry[]>;
	/** Gatus check name → cases of the compendium */
	faelleByCheck: Map<string, StoerungEntry[]>;
}

export const BACKUP_KEY = "backup";
export const NETWORK_KEY = "network-flow";
export const TASKS_KEY = "tasks";
export const APP_KEY = "app";
export const ENERGY_KEY = "energy";
export const HA_KEY = "ha";
export const HA_REGISTRY_KEY = "ha-registry";
export { ALARMREGELN_KEY, MONITORING_KEY, STOERUNG_KEY };

export function noteRef(path: string): NoteRef {
	const file = path.split("/").pop() ?? path;
	return { path, name: file.replace(/\.md$/i, "") };
}

/** True for paths inside `_privat/` or `_private/`, which are never read. */
export function isPrivatePath(path: string): boolean {
	return path.split("/").some((seg) => seg === "_privat" || seg === "_private");
}

/** True for archived notes: a folder `_archive` or `_archiv` anywhere in the path. */
export function isArchivePath(path: string): boolean {
	return path.split("/").some((seg) => /^_archiv(e)?$/i.test(seg));
}

/** True when `path` lies in folder `folder` (or `folder` is empty = whole vault). */
export function inFolder(path: string, folder: string): boolean {
	const f = folder.trim().replace(/^\/+|\/+$/g, "");
	return f === "" || path === f || path.startsWith(f + "/");
}

export function hasHomelabData(fm: Record<string, unknown> | null | undefined): boolean {
	return (
		!!fm &&
		(fm[BACKUP_KEY] !== undefined ||
			fm[NETWORK_KEY] !== undefined ||
			fm[TASKS_KEY] !== undefined ||
			fm[APP_KEY] !== undefined ||
			fm[ENERGY_KEY] !== undefined ||
			fm[HA_KEY] !== undefined ||
			fm[HA_REGISTRY_KEY] !== undefined ||
			fm[MONITORING_KEY] !== undefined ||
			fm[STOERUNG_KEY] !== undefined ||
			fm[ALARMREGELN_KEY] !== undefined)
	);
}

export function buildIndex(records: NoteRecord[]): HomelabIndex {
	const index: HomelabIndex = {
		backups: [],
		network: [],
		tasks: [],
		apps: [],
		energy: [],
		ha: [],
		haRegistries: [],
		haByEntity: new Map(),
		backupById: new Map(),
		networkByName: new Map(),
		energyByName: new Map(),
		byNote: new Map(),
		monitoring: [],
		stoerungen: [],
		alarmregelnAll: [],
		regelByName: new Map(),
		gatusGruppe: new Map(),
		komponenteByCheck: new Map(),
		komponentenByRegel: new Map(),
		faelleByRegel: new Map(),
		faelleByCheck: new Map(),
	};

	const sorted = [...records].filter((r) => !isPrivatePath(r.path)).sort((a, b) => a.path.localeCompare(b.path));
	const headingsOf = new Map<string, string[] | undefined>();
	for (const rec of sorted) {
		const fm = rec.frontmatter;
		if (!hasHomelabData(fm) || !fm) continue;
		const note = noteRef(rec.path);
		const backups: BackupEntry[] = parseBackups(fm[BACKUP_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#${p.index}`,
			target: targetKey(p.block),
			copies: [],
		}));
		const network: NetworkEntry[] = parseNetwork(fm[NETWORK_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#nf${p.index}`,
		}));
		const tasks: TaskEntry[] = parseTasks(fm[TASKS_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#t${p.index}`,
		}));
		const apps: AppEntry[] = parseApps(fm[APP_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#a${p.index}`,
		}));
		const energy: EnergyEntry[] = parseEnergy(fm[ENERGY_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#e${p.index}`,
		}));
		const ha: HaEntry[] = parseHa(fm[HA_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#h${p.index}`,
			usedBy: [],
		}));
		const reg = parseHaRegistry(fm[HA_REGISTRY_KEY]);
		const haRegistry: HaRegistryEntry | undefined = reg ? { ...reg, note, key: `${note.path}#hr` } : undefined;
		index.backups.push(...backups);
		index.network.push(...network);
		index.tasks.push(...tasks);
		index.apps.push(...apps);
		index.energy.push(...energy);
		index.ha.push(...ha);
		if (haRegistry) index.haRegistries.push(haRegistry);
		const platform = apps.find((a) => a.block.platform)?.block.platform;
		const monitoring: MonitoringEntry[] = parseMonitoring(fm[MONITORING_KEY]).map((p) => ({
			...p,
			note,
			key: `${note.path}#m${p.index}`,
			grundschutz: p.block.grundschutz ?? (platform && GRUNDSCHUTZ_FUER_PLATTFORM[platform] ? [GRUNDSCHUTZ_FUER_PLATTFORM[platform]] : []),
			grundschutzAuto: p.block.grundschutz === undefined,
			faelle: [],
		}));
		const stoerungen: StoerungEntry[] = parseStoerung(fm[STOERUNG_KEY]).map((p) => ({ ...p, note, key: `${note.path}#s${p.index}`, komponenten: [] }));
		const alarmregeln: AlarmregelnEntry[] = parseAlarmregeln(fm[ALARMREGELN_KEY]).map((p) => ({ ...p, note, key: `${note.path}#ar${p.index}` }));
		index.monitoring.push(...monitoring);
		index.stoerungen.push(...stoerungen);
		index.alarmregelnAll.push(...alarmregeln);
		index.byNote.set(note.path, {
			backups,
			network,
			tasks,
			apps,
			energy,
			ha,
			...(haRegistry ? { haRegistry } : {}),
			...(monitoring.length ? { monitoring } : {}),
			...(stoerungen.length ? { stoerungen } : {}),
			...(alarmregeln.length ? { alarmregeln } : {}),
		});
		if (ha.length) headingsOf.set(note.path, rec.headings);
	}

	checkBackupIds(index);
	checkTaskIds(index);
	checkNetwork(index);
	checkAppNames(index);
	checkEnergy(index);
	checkHa(index, headingsOf);
	checkMonitoring(index);
	return index;
}

function pushMap<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const list = map.get(key);
	if (list) {
		if (!list.includes(value)) list.push(value);
	} else map.set(key, [value]);
}

/** Catalog, components and cases of the monitoring docs against each other. */
function checkMonitoring(index: HomelabIndex): void {
	if (index.alarmregelnAll.length > 1) {
		for (const e of index.alarmregelnAll) {
			const others = index.alarmregelnAll.filter((o) => o !== e).map(where).join(", ");
			issue(e, "", `es darf nur einen alarmregeln-Block geben, auch in ${others}; keiner zählt`);
		}
	}
	const reg = index.alarmregelnAll.length === 1 ? index.alarmregelnAll[0] : undefined;
	index.alarmregeln = reg;
	const stufen = new Set(reg?.block.stufen.map((s) => s.name) ?? []);
	const schutz = new Map((reg?.block.grundschutz ?? []).map((g) => [g.name, g]));
	if (reg) {
		for (const r of reg.block.regeln) index.regelByName.set(r.name, r);
		for (const g of reg.block.gatus) for (const ch of g.checks) if (!index.gatusGruppe.has(ch)) index.gatusGruppe.set(ch, g);
	}

	// Components: names against the catalog, each Gatus check at most once
	const byName = new Map<string, MonitoringEntry[]>();
	const checkOwners = new Map<string, MonitoringEntry[]>();
	for (const m of index.monitoring) {
		byName.set(m.note.name.toLowerCase(), [...(byName.get(m.note.name.toLowerCase()) ?? []), m]);
		const b = m.block;
		if (reg) {
			b.grundschutz?.forEach((g, i) => {
				if (!schutz.has(g)) issue(m, `grundschutz[${i}]`, `unbekannter Grundschutz ${g} (bekannt: ${[...schutz.keys()].join(", ") || "keiner"})`);
			});
			if (m.grundschutzAuto)
				for (const g of m.grundschutz)
					if (!schutz.has(g)) issue(m, "grundschutz", `unbekannter Grundschutz ${g} (Vorgabe der Plattform; bekannt: ${[...schutz.keys()].join(", ") || "keiner"})`);
			b.regeln?.forEach((r, i) => {
				if (!index.regelByName.has(r)) issue(m, `regeln[${i}]`, `Regel ${r} steht nicht in den Alarmregeln`);
			});
			b.gatus?.forEach((ch, i) => {
				if (!index.gatusGruppe.has(ch)) issue(m, `gatus[${i}]`, `Gatus-Check „${ch}“ steht nicht in den Alarmregeln`);
			});
		}
		for (const ch of b.gatus ?? []) pushMap(checkOwners, ch, m);
		for (const r of b.regeln ?? []) pushMap(index.komponentenByRegel, r, m);
	}
	for (const [ch, owners] of checkOwners) {
		if (owners.length === 1) {
			index.komponenteByCheck.set(ch, owners[0]);
			continue;
		}
		for (const m of owners) {
			const i = m.block.gatus?.indexOf(ch) ?? 0;
			const others = owners.filter((o) => o !== m).map(where).join(", ");
			issue(m, `gatus[${i}]`, `Gatus-Check „${ch}“ steht auch bei ${others}; ein Check gehört genau einer Komponente`);
		}
	}

	// Cases: alerts, checks, urgency and components
	for (const s of index.stoerungen) {
		const b = s.block;
		if (reg) {
			if (b.dringlichkeit && !stufen.has(b.dringlichkeit)) issue(s, "dringlichkeit", `${b.dringlichkeit} ist keine der Stufen (${[...stufen].join(", ")})`);
			b.alarme?.forEach((a, i) => {
				if (!index.regelByName.has(a)) issue(s, `alarme[${i}]`, `Regel ${a} steht nicht in den Alarmregeln`);
			});
			b.gatus?.forEach((ch, i) => {
				if (!index.gatusGruppe.has(ch)) issue(s, `gatus[${i}]`, `Gatus-Check „${ch}“ steht nicht in den Alarmregeln`);
			});
		}
		b.komponenten?.forEach((k, i) => {
			const target = linkName(k);
			const name = target.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() ?? "";
			let hits = byName.get(name) ?? [];
			if (target.includes("/")) hits = hits.filter((h) => h.note.path.replace(/\.md$/i, "").toLowerCase().endsWith(target.replace(/\.md$/i, "").toLowerCase()));
			if (hits.length === 1) {
				if (!s.komponenten.includes(hits[0])) s.komponenten.push(hits[0]);
			} else if (hits.length > 1) issue(s, `komponenten[${i}]`, `„${k}“ ist mehrdeutig, mit Pfad schreiben: ${hits.map((h) => h.note.path).join(", ")}`);
			else issue(s, `komponenten[${i}]`, `„${k}“: keine Notiz mit monitoring-Block`);
		});
		for (const a of b.alarme ?? []) pushMap(index.faelleByRegel, a, s);
		for (const ch of b.gatus ?? []) pushMap(index.faelleByCheck, ch, s);
	}

	// Cases per component: named directly, or by one of its own rules or checks
	for (const m of index.monitoring) {
		const add = (s: StoerungEntry) => {
			if (!m.faelle.includes(s)) m.faelle.push(s);
		};
		for (const s of index.stoerungen) if (s.komponenten.includes(m)) add(s);
		for (const r of m.block.regeln ?? []) for (const s of index.faelleByRegel.get(r) ?? []) add(s);
		for (const ch of m.block.gatus ?? []) for (const s of index.faelleByCheck.get(ch) ?? []) add(s);
	}

	// Completeness of the catalog: every rule watched somewhere and with a case, every check at a component
	if (!reg) return;
	const inSchutz = new Set(reg.block.grundschutz.flatMap((g) => g.regeln));
	reg.block.regeln.forEach((r, i) => {
		if (!index.komponentenByRegel.has(r.name) && !inSchutz.has(r.name)) issue(reg, `regeln[${i}]`, `Regel ${r.name} gehört zu keiner Komponente und keinem Grundschutz`);
		if (r.quelle !== "watchdog" && !index.faelleByRegel.has(r.name)) issue(reg, `regeln[${i}]`, `Regel ${r.name} hat keinen Fall im Störungs-Kompendium (stoerung.alarme)`);
	});
	reg.block.gatus.forEach((g, gi) => {
		g.checks.forEach((ch, i) => {
			if (!checkOwners.has(ch)) issue(reg, `gatus[${gi}].checks[${i}]`, `Gatus-Check „${ch}“ gehört zu keiner Komponente (monitoring.gatus)`);
		});
	});
}

/** Rules that watch a component: its own and those of its baseline sets (each once, own first). */
export function regelnOf(m: MonitoringEntry, index: HomelabIndex): { name: string; grundschutz?: string }[] {
	const out: { name: string; grundschutz?: string }[] = (m.block.regeln ?? []).map((name) => ({ name }));
	const seen = new Set(out.map((r) => r.name));
	for (const g of m.grundschutz) {
		const set = index.alarmregeln?.block.grundschutz.find((x) => x.name === g);
		for (const r of set?.regeln ?? []) {
			if (seen.has(r)) continue;
			seen.add(r);
			out.push({ name: r, grundschutz: g });
		}
	}
	return out;
}

function issue(entry: { issues: Issue[]; field: string }, field: string, message: string, severity: Issue["severity"] = "error") {
	entry.issues.push({ field: field ? `${entry.field}.${field}` : entry.field, message, severity });
}

function where(e: { note: NoteRef; field: string }): string {
	return `„${e.note.name}“ (${e.field})`;
}

function checkBackupIds(index: HomelabIndex): void {
	const byId = new Map<string, BackupEntry[]>();
	for (const e of index.backups) {
		const id = e.block.id;
		if (!id) continue;
		const list = byId.get(id) ?? [];
		list.push(e);
		byId.set(id, list);
	}
	for (const [id, list] of byId) {
		if (list.length === 1) {
			index.backupById.set(id, list[0]);
			continue;
		}
		for (const e of list) {
			const others = list.filter((o) => o !== e).map(where).join(", ");
			issue(e, "id", `doppelte id ${id}, auch in ${others}; keiner der Blöcke zählt`);
		}
	}
	for (const e of index.backups) {
		const ref = e.block.copyOf;
		if (!ref || ref === e.block.id) continue;
		if (byId.has(ref) && !index.backupById.has(ref)) {
			issue(e, "copy-of", `${ref} ist mehrdeutig (doppelte id)`);
			continue;
		}
		const original = index.backupById.get(ref);
		if (!original) {
			issue(e, "copy-of", `unbekannte id ${ref}`);
			continue;
		}
		if (original.block.type === "job") {
			issue(e, "copy-of", `${ref} ist ein Job, keine Sicherung`);
			continue;
		}
		e.original = original;
		original.copies.push(e);
	}
	for (const e of index.backups) {
		const chain = new Set<BackupEntry>();
		let at: BackupEntry | undefined = e.original;
		while (at && at !== e && !chain.has(at)) {
			chain.add(at);
			at = at.original;
		}
		if (at === e) issue(e, "copy-of", "die Kopien verweisen im Kreis aufeinander, keine ist das Original");
	}
}

function checkTaskIds(index: HomelabIndex): void {
	const byId = new Map<string, TaskEntry[]>();
	for (const e of index.tasks) {
		if (!e.block.id) continue;
		byId.set(e.block.id, [...(byId.get(e.block.id) ?? []), e]);
	}
	for (const [id, list] of byId) {
		if (list.length < 2) continue;
		for (const e of list) {
			const others = list.filter((o) => o !== e).map(where).join(", ");
			issue(e, "id", `doppelte id ${id}, auch in ${others}`);
		}
	}
}

function checkNetwork(index: HomelabIndex): void {
	const byKindName = new Map<string, NetworkEntry[]>();
	for (const e of index.network) {
		const name = e.res.name;
		if (!name) continue;
		const list = index.networkByName.get(name) ?? [];
		list.push(e);
		index.networkByName.set(name, list);
		if (e.res.kind && e.res.kind !== "zigbee") {
			const k = `${e.res.kind}:${name}`;
			byKindName.set(k, [...(byKindName.get(k) ?? []), e]);
		}
	}
	for (const list of byKindName.values()) {
		if (list.length < 2) continue;
		for (const e of list) {
			const others = list.filter((o) => o !== e).map(where).join(", ");
			issue(e, "name", `${e.res.kind} ${e.res.name} ist mehrfach beschrieben, auch in ${others}`, "warning");
		}
	}

	checkZigbee(index);

	// A hostname is duplicate when two apps name it with the same path, or both without a path. A fallback target
	// (schema 6) beside one main target is fine; a fallback without a main target at another app is a warning.
	const hosts = new Map<string, { entry: NetworkEntry; i: number; fallback: boolean }[]>();
	for (const e of index.network) {
		if (e.res.kind !== "app") continue;
		e.res.hostnames?.forEach((h, i) => {
			const k = `${h.name.toLowerCase()}|${h.path ?? ""}`;
			hosts.set(k, [...(hosts.get(k) ?? []), { entry: e, i, fallback: h.fallback === true }]);
		});
	}
	for (const all of hosts.values()) {
		for (const { entry, i } of all.filter((x) => x.fallback)) {
			if (!all.some((x) => !x.fallback && x.entry !== entry))
				issue(entry, `hostnames[${i}].fallback`, "Ausweichziel ohne Hauptziel bei einer anderen App", "warning");
		}
		const list = all.filter((x) => !x.fallback);
		const apps = new Set(list.map((x) => x.entry));
		if (apps.size < 2) continue;
		for (const { entry, i } of list) {
			const others = [...apps]
				.filter((a) => a !== entry)
				.map((a) => a.res.name ?? a.note.name)
				.join(", ");
			issue(entry, `hostnames[${i}].name`, `Hostname auch bei ${others} (gleicher Pfad)`, "warning");
		}
	}
}

/** `app`: one profile per app name over all notes. */
function checkAppNames(index: HomelabIndex): void {
	const byName = new Map<string, AppEntry[]>();
	for (const e of index.apps) if (e.block.name) byName.set(e.block.name, [...(byName.get(e.block.name) ?? []), e]);
	for (const list of byName.values()) {
		if (list.length < 2) continue;
		for (const e of list) issue(e, "name", `App ${e.block.name} hat auch einen Steckbrief in ${list.filter((o) => o !== e).map(where).join(", ")}`, "warning");
	}
}

/**
 * `energy`: names are unique over all notes; `attached-to` names another energy device;
 * a device reached over TCP/UDP has a network-flow device or machine of the same name (IP, MAC).
 */
function checkEnergy(index: HomelabIndex): void {
	const byName = new Map<string, EnergyEntry[]>();
	for (const e of index.energy) if (e.block.name) byName.set(e.block.name, [...(byName.get(e.block.name) ?? []), e]);
	for (const [name, list] of byName) {
		if (list.length === 1) {
			index.energyByName.set(name, list[0]);
			continue;
		}
		for (const e of list) issue(e, "name", `Gerät ${name} ist mehrfach beschrieben, auch in ${list.filter((o) => o !== e).map(where).join(", ")}`);
	}
	for (const e of index.energy) {
		const to = e.block.attachedTo;
		if (to && !byName.has(to)) issue(e, "attached-to", `kein Energiegerät namens ${to}`, "warning");
		const name = e.block.name;
		if (!name || !needsAddress(e.block)) continue;
		if (!energyAddressEntry(index, name)) issue(e, "name", `kein network-flow-Gerät namens ${name}; IP und MAC fehlen`, "warning");
	}
}

/** The network-flow device (or machine) that holds the address of energy device `name`. */
export function energyAddressEntry(index: HomelabIndex, name: string): NetworkEntry | undefined {
	const list = index.networkByName.get(name);
	return list?.find((e) => e.res.kind === "device") ?? list?.find((e) => e.res.kind === "machine");
}

/** Energy devices attached to `name` (`attached-to`). */
export function attachedDevices(index: HomelabIndex, name: string): EnergyEntry[] {
	return index.energy.filter((e) => e.block.attachedTo === name);
}

/** schema 5: IEEE unique over all notes; name unique per coordinator; one coordinator block per coordinator. */
function checkZigbee(index: HomelabIndex): void {
	const nodes = index.network.filter((e) => e.res.kind === "zigbee");
	const group = (key: (e: NetworkEntry) => string | undefined) => {
		const map = new Map<string, NetworkEntry[]>();
		for (const e of nodes) {
			const k = key(e);
			if (k !== undefined) map.set(k, [...(map.get(k) ?? []), e]);
		}
		return [...map.values()].filter((l) => l.length > 1);
	};
	const others = (list: NetworkEntry[], e: NetworkEntry) => list.filter((o) => o !== e).map(where).join(", ");
	for (const list of group((e) => e.res.ieee))
		for (const e of list) issue(e, "ieee", `IEEE ${e.res.ieee} steht auch in ${others(list, e)}`);
	for (const list of group((e) => (e.res.name && e.res.coordinator ? `${e.res.coordinator}\u0000${e.res.name}` : undefined)))
		for (const e of list) issue(e, "name", `${e.res.name} gibt es am Koordinator ${e.res.coordinator} mehrfach, auch in ${others(list, e)}`);
	for (const list of group((e) => (e.res.zigbeeRole === "coordinator" ? e.res.coordinator : undefined)))
		for (const e of list) issue(e, "role", `${e.res.coordinator} hat mehr als einen Block mit role: coordinator, auch in ${others(list, e)}`);
}

/** Heading text as compared for links: without backticks, emphasis and escapes, spaces collapsed, lower case. */
export function normalizeHeading(s: string): string {
	return s
		.replace(/\\(.)/g, "$1")
		.replace(/[`*]/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();
}

/**
 * The heading of a note matching `text`, or undefined. Without an exact match a single heading
 * that only adds a bracket counts too: „TTS/Broadcast abspielen (`script.tts_broadcast`)“.
 */
export function findHeading(headings: string[], text: string): string | undefined {
	const t = normalizeHeading(text);
	const exact = headings.find((h) => normalizeHeading(h) === t);
	if (exact || !t) return exact;
	const withBracket = headings.filter((h) => normalizeHeading(h).startsWith(`${t} (`));
	return withBracket.length === 1 ? withBracket[0] : undefined;
}

/**
 * `ha`: duplicates (entity, id per kind, blueprint path), the registry (exactly one; areas,
 * categories, labels, „Raum vor Funktion“), the naming scheme, undocumented prerequisites
 * (`uses`, `blueprint`) and the heading each entry links to.
 */
function checkHa(index: HomelabIndex, headingsOf: Map<string, string[] | undefined>): void {
	if (index.haRegistries.length > 1) {
		for (const r of index.haRegistries) {
			const others = index.haRegistries.filter((o) => o !== r).map((o) => `„${o.note.name}“`).join(", ");
			r.issues.push({ field: r.field, message: `nur eine Notiz darf ha-registry tragen, auch in ${others}; keine zählt`, severity: "error" });
		}
	} else if (index.haRegistries.length === 1) index.haRegistry = index.haRegistries[0];

	// duplicates over all notes
	const group = (key: (e: HaEntry) => string | undefined) => {
		const map = new Map<string, HaEntry[]>();
		for (const e of index.ha) {
			const k = key(e);
			if (k !== undefined) map.set(k, [...(map.get(k) ?? []), e]);
		}
		return map;
	};
	for (const [entity, list] of group((e) => e.block.entity)) {
		if (list.length === 1) {
			index.haByEntity.set(entity, list[0]);
			continue;
		}
		for (const e of list) issue(e, "entity", `${entity} steht auch in ${list.filter((o) => o !== e).map(where).join(", ")}`);
	}
	for (const list of group((e) => (e.block.id && e.block.kind ? `${e.block.kind}\u0000${e.block.id}` : undefined)).values()) {
		if (list.length < 2) continue;
		for (const e of list) issue(e, "id", `${e.block.kind}-id ${e.block.id} steht auch in ${list.filter((o) => o !== e).map(where).join(", ")}`);
	}
	const blueprints = new Map<string, HaEntry>();
	for (const [path, list] of group((e) => (e.block.kind === "blueprint" ? e.block.blueprint : undefined))) {
		if (list.length === 1) blueprints.set(path, list[0]);
		else for (const e of list) issue(e, "blueprint", `Blueprint ${path} ist mehrfach beschrieben, auch in ${list.filter((o) => o !== e).map(where).join(", ")}`);
	}

	// prerequisites and „Verwendet von“
	for (const e of index.ha) {
		e.block.uses?.forEach((u, i) => {
			const target = index.haByEntity.get(u);
			if (target && target !== e) target.usedBy.push(e);
			else if (!target && DOCUMENTED_DOMAINS.includes(domainOf(u)) && !index.ha.some((o) => o.block.entity === u))
				issue(e, `uses[${i}]`, `Voraussetzung ${u} ist nicht als ha-Eintrag dokumentiert`, "warning");
		});
		const bp = e.block.blueprint;
		if (bp && e.block.kind !== "blueprint") {
			const target = blueprints.get(bp);
			if (target) target.usedBy.push(e);
			else if (!index.ha.some((o) => o.block.kind === "blueprint" && o.block.blueprint === bp))
				issue(e, "blueprint", `Blueprint ${bp} ist nicht als ha-Eintrag (kind: blueprint) dokumentiert`, "warning");
		}
	}

	// headings the entries link to
	for (const e of index.ha) {
		const headings = headingsOf.get(e.note.path);
		const text = e.block.section ?? e.block.name;
		if (!text) continue;
		// Headings unknown (outside Obsidian): link to section or name as written.
		if (!headings) {
			e.heading = text.trim();
			continue;
		}
		e.heading = findHeading(headings, text);
		if (!e.heading) issue(e, e.block.section ? "section" : "name", `keine Überschrift „${text.trim()}“ in der Notiz; der Link führt ins Leere (section setzen)`, "warning");
	}

	const reg = index.haRegistry?.block;
	for (const e of index.ha) checkHaEntry(e, reg);
}

/** A warning about the live state of Home Assistant (see {@link Issue.deviation}). */
function deviation(e: HaEntry, field: string, message: string): void {
	e.issues.push({ field: field ? `${e.field}.${field}` : e.field, message, severity: "warning", deviation: true });
}

/** Naming scheme and registry checks of one entry (warnings). */
function checkHaEntry(e: HaEntry, reg: HaRegistryEntry["block"] | undefined): void {
	const b = e.block;
	if (haState(b) === "orphaned") return; // only left in the entity registry; nothing to name or sort
	const kind = b.kind;
	if (kind === "automation" && !b.labels?.length) deviation(e, "labels", "Automation ohne Labels");
	if (b.name && !b.legacyName) {
		const problems = kind === "automation" ? automationNameProblems(b.name) : hasHelperName(kind) ? helperNameProblems(b.name) : [];
		if (problems.length) deviation(e, "name", `Name weicht vom Schema ab: ${problems.join("; ")}`);
	}
	if (!reg) return;
	const scope = scopeOf(kind);
	const area = b.area ? findArea(reg, b.area) : undefined;
	if (b.area && !area) issue(e, "area", `Bereich „${b.area}“ steht nicht in ha-registry`, "warning");
	for (const [i, l] of (b.labels ?? []).entries()) if (!findLabel(reg, l)) issue(e, `labels[${i}]`, `Label „${l}“ steht nicht in ha-registry`, "warning");
	if (!scope) return;
	if (b.category) {
		const status = categoryStatus(reg, scope, b.category);
		if (status === "legacy") deviation(e, "category", `Altkategorie „${b.category}“, nicht neu verwenden`);
		else if (status === "unknown") issue(e, "category", `Kategorie „${b.category}“ steht nicht unter ha-registry.categories.${scope}`, "warning");
	}
	// Raum vor Funktion: a room area takes its room category; a room category needs that room as area
	const room = area && isRoom(reg, area, scope) ? area : undefined;
	const catRoom = b.category ? roomOfCategory(reg, scope, b.category) : undefined;
	if (room && b.category && categoryStatus(reg, scope, b.category) === "ok" && catRoom !== room)
		deviation(e, "category", catRoom ? `Kategorie ${catRoom.name} passt nicht zum Bereich ${room.name}` : `Bereich ist der Raum ${room.name}: Kategorie ${room.name} statt „${b.category}“ (Raum vor Funktion)`);
	else if (catRoom && !room) deviation(e, "area", b.area ? `Raum-Kategorie ${catRoom.name}, aber Bereich ${area?.name ?? b.area}` : `Raum-Kategorie ${catRoom.name} ohne Bereich`);
	// the area comes first in automation names
	if (kind === "automation" && b.name && !b.legacyName) {
		const parts = parseHaName(b.name);
		if (!parts) return;
		const first = parts.trigger.path[0];
		const firstArea = first ? findArea(reg, first) : undefined;
		if (room && firstArea !== room) deviation(e, "name", first ? `Name beginnt mit „${first}“, nicht mit dem Bereich ${room.name}` : `Bereich ${room.name} fehlt vorn im Namen`);
		else if (!room && firstArea && isRoom(reg, firstArea, scope) && firstArea !== area)
			deviation(e, "name", `Name beginnt mit dem Raum ${firstArea.name}, Bereich ist ${area?.name ?? "leer"}`);
	}
}

// ---------------------------------------------------------------------------
// Lookups used by renderers

export function errorCount(issues: Issue[]): number {
	return issues.filter((i) => i.severity === "error").length;
}

/** Display title of a block: `what`, else engine/format, else the job, else the id. */
export function backupTitle(b: BackupBlock): string {
	if (b.what) return b.what;
	if (b.type === "job" && b.job) return jobLabel(b.job);
	if (b.engine) return `${b.engine}-Dump`;
	if (b.format) return `Kopie (${b.format})`;
	return b.id ?? "ohne id";
}

/** Display title of a task: `what`, else the id. */
export function taskTitle(b: TaskBlock): string {
	return b.what ?? b.id ?? "ohne id";
}

export function jobLabel(job: string): string {
	return { prune: "Prune", verify: "Verify", gc: "Garbage Collection", sync: "Sync" }[job] ?? job;
}

/** Finds the note of a machine or cluster named `name` (for `runs-on` links). */
export function findResourceNote(index: HomelabIndex, name: string, kinds: NetworkResource["kind"][]): NoteRef | undefined {
	const list = index.networkByName.get(name);
	return list?.find((e) => kinds.includes(e.res.kind))?.note;
}

/**
 * Home subnet of a machine or device (Netzwerk-Grundregeln R1): `home` when set, else the
 * subnet with the lowest number (second octet) among its addresses and cards, leaving out
 * subnets whose role has no card (management, storage). Needs the subnets' `role` (schema 3);
 * undefined when nothing is known.
 */
export function homeSubnet(index: HomelabIndex, res: NetworkResource): { name: string; explicit: boolean } | undefined {
	if (res.home) return { name: res.home, explicit: true };
	const subnet = (name: string) => index.networkByName.get(name)?.find((e) => e.res.kind === "subnet")?.res;
	const names = new Set<string>();
	for (const a of res.addresses ?? []) if (a.subnet) names.add(a.subnet);
	for (const i of res.interfaces ?? []) if (i.subnet) names.add(i.subnet);
	let best: { name: string; n: number } | undefined;
	for (const name of names) {
		const s = subnet(name);
		if (!s?.role || NO_CARD_ROLES.includes(s.role)) continue;
		const n = Number(s.network?.split(".")[1] ?? NaN);
		const num = Number.isFinite(n) ? n : 999;
		if (!best || num < best.n) best = { name, n: num };
	}
	return best ? { name: best.name, explicit: false } : undefined;
}
