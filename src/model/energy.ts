/**
 * Frontmatter key `energy`, schema 1: devices of the energy system (inverters, batteries,
 * meters, wallboxes) and the gateways they are reached through
 * (vault: homelab-docs/projects/homelab-views/Frontmatter für Energiegeräte.md).
 *
 * A block says what a device is and how it is read (Modbus unit, function code, ports).
 * Where it sits in the network (IP, MAC, subnet) stays in the `network-flow` block
 * (`kind: device`) with the same `name`; nothing is written twice.
 */
import { Checker, Issue, Raw, blocksOf, dateText, isObject, show, versionText } from "./check";

export const ENERGY_KINDS = ["inverter", "inverter-hybrid", "battery", "meter", "wallbox", "gateway", "other"] as const;
export type EnergyKind = (typeof ENERGY_KINDS)[number];

export const ENERGY_STATUSES = ["active", "offline", "retired", "unknown"] as const;
export type EnergyStatus = (typeof ENERGY_STATUSES)[number];

export const ENERGY_PROTOCOLS = ["modbus-tcp", "modbus-rtu-over-tcp", "modbus-rtu", "speedwire", "http", "https", "other"] as const;
export const ENERGY_ACCESS = ["read", "read-write"] as const;

/** Protocols that address a Modbus unit. */
export const MODBUS_PROTOCOLS: readonly string[] = ["modbus-tcp", "modbus-rtu-over-tcp", "modbus-rtu"];
/** Protocols over TCP/UDP: they need a port, and the device needs a network address. */
export const PORT_PROTOCOLS: readonly string[] = ["modbus-tcp", "modbus-rtu-over-tcp", "speedwire", "http", "https"];
/** Modbus function codes for reading (coils, discrete inputs, holding and input registers). */
export const READ_FUNCTIONS: readonly number[] = [1, 2, 3, 4];

export interface EnergyRating {
	acKw?: number;
	dcKwp?: number;
	phases?: number;
	mppt?: number;
	capacityKwh?: number;
	chemistry?: string;
}

export interface EnergyProtocol {
	/** kept even when invalid, for display */
	type: string;
	port?: number;
	unit?: number;
	function?: number;
	access?: string;
	enabled?: boolean;
	/** YYYY-MM-DD of the last successful read test */
	verified?: string;
	note?: string;
}

export interface EnergyBlock {
	schema?: number;
	name?: string;
	kind?: EnergyKind;
	vendor?: string;
	model?: string;
	serial?: string;
	firmware?: string;
	site?: string;
	status?: string;
	attachedTo?: string;
	rating?: EnergyRating;
	protocols?: EnergyProtocol[];
	/** Name of the note with the register table (target of `[[…]]`) */
	registers?: string;
	consumers?: string[];
	note?: string;
}

export interface ParsedEnergy {
	index: number;
	field: string;
	block: EnergyBlock;
	issues: Issue[];
}

const ENERGY_KEYS = [
	"schema", "name", "kind", "vendor", "model", "serial", "firmware", "site", "status",
	"attached-to", "rating", "protocols", "registers", "consumers", "note",
] as const;

const PROTOCOL_KEYS = ["type", "port", "unit", "function", "access", "enabled", "verified", "note"] as const;

const RATING_KEYS = ["ac-kw", "dc-kwp", "phases", "mppt", "capacity-kwh", "chemistry"] as const;

const NO_ADDRESS = "IP und MAC stehen im network-flow-Block (kind: device) mit gleichem name";
const NO_SECRETS = "Zugangsdaten gehören nie in die Doku; höchstens Vault-Pfad und Schlüsselnamen im Text der Notiz";

const DEVICE_HINTS: Record<string, string> = {
	ip: NO_ADDRESS,
	mac: NO_ADDRESS,
	address: NO_ADDRESS,
	addresses: NO_ADDRESS,
	hostname: NO_ADDRESS,
	subnet: NO_ADDRESS,
	user: NO_SECRETS,
	username: NO_SECRETS,
	password: NO_SECRETS,
	credentials: NO_SECRETS,
	token: NO_SECRETS,
	protocol: "heißt protocols (eine Liste)",
	type: "die Art des Geräts heißt kind",
	"attached_to": "heißt attached-to",
};

const PROTOCOL_HINTS: Record<string, string> = {
	ip: NO_ADDRESS,
	host: NO_ADDRESS,
	address: NO_ADDRESS,
	user: NO_SECRETS,
	username: NO_SECRETS,
	password: NO_SECRETS,
	credentials: NO_SECRETS,
	token: NO_SECRETS,
	"unit-id": "heißt unit",
	fc: "heißt function",
};

/** Parses the value of the frontmatter key `energy` (one object or a list of objects). */
export function parseEnergy(value: unknown): ParsedEnergy[] {
	return blocksOf(value, "energy").map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const block = validateEnergyBlock(raw, new Checker(issues, field));
		return { index, field, block, issues };
	});
}

/** A positive number (integers and decimals). */
function positive(c: Checker, obj: Raw, key: string): number | undefined {
	const v = obj[key];
	if (v === undefined) return undefined;
	if (typeof v !== "number" || !Number.isFinite(v)) {
		c.wrongType(key, "eine Zahl", v);
		return undefined;
	}
	if (v <= 0) {
		c.error(key, `${v} muss größer als 0 sein`);
		return undefined;
	}
	return v;
}

/** `[[Note]]`, `[[Note|alias]]`, `[[Note#heading]]` or a plain note name → the note name. */
export function linkTarget(s: string): string {
	const m = /^\s*\[\[([^\]]+)\]\]\s*$/.exec(s);
	const inner = m ? m[1] : s;
	return inner.split("|")[0].split("#")[0].trim();
}

function registers(c: Checker, raw: Raw): string | undefined {
	const v = raw.registers;
	// YAML reads an unquoted [[Note]] as a list inside a list.
	if (Array.isArray(v) && v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") {
		c.warn("registers", `in Anführungszeichen schreiben, z. B. registers: "[[${v[0][0]}]]"; ohne sie liest YAML eine Liste`);
		return linkTarget(v[0][0]) || undefined;
	}
	const s = c.str(raw, "registers");
	return s ? linkTarget(s) || undefined : undefined;
}

function validateRating(c: Checker, raw: Raw): EnergyRating | undefined {
	const r = c.obj(raw, "rating");
	if (!r) return undefined;
	const rc = c.child("rating");
	rc.unknownKeys(r, RATING_KEYS, { "kwp": "heißt dc-kwp", kw: "heißt ac-kw", kwh: "heißt capacity-kwh", capacity: "heißt capacity-kwh" });
	const out: EnergyRating = {};
	const acKw = positive(rc, r, "ac-kw");
	const dcKwp = positive(rc, r, "dc-kwp");
	const capacityKwh = positive(rc, r, "capacity-kwh");
	const phases = rc.int(r, "phases", { min: 1, max: 3 });
	const mppt = rc.int(r, "mppt", { min: 1 });
	const chemistry = rc.str(r, "chemistry");
	if (acKw !== undefined) out.acKw = acKw;
	if (dcKwp !== undefined) out.dcKwp = dcKwp;
	if (phases !== undefined) out.phases = phases;
	if (mppt !== undefined) out.mppt = mppt;
	if (capacityKwh !== undefined) out.capacityKwh = capacityKwh;
	if (chemistry) out.chemistry = chemistry;
	return Object.keys(out).length ? out : undefined;
}

function validateProtocol(pc: Checker, p: unknown): EnergyProtocol | undefined {
	if (!isObject(p)) {
		pc.wrongType("", "ein Objekt", p);
		return undefined;
	}
	pc.unknownKeys(p, PROTOCOL_KEYS, PROTOCOL_HINTS);
	const type = pc.str(p, "type", { required: true, oneOf: ENERGY_PROTOCOLS });
	const known = !!type && (ENERGY_PROTOCOLS as readonly string[]).includes(type);
	const modbus = known && MODBUS_PROTOCOLS.includes(type as string);
	const port = pc.int(p, "port", { min: 1, max: 65535 });
	if (known && port === undefined && p.port === undefined && PORT_PROTOCOLS.includes(type as string)) pc.missing("port", ` (bei ${type})`);
	if (type === "modbus-rtu" && port !== undefined)
		pc.error("port", "modbus-rtu (RS485) hat keinen Port; über ein TCP-Gateway heißt der Zugang modbus-rtu-over-tcp");

	let unit: number | undefined;
	if (known && !modbus && p.unit !== undefined) pc.error("unit", "gibt es nur bei Modbus");
	else unit = pc.int(p, "unit", { min: 0, max: 255 });
	if (modbus && unit === undefined && p.unit === undefined) pc.missing("unit", " (bei Modbus)");

	let fn: number | undefined;
	if (p.function !== undefined) {
		if (known && !modbus) pc.error("function", "gibt es nur bei Modbus");
		else {
			fn = pc.int(p, "function");
			if (fn !== undefined && !READ_FUNCTIONS.includes(fn)) {
				pc.error("function", `${fn} ist kein Funktionscode zum Lesen (erlaubt: ${READ_FUNCTIONS.join(", ")})`);
				fn = undefined;
			}
		}
	}

	const access = pc.str(p, "access", { oneOf: ENERGY_ACCESS });
	const enabled = pc.bool(p, "enabled");
	const verified = dateText(pc, p, "verified");
	const note = pc.str(p, "note");
	if (!type) return undefined;
	const out: EnergyProtocol = { type };
	if (port !== undefined) out.port = port;
	if (unit !== undefined) out.unit = unit;
	if (fn !== undefined) out.function = fn;
	if (access) out.access = access;
	if (enabled !== undefined) out.enabled = enabled;
	if (verified) out.verified = verified;
	if (note) out.note = note;
	return out;
}

export function validateEnergyBlock(raw: unknown, c: Checker): EnergyBlock {
	const block: EnergyBlock = {};
	if (!isObject(raw)) {
		c.error("", `ein Block muss ein Objekt sein, ist ${show(raw)}`);
		return block;
	}
	c.unknownKeys(raw, ENERGY_KEYS, DEVICE_HINTS);

	if (raw.schema === undefined || raw.schema === null) c.missing("schema");
	else if (raw.schema !== 1) {
		if (typeof raw.schema === "number") c.error("schema", `Version ${raw.schema} ist unbekannt (bekannt: 1)`);
		else c.wrongType("schema", "die Zahl 1", raw.schema);
	} else block.schema = 1;

	block.name = c.str(raw, "name", { required: true });
	const kind = c.str(raw, "kind", { required: true, oneOf: ENERGY_KINDS });
	if (kind && (ENERGY_KINDS as readonly string[]).includes(kind)) block.kind = kind as EnergyKind;
	block.vendor = c.str(raw, "vendor", { required: true });
	block.model = versionText(c, raw, "model", true);

	if (typeof raw.serial === "number") {
		c.error("serial", `muss in Anführungszeichen stehen, z. B. serial: "${raw.serial}"; ohne sie liest YAML eine Zahl und kann Stellen verlieren`);
		block.serial = String(raw.serial);
	} else block.serial = c.str(raw, "serial");
	block.firmware = versionText(c, raw, "firmware");
	block.site = c.str(raw, "site", { required: true });
	block.status = c.str(raw, "status", { required: true, oneOf: ENERGY_STATUSES });
	block.attachedTo = c.str(raw, "attached-to");
	if (block.attachedTo && block.name && block.attachedTo === block.name) {
		c.error("attached-to", "ein Gerät kann nicht an sich selbst hängen");
		block.attachedTo = undefined;
	}

	block.rating = validateRating(c, raw);

	const protocols = c.list(raw, "protocols");
	if (protocols) {
		block.protocols = [];
		protocols.forEach((p, i) => {
			const proto = validateProtocol(c.child(`protocols[${i}]`), p);
			if (proto) block.protocols?.push(proto);
		});
	}

	block.registers = registers(c, raw);
	block.consumers = c.strList(raw, "consumers");
	block.note = c.str(raw, "note");
	return block;
}

/** True when the device is reached over TCP/UDP itself (and so needs a network address). */
export function needsAddress(b: EnergyBlock): boolean {
	return (b.protocols ?? []).some((p) => PORT_PROTOCOLS.includes(p.type) && p.enabled !== false);
}

/** Newest `verified` date over all protocols, or undefined. */
export function lastVerified(b: EnergyBlock): string | undefined {
	const dates = (b.protocols ?? []).map((p) => p.verified).filter((d): d is string => !!d);
	return dates.length ? dates.sort()[dates.length - 1] : undefined;
}
