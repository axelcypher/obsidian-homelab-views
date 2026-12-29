/**
 * Frontmatter key `network-flow`, schema 1 to 6
 * (vault: homelab-docs/projects/network-flow/Frontmatter für den Doku-Zustand.md).
 * Schema 3 (network-flow #113): `role` at subnets, `home` and `interfaces` at machines
 * and devices, `addresses[].iface`, `ports` (VLANs of switch ports) at devices.
 * Schema 4 (network-flow #117): `front`, `back` and `port-types` (front view) at machines and devices.
 * Schema 5 (network-flow #128): the kind `zigbee`, one block per Zigbee node (coordinator included),
 * identified by its IEEE address. Mesh links are never documented (live only).
 */
import { Checker, Issue, Raw, blocksOf, isObject, show } from "./check";
import { MAC, isCidr, isHostname, isIPv4, isIPv6, parseHostPort } from "./ip";

// The checks here follow the parser of network-flow (packages/shared/src/docs-frontmatter.ts): a block it refuses is
// missing there as a whole, so it must not pass here.

export const NETWORK_KINDS = ["app", "machine", "device", "cluster", "subnet", "site", "rack", "zigbee"] as const;
export type NetworkKind = (typeof NETWORK_KINDS)[number];

export const ENTRIES = ["internet", "intern", "beide"] as const;
export const MACHINE_TYPES = ["vm", "lxc", "host"] as const;
export const DEVICE_TYPES = ["switch", "access-point", "router", "nas", "ups", "other"] as const;
export const CONNECTION_KINDS = ["copper", "fibre", "usb", "power", "wifi", "virtual", "vpn"] as const;
export const MEDIA = ["LAN", "WLAN", "WireGuard"] as const;
export const PROTOCOLS = ["tcp", "udp"] as const;
export const SUBNET_ROLES = ["management", "admin", "server", "iot", "clients", "guest", "development", "gameserver", "storage", "vpn"] as const;
export const PORT_TYPES = ["rj45", "sfp", "sfp+", "combo", "usb", "inlet", "outlet"] as const;
export const ZIGBEE_ROLES = ["coordinator", "router", "end-device"] as const;
/** IEEE address of a Zigbee node: 0x + 16 hex digits */
export const IEEE = /^0x[0-9a-fA-F]{16}$/;
/** Roles whose subnets get no card of their own (Netzwerk-Grundregeln R2). */
export const NO_CARD_ROLES: readonly string[] = ["management", "storage"];

export interface Address {
	ip: string;
	subnet?: string;
	mac?: string;
	/** schema 3: name of the network card in the guest/OS, e.g. enp0s18 */
	iface?: string;
}

/** schema 3: a network card, also one without an IP */
export interface Interface {
	name: string;
	mac?: string;
	subnet?: string;
	/** `undefined`: not documented; `null`: untagged */
	vlan?: number | null;
}

/** schema 3: VLANs of a switch port */
export interface SwitchPort {
	port: string;
	pvid?: number;
	untagged?: number[];
	tagged?: number[];
}

export interface Hostname {
	name: string;
	/** internet | intern | beide; kept even when invalid so it can be shown */
	entry?: string;
	cloudflare?: boolean;
	target?: string;
	traefik?: string;
	path?: string;
	/** schema 6: only a fallback target behind Caddy's health check */
	fallback?: boolean;
}

export interface Port {
	port: number;
	protocol?: string;
	purpose?: string;
}

export interface Connection {
	port?: string;
	to?: string;
	kind?: string;
}

export interface RackPlace {
	name: string;
	position?: number;
	shelf?: number;
	units?: number;
	side?: string;
}

export interface LbIp {
	ip: string;
	services?: string[];
}

export interface Shelf {
	position: number;
	units: number;
}

export interface NetworkResource {
	schema?: number;
	kind?: NetworkKind;
	name?: string;
	// app
	runsOn?: string[];
	/** `runs-on` was given as a single cluster name */
	runsOnCluster?: boolean;
	hostnames?: Hostname[];
	ports?: Port[];
	// machine, device
	type?: string;
	host?: string;
	cluster?: string;
	addresses?: Address[];
	interfaces?: Interface[];
	home?: string;
	switchPorts?: SwitchPort[];
	/** schema 4: rows top to bottom, each left to right; null = gap */
	front?: (string | null)[][];
	back?: (string | null)[][];
	/** schema 4: type per connector that is not RJ45 */
	portTypes?: Record<string, string>;
	/** schema 4: connectors with PoE */
	poe?: string[];
	macs?: string[];
	webInterface?: string;
	rack?: RackPlace;
	connections?: Connection[];
	// cluster
	machines?: string[];
	lbIps?: LbIp[];
	// subnet
	network?: string;
	/** `undefined`: not documented; `null`: untagged */
	vlan?: number | null;
	medium?: string;
	role?: string;
	// site
	subnet?: string;
	// zigbee (schema 5)
	/** IEEE address, lower case: the identity of the node */
	ieee?: string;
	/** coordinator | router | end-device (key `role`) */
	zigbeeRole?: string;
	/** name of the device or machine that holds the coordinator */
	coordinator?: string;
	room?: string;
	// rack
	units?: number;
	site?: string;
	shelves?: Shelf[];
}

export interface ParsedResource {
	index: number;
	field: string;
	res: NetworkResource;
	issues: Issue[];
}

const KIND_KEYS: Record<NetworkKind, readonly string[]> = {
	app: ["runs-on", "hostnames", "ports"],
	machine: ["type", "host", "cluster", "addresses", "interfaces", "home", "web-interface", "rack", "connections", "front", "back", "port-types", "poe"],
	device: ["type", "addresses", "interfaces", "home", "macs", "ports", "rack", "web-interface", "connections", "front", "back", "port-types", "poe"],
	cluster: ["machines", "lb-ips"],
	subnet: ["network", "vlan", "medium", "role"],
	site: ["subnet"],
	rack: ["units", "site", "shelves"],
	zigbee: ["ieee", "role", "coordinator", "room"],
};
const BASE_KEYS = ["schema", "kind", "name"];
/** Keys that only exist from schema 3 on, per kind. */
const SCHEMA3_KEYS: Partial<Record<NetworkKind, readonly string[]>> = {
	machine: ["interfaces", "home"],
	device: ["interfaces", "home", "ports"],
	subnet: ["role"],
};
/** Keys that only exist from schema 4 on, per kind. */
const SCHEMA4_KEYS: Partial<Record<NetworkKind, readonly string[]>> = {
	machine: ["front", "back", "port-types", "poe"],
	device: ["front", "back", "port-types", "poe"],
};
const HOST_PORT_MSG = "erwartet adresse:port, z. B. 10.20.0.50:443 (IPv6 in eckigen Klammern)";

/** The app network-flow makes of `web-interface`; no app block may take its name. */
const WEB_INTERFACE = "Weboberfläche";
/** A target's host name: letters, digits and hyphens, unlike the looser {@link isHostname}. */
const TARGET_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
/** `/` or segments without spaces, `?` or `#`, none empty, no `/` at the end. */
const PATH = /^\/(?:[^\s/?#]+(?:\/[^\s/?#]+)*)?$/;

export function parseNetwork(value: unknown): ParsedResource[] {
	if (value === null) {
		const issues: Issue[] = [];
		new Checker(issues, "network-flow").error("", "der Schlüssel hat keinen Wert; erwartet einen Block oder eine Liste von Blöcken");
		return [{ index: 0, field: "network-flow", res: {}, issues }];
	}
	return blocksOf(value, "network-flow").map(({ raw, field, index }) => {
		const issues: Issue[] = [];
		const res = validateResource(raw, new Checker(issues, field));
		return { index, field, res, issues };
	});
}

export function validateResource(raw: unknown, c: Checker): NetworkResource {
	if (!isObject(raw)) {
		c.error("", `ein Block muss ein Objekt sein, ist ${show(raw)}`);
		return {};
	}
	const res: NetworkResource = {};

	let schema = 0;
	if (raw.schema === undefined || raw.schema === null) c.missing("schema");
	else if (raw.schema === 1 || raw.schema === 2 || raw.schema === 3 || raw.schema === 4 || raw.schema === 5 || raw.schema === 6) schema = res.schema = raw.schema;
	else if (typeof raw.schema === "number") c.error("schema", `Version ${raw.schema} ist unbekannt (bekannt: 1 bis 6)`);
	else c.wrongType("schema", "eine Zahl von 1 bis 6", raw.schema);

	const kind = c.str(raw, "kind", { required: true, oneOf: NETWORK_KINDS });
	let known: NetworkKind | undefined;
	if (kind && (NETWORK_KINDS as readonly string[]).includes(kind)) {
		known = kind as NetworkKind;
		if (known === "rack" && schema === 1) c.error("kind", "die Art rack gibt es erst ab schema: 2");
		if (known === "zigbee" && schema !== 0 && schema < 5) c.error("kind", "die Art zigbee gibt es erst mit schema: 5");
		res.kind = known;
	}
	res.name = c.str(raw, "name", { required: true });

	if (!known) {
		// Without a known kind, only report keys that no kind knows.
		c.unknownKeys(raw, [...BASE_KEYS, ...Object.values(KIND_KEYS).flat()]);
		return res;
	}

	const hints: Record<string, string> = {};
	if (schema === 1 && known === "machine") hints.rack = "rack an einer Maschine gibt es erst ab schema: 2";
	const only3 = [
		...(schema !== 0 && schema < 3 ? SCHEMA3_KEYS[known] ?? [] : []),
		...(schema !== 0 && schema < 4 ? SCHEMA4_KEYS[known] ?? [] : []),
	];
	for (const key of only3) hints[key] = `${key} gibt es erst ab schema: ${(SCHEMA4_KEYS[known] ?? []).includes(key) ? 4 : 3}`;
	for (const [k, keys] of Object.entries(KIND_KEYS)) {
		if (k === known) continue;
		for (const key of keys) if (!KIND_KEYS[known].includes(key)) hints[key] ??= `gehört nicht zu kind: ${known}`;
	}
	const allowed = [...BASE_KEYS, ...KIND_KEYS[known]].filter(
		(k) => !(schema === 1 && known === "machine" && k === "rack") && !only3.includes(k),
	);
	c.unknownKeys(raw, allowed, hints);

	switch (known) {
		case "app":
			validateApp(raw, c, res, schema);
			break;
		case "machine":
			res.type = c.str(raw, "type", { required: true, oneOf: MACHINE_TYPES });
			res.host = c.str(raw, "host");
			res.cluster = c.str(raw, "cluster");
			res.addresses = addresses(raw, c, schema);
			if (schema >= 3) {
				res.interfaces = interfaces(raw, c);
				res.home = c.str(raw, "home");
			}
			res.webInterface = hostPort(raw, "web-interface", c);
			if (schema >= 2) res.rack = rackPlace(raw, c, schema);
			res.connections = connections(raw, c);
			if (schema >= 4) frontView(raw, c, res);
			break;
		case "device":
			res.type = c.str(raw, "type", { required: true, oneOf: DEVICE_TYPES });
			res.addresses = addresses(raw, c, schema);
			if (schema >= 3) {
				res.interfaces = interfaces(raw, c);
				res.home = c.str(raw, "home");
				res.switchPorts = switchPorts(raw, c);
			}
			res.macs = c.strList(raw, "macs", { pattern: MAC, patternMsg: "keine MAC-Adresse (aa:bb:cc:dd:ee:ff)" });
			res.rack = rackPlace(raw, c, schema);
			res.webInterface = hostPort(raw, "web-interface", c);
			res.connections = connections(raw, c);
			if (schema >= 4) frontView(raw, c, res);
			break;
		case "cluster":
			res.machines = c.strList(raw, "machines", { required: true, nonEmpty: true });
			res.lbIps = lbIps(raw, c);
			break;
		case "subnet": {
			res.network = c.str(raw, "network", { required: true });
			if (res.network && !isCidr(res.network)) {
				c.error("network", `${show(res.network)} ist kein IPv4-Netz in CIDR (z. B. 10.20.0.0/16)`);
				res.network = undefined;
			}
			if ("vlan" in raw) {
				if (raw.vlan === null) res.vlan = null;
				else res.vlan = c.int(raw, "vlan", { min: 1, max: 4094 });
			}
			res.medium = c.str(raw, "medium", { oneOf: MEDIA });
			if (schema >= 3) res.role = c.str(raw, "role", { oneOf: SUBNET_ROLES });
			break;
		}
		case "site":
			res.subnet = c.str(raw, "subnet");
			break;
		case "zigbee":
			res.ieee = ieee(raw, c);
			res.zigbeeRole = c.str(raw, "role", { required: true, oneOf: ZIGBEE_ROLES });
			res.coordinator = c.str(raw, "coordinator", { required: true });
			res.room = c.str(raw, "room");
			break;
		case "rack": {
			res.units = c.int(raw, "units", { required: true, min: 1, max: 48 });
			res.site = c.str(raw, "site");
			const shelves = c.list(raw, "shelves");
			if (shelves) {
				res.shelves = [];
				shelves.forEach((s, i) => {
					const sc = c.child(`shelves[${i}]`);
					if (!isObject(s)) return sc.wrongType("", "ein Objekt", s);
					sc.unknownKeys(s, ["position", "units"]);
					const position = sc.int(s, "position", { required: true, min: 1, max: 48 });
					const units = sc.int(s, "units", { required: true, min: 1, max: 48 });
					if (position !== undefined && units !== undefined) {
						if (res.units !== undefined && position + units - 1 > res.units)
							sc.error("", `reicht über die Höhe des Racks hinaus (HE ${position + units - 1} > ${res.units})`);
						res.shelves?.push({ position, units });
					}
				});
			}
			break;
		}
	}
	return res;
}

/** schema 5: the IEEE address of a Zigbee node, quoted; read in lower case. */
function ieee(raw: Raw, c: Checker): string | undefined {
	const v = raw.ieee;
	if (typeof v === "number" || typeof v === "bigint") {
		c.error("ieee", "muss in Anführungszeichen stehen, z. B. ieee: \"0x00158d0001a2b3c4\"; ohne sie liest YAML eine Zahl und verliert Stellen");
		return undefined;
	}
	const s = c.str(raw, "ieee", { required: true, pattern: IEEE, patternMsg: "keine IEEE-Adresse (0x und 16 Hex-Ziffern)" });
	return s && IEEE.test(s) ? s.toLowerCase() : undefined;
}

function validateApp(raw: Raw, c: Checker, res: NetworkResource, schema: number): void {
	if (res.name?.trim() === WEB_INTERFACE)
		c.error("name", "die Weboberfläche eines Geräts oder einer Maschine gehört in das Feld web-interface ihres Blocks");
	const runsOn = raw["runs-on"];
	if (runsOn === undefined || runsOn === null) c.missing("runs-on");
	else if (typeof runsOn === "string") {
		if (runsOn.trim()) {
			res.runsOn = [runsOn];
			res.runsOnCluster = true;
		} else c.error("runs-on", "darf nicht leer sein");
	} else res.runsOn = c.strList(raw, "runs-on", { nonEmpty: true });

	const hostnames = c.list(raw, "hostnames");
	if (hostnames) {
		res.hostnames = [];
		hostnames.forEach((h, i) => {
			const hc = c.child(`hostnames[${i}]`);
			if (!isObject(h)) return hc.wrongType("", "ein Objekt", h);
			const allowed = ["name", "entry", "cloudflare", "target", "traefik", "path", "fallback"].filter(
				(k) => !(k === "path" && schema === 1) && !(k === "fallback" && schema !== 0 && schema < 6),
			);
			hc.unknownKeys(h, allowed, {
				path: "path gibt es erst ab schema: 2",
				fallback: "fallback gibt es erst ab schema: 6",
			});
			const name = hc.str(h, "name", { required: true });
			if (name && !isHostname(name)) hc.error("name", `${show(name)} ist kein gültiger Hostname`);
			const entry = hc.str(h, "entry", { required: true, oneOf: ENTRIES });
			const cloudflare = hc.bool(h, "cloudflare");
			if (cloudflare === true && entry === "intern") hc.error("cloudflare", "nur bei entry internet oder beide");
			const target = hostPort(h, "target", hc, true);
			const traefik = hc.str(h, "traefik");
			let path: string | undefined;
			if (schema >= 2) {
				path = hc.str(h, "path");
				if (path !== undefined && !PATH.test(path)) {
					hc.error("path", `${show(path)}: beginnt mit /, endet nicht mit /, ohne Leerzeichen, ?, # und // (z. B. /figures)`);
					path = undefined;
				} else if (path === "/") path = undefined; // the whole host, like a hostname without a path
			}
			const fallback = schema >= 6 ? hc.bool(h, "fallback") === true || undefined : undefined;
			if (name) res.hostnames?.push({ name, entry, cloudflare, target, traefik, path, ...(fallback ? { fallback } : {}) });
		});
	}

	const ports = c.list(raw, "ports");
	if (ports) {
		res.ports = [];
		ports.forEach((p, i) => {
			const pc = c.child(`ports[${i}]`);
			if (!isObject(p)) return pc.wrongType("", "ein Objekt", p);
			pc.unknownKeys(p, ["port", "protocol", "purpose"]);
			const port = pc.int(p, "port", { required: true, min: 1, max: 65535 });
			const protocol = pc.str(p, "protocol", { required: true, oneOf: PROTOCOLS });
			const purpose = pc.str(p, "purpose");
			if (port !== undefined) res.ports?.push({ port, protocol, purpose });
		});
	}
}

function hostPort(obj: Raw, key: string, c: Checker, required = false): string | undefined {
	const v = c.str(obj, key, { required });
	if (v === undefined) return undefined;
	const host = parseHostPort(v.trim())?.host;
	const valid = host !== undefined && (isIPv6(host) || (/^[\d.]+$/.test(host) ? isIPv4(host) : TARGET_NAME.test(host)));
	if (!valid) c.error(key, `${show(v)}: ${HOST_PORT_MSG}`);
	return v;
}

/** The name or number of a connector, as text. */
function portName(raw: Raw, c: Checker): string | undefined {
	const v = raw.port;
	if (v === undefined || v === null) c.missing("port");
	else if (typeof v === "string") {
		if (v.trim()) return v;
		c.error("port", "darf nicht leer sein");
	} else if (typeof v !== "number") c.wrongType("port", "Text oder Zahl", v);
	else if (Number.isInteger(v) && v >= 0) return String(v);
	else c.error("port", `${v} ist kein Anschluss; als Zahl nur ganz und nicht negativ`);
	return undefined;
}

function addresses(raw: Raw, c: Checker, schema: number): Address[] | undefined {
	const list = c.list(raw, "addresses");
	if (!list) return undefined;
	const out: Address[] = [];
	list.forEach((a, i) => {
		const ac = c.child(`addresses[${i}]`);
		if (!isObject(a)) return ac.wrongType("", "ein Objekt", a);
		ac.unknownKeys(a, schema >= 3 ? ["ip", "subnet", "mac", "iface"] : ["ip", "subnet", "mac"], {
			iface: "iface gibt es erst ab schema: 3",
		});
		const ip = ac.str(a, "ip", { required: true });
		if (ip && !isIPv4(ip) && !isIPv6(ip)) ac.error("ip", `${show(ip)} ist keine IP-Adresse`);
		const subnet = ac.str(a, "subnet", { required: true });
		const mac = ac.str(a, "mac", { pattern: MAC, patternMsg: "keine MAC-Adresse (aa:bb:cc:dd:ee:ff)" });
		const iface = schema >= 3 ? ac.str(a, "iface") : undefined;
		if (ip) out.push({ ip, subnet, mac, iface });
	});
	return out;
}

/** schema 3: network cards; each name once per machine or device. */
function interfaces(raw: Raw, c: Checker): Interface[] | undefined {
	const list = c.list(raw, "interfaces");
	if (!list) return undefined;
	const out: Interface[] = [];
	const seen = new Set<string>();
	list.forEach((x, i) => {
		const ic = c.child(`interfaces[${i}]`);
		if (!isObject(x)) return ic.wrongType("", "ein Objekt", x);
		ic.unknownKeys(x, ["name", "mac", "subnet", "vlan"]);
		const name = ic.str(x, "name", { required: true });
		const mac = ic.str(x, "mac", { pattern: MAC, patternMsg: "keine MAC-Adresse (aa:bb:cc:dd:ee:ff)" });
		const subnet = ic.str(x, "subnet");
		let vlan: number | null | undefined;
		if ("vlan" in x) vlan = x.vlan === null ? null : ic.int(x, "vlan", { min: 1, max: 4094 });
		if (!name) return;
		if (seen.has(name)) ic.error("name", `Karte ${show(name)} steht doppelt`);
		else {
			seen.add(name);
			out.push({ name, mac, subnet, vlan });
		}
	});
	return out;
}

/** schema 3: VLANs of switch ports; each port once, each VLAN at most once per port. */
function switchPorts(raw: Raw, c: Checker): SwitchPort[] | undefined {
	const list = c.list(raw, "ports");
	if (!list) return undefined;
	const out: SwitchPort[] = [];
	const seen = new Set<string>();
	list.forEach((x, i) => {
		const pc = c.child(`ports[${i}]`);
		if (!isObject(x)) return pc.wrongType("", "ein Objekt", x);
		pc.unknownKeys(x, ["port", "pvid", "vlans"]);
		const port = portName(x, pc);
		const pvid = pc.int(x, "pvid", { min: 1, max: 4094 });
		let untagged: number[] | undefined;
		let tagged: number[] | undefined;
		const v = pc.obj(x, "vlans");
		if (v) {
			const vc = pc.child("vlans");
			vc.unknownKeys(v, ["untagged", "tagged"]);
			const seenVlan = new Map<number, string>();
			const read = (key: "untagged" | "tagged"): number[] | undefined => {
				const items = vc.list(v, key);
				if (!items) return undefined;
				const ids: number[] = [];
				items.forEach((id, k) => {
					if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 4094) {
						vc.wrongType(`${key}[${k}]`, "eine VLAN-ID von 1 bis 4094", id);
						return;
					}
					const before = seenVlan.get(id);
					if (before) {
						vc.error(`${key}[${k}]`, before === key ? `VLAN ${id} steht doppelt` : `VLAN ${id} steht schon in ${before}`);
						return;
					}
					seenVlan.set(id, key);
					ids.push(id);
				});
				return ids;
			};
			untagged = read("untagged");
			tagged = read("tagged");
		}
		if (!port) return;
		if (seen.has(port)) pc.error("port", `Port ${show(port)} steht doppelt`);
		else {
			seen.add(port);
			out.push({ port, pvid, untagged, tagged });
		}
	});
	return out;
}

function connections(raw: Raw, c: Checker): Connection[] | undefined {
	const list = c.list(raw, "connections");
	if (!list) return undefined;
	const out: Connection[] = [];
	list.forEach((x, i) => {
		const cc = c.child(`connections[${i}]`);
		if (!isObject(x)) return cc.wrongType("", "ein Objekt", x);
		cc.unknownKeys(x, ["port", "to", "kind"]);
		const port = portName(x, cc);
		const to = cc.str(x, "to", { required: true });
		const kind = cc.str(x, "kind", { required: true, oneOf: CONNECTION_KINDS });
		if (to) {
			const colon = to.indexOf(":");
			const name = colon < 0 ? to : to.slice(0, colon);
			const end = colon < 0 ? undefined : to.slice(colon + 1);
			if (!name.trim() || end?.trim() === "" || (end === undefined && kind !== "vpn"))
				cc.error("to", `${show(to)}: erwartet name:port der Gegenstelle`);
		}
		out.push({ port, to, kind });
	});
	return out;
}

/** schema 4: `front`, `back` (rows of connector names, null = gap) and `port-types`. */
function frontView(raw: Raw, c: Checker, res: NetworkResource): void {
	const seen = new Map<string, string>();
	const side = (key: "front" | "back"): (string | null)[][] | undefined => {
		const rows = c.list(raw, key, { nonEmpty: true });
		if (!rows) return undefined;
		const out: (string | null)[][] = [];
		rows.forEach((row, r) => {
			const field = `${key}[${r}]`;
			if (!Array.isArray(row)) return c.wrongType(field, "eine Liste (eine Reihe)", row);
			if (!row.length) return c.error(field, "eine Reihe darf nicht leer sein");
			const cells: (string | null)[] = [];
			row.forEach((cell, k) => {
				const f = `${field}[${k}]`;
				if (cell === null) return void cells.push(null);
				if (typeof cell !== "string" && typeof cell !== "number") return void c.wrongType(f, "ein Name oder null", cell);
				const name = String(cell).trim();
				if (!name) return void c.error(f, "darf nicht leer sein");
				const before = seen.get(name);
				if (before) c.error(f, `${show(name)} steht schon in ${before}`);
				else seen.set(name, f);
				cells.push(name);
			});
			if (cells.every((x) => x === null)) c.error(field, "eine Reihe nur aus Lücken");
			out.push(cells);
		});
		return out;
	};
	res.front = side("front");
	res.back = side("back");
	const types = c.obj(raw, "port-types");
	if (types) {
		const tc = c.child("port-types");
		res.portTypes = {};
		for (const [name, type] of Object.entries(types)) {
			if (!seen.has(name)) tc.error(name, `${show(name)} steht weder in front noch in back`);
			if (typeof type !== "string" || !(PORT_TYPES as readonly string[]).includes(type)) {
				tc.error(name, `${show(type)} ist nicht erlaubt; erlaubt: ${PORT_TYPES.join(", ")}`);
				continue;
			}
			res.portTypes[name] = type;
		}
	}
	if (raw.poe !== undefined) {
		const items = c.list(raw, "poe");
		if (items) {
			const out: string[] = [];
			items.forEach((x, i) => {
				const f = `poe[${i}]`;
				if (typeof x !== "string" && typeof x !== "number") return c.wrongType(f, "der Name eines Anschlusses", x);
				const name = String(x).trim();
				if (!seen.has(name)) return c.error(f, `${show(name)} steht weder in front noch in back`);
				if (out.includes(name)) return c.error(f, `${show(name)} steht doppelt`);
				out.push(name);
			});
			res.poe = out;
		}
	}
}

function lbIps(raw: Raw, c: Checker): LbIp[] | undefined {
	const list = c.list(raw, "lb-ips");
	if (!list) return undefined;
	const out: LbIp[] = [];
	list.forEach((x, i) => {
		const lc = c.child(`lb-ips[${i}]`);
		if (!isObject(x)) return lc.wrongType("", "ein Objekt", x);
		lc.unknownKeys(x, ["ip", "services"]);
		const ip = lc.str(x, "ip", { required: true });
		if (ip && !isIPv4(ip) && !isIPv6(ip)) lc.error("ip", `${show(ip)} ist keine IP-Adresse`);
		const services = x.services === undefined ? undefined : lc.strList(x, "services");
		if (ip) out.push({ ip, services });
	});
	return out;
}

function rackPlace(raw: Raw, c: Checker, schema: number): RackPlace | undefined {
	const v = raw.rack;
	if (v === undefined) return undefined;
	if (typeof v === "string") {
		if (!v.trim()) {
			c.error("rack", "darf nicht leer sein");
			return undefined;
		}
		return { name: v };
	}
	if (!isObject(v)) {
		c.wrongType("rack", schema >= 2 ? "ein Name oder ein Objekt" : "der Name des Racks", v);
		return undefined;
	}
	if (schema < 2) {
		c.error("rack", "rack als Objekt (mit Platz) gibt es erst ab schema: 2; mit schema: 1 nur den Namen");
		return undefined;
	}
	const rc = c.child("rack");
	rc.unknownKeys(v, ["name", "position", "shelf", "units", "side"]);
	const name = rc.str(v, "name", { required: true });
	const position = rc.int(v, "position", { min: 1, max: 48 });
	const shelf = rc.int(v, "shelf", { min: 1, max: 48 });
	const units = rc.int(v, "units", { min: 1, max: 48 });
	const side = rc.str(v, "side", { oneOf: ["front", "back"] });
	if (v.position !== undefined && v.shelf !== undefined) rc.error("", "position und shelf schließen sich aus");
	if (v.position === undefined && v.shelf === undefined) {
		if (v.units !== undefined) rc.error("units", "nur zusammen mit position oder shelf");
		if (v.side !== undefined) rc.error("side", "nur zusammen mit position oder shelf");
	}
	if (position !== undefined && position + (units ?? 1) - 1 > 48)
		rc.error("", `reicht über HE 48 hinaus (position + units − 1 = ${position + (units ?? 1) - 1})`);
	return name ? { name, position, shelf, units, side } : undefined;
}
