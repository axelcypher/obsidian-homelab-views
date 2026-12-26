/**
 * `homelab-firewall`: OPNsense filter rules, documented in the note and section they belong to.
 *
 * A block with rule lines defines rules and shows them as a table at that place. A block without
 * rule lines is a view: it collects the rules of all notes (the master list in the firewall docs)
 * or, with `touches`, the rules that name an alias, address or network.
 *
 *     title: Von außen erreichbar
 *     interface: WAN
 *     ---
 *     329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @JAVA
 *     LANcarbon,LANlithium 11 | UDP | PASS | any > 224.0.0.251:5353 @mDNS | Cast-Erkennung
 *     127 | TCP | PASS | Firewall > 10.8.0.15:25565 @GAME | alter Weg !aus
 *     LANcarbon 111 | ANY | PASS | any > !net_local via WAN_PPPOE @INTERNET !log
 *     650 | TCP | NAT | any > WAN-IP:tcp_minecraft => svc_minecraft @JAVA
 *
 * Per line: `[Interfaces] Seq | Proto | Aktion | Quelle > Ziel[:Port] [via Gateway] [@ZWECK] [| Notiz]`
 * plus markers `!aus`, `!log`, `!v6`, `!v46`. Port forwards use the action `NAT` and name the
 * target after `=>` (`=> svc_minecraft[:Port]`, marker `!reflexion`); `WAN-IP` is the interface address. Interfaces are separated by commas, `*` stands for
 * a floating rule without interface; without interfaces the line uses `interface:` from the options.
 * Quelle/Ziel: `any`, `Firewall`, an interface name (its net, e.g. `LANfluorite`), an alias, an
 * address or a network, several separated by commas, `!` in front negates. Lines starting with
 * `//` are comments; `\|` and `\!` keep the character.
 */
import { Issue, isObject, show, typeName } from "./check";
import { isCidr, isIPv4, isIPv6 } from "./ip";
import { TreeSource, splitTreeSource } from "./tree";

/** `nat`: port forward (destination NAT), needs `=> Umleitung` */
export const FW_ACTIONS = ["pass", "block", "reject", "nat"] as const;
export type FwAction = (typeof FW_ACTIONS)[number];

export const FW_PROTOCOLS = ["any", "tcp", "udp", "tcp/udp", "icmp", "icmpv6", "igmp", "esp", "ah", "gre", "ospf", "pim", "carp", "pfsync"] as const;
export type FwProtocol = (typeof FW_PROTOCOLS)[number];

export type FwIpVersion = "v4" | "v6" | "v46";

/** `nat` (port forwards) is evaluated before the filter stages */
export type FwStage = "nat" | "floating" | "group" | "interface";

/** Well-known service names OPNsense stores for ports, with their number. */
export const FW_SERVICES: Record<string, number> = {
	ssh: 22,
	smtp: 25,
	domain: 53,
	http: 80,
	ntp: 123,
	snmp: 161,
	https: 443,
	"microsoft-ds": 445,
	submission: 587,
	imaps: 993,
	mqtt: 1883,
	mysql: 3306,
	"ms-wbt-server": 3389,
	postgresql: 5432,
};

/** `ifaddr`: address of an interface (`WAN-IP`), `ifnet`: its net (`LANfluorite`) */
export type FwOperandKind = "any" | "self" | "ip" | "cidr" | "ifnet" | "ifaddr" | "alias";

export interface FwOperand {
	text: string;
	kind: FwOperandKind;
}

export type FwPortKind = "number" | "range" | "service" | "alias";

export interface FwPort {
	text: string;
	kind: FwPortKind;
	/** number of a service name */
	number?: number;
}

export interface FwEndpoint {
	/** `!` in front: everything except the listed operands */
	not: boolean;
	items: FwOperand[];
	ports: FwPort[];
}

export interface FwRule {
	/** 1-based line in the block source */
	line: number;
	/** Interfaces as written (or from `interface:`); empty with `allInterfaces` */
	interfaces: string[];
	/** `*`: floating rule without interface */
	allInterfaces: boolean;
	seq?: number;
	protocol?: FwProtocol;
	action?: FwAction;
	source?: FwEndpoint;
	destination?: FwEndpoint;
	gateway?: string;
	/** NAT: where the port forward sends the traffic (`=> svc_minecraft:tcp_minecraft`) */
	redirect?: FwEndpoint;
	/** NAT: NAT reflection on (`!reflexion`) */
	reflection: boolean;
	purpose?: string;
	note?: string;
	disabled: boolean;
	log: boolean;
	ip: FwIpVersion;
	/** The line without leading/trailing spaces */
	raw: string;
	issues: Issue[];
}

export type FwGroup = "stage" | "interface" | "note" | "none";
export const FW_GROUPS: readonly FwGroup[] = ["stage", "interface", "note", "none"];

export interface FwOptions {
	title?: string;
	/** Definition: interfaces for lines without own interface. View: only rules on these interfaces. */
	interface?: string[];
	/** View: folder filter */
	path?: string;
	/** View: only rules whose source, destination or port names one of these */
	touches?: string[];
	/** Interface groups (e.g. LANservers): single-interface rules on them count as group rules */
	groups: string[];
	group: FwGroup;
	/** Show disabled rules (dimmed) */
	disabled: boolean;
	/** View: only these actions */
	action?: FwAction[];
}

export interface ParsedFirewall {
	rules: FwRule[];
	/** Problems of lines that are no rule at all (fields missing etc.) */
	issues: Issue[];
}

const OPTION_KEYS = ["title", "interface", "path", "touches", "groups", "group", "disabled", "action"];
const VIEW_ONLY = ["path", "touches", "action"];
const IFACE_RE = /^[A-Za-z][A-Za-z0-9_.-]*$/;
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.+-]*$/;
const IFNET_RE = /^(?:LAN|WLAN|WG|VPN)[a-z][A-Za-z0-9_]*$|^(?:WAN|MGMT|LAN)$/;
const FLAG_RE = /^!(aus|off|log|v4|v6|v46|reflexion|reflection)$/i;
const IFADDR_RE = /^(?:(?:LAN|WLAN|WG|VPN)[a-z][A-Za-z0-9_]*|WAN|MGMT|LAN)-IP$/;

function textList(v: unknown, name: string, problems: string[]): string[] | undefined {
	if (v === undefined || v === null) return undefined;
	const items = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [v];
	const out: string[] = [];
	for (const item of items) {
		if (typeof item !== "string" && typeof item !== "number") {
			problems.push(`${name}: Text oder Liste erwartet, ist ${typeName(item)}`);
			continue;
		}
		const s = String(item).trim();
		if (s) out.push(s);
	}
	return out.length ? out : undefined;
}

/**
 * Options of a `homelab-firewall` block (YAML above `---`). `isView`: the block has no rule lines;
 * view-only options in a block with rules are reported.
 */
export function firewallOptions(raw: unknown, isView = true): { opts: FwOptions; problems: string[] } {
	const problems: string[] = [];
	const opts: FwOptions = { groups: [], group: "stage", disabled: true };
	if (raw === null || raw === undefined) return { opts, problems };
	if (!isObject(raw)) {
		problems.push("Optionen über der Zeile --- müssen YAML-Schlüssel sein, z. B. interface: WAN");
		return { opts, problems };
	}
	for (const k of Object.keys(raw)) {
		if (!OPTION_KEYS.includes(k)) problems.push(`unbekannte Option „${k}“ (erlaubt: ${OPTION_KEYS.join(", ")})`);
		else if (!isView && VIEW_ONLY.includes(k)) problems.push(`${k} gilt nur für Sammelkarten (Block ohne Regelzeilen)`);
	}
	if (raw.title !== undefined && raw.title !== null) {
		if (typeof raw.title === "string" || typeof raw.title === "number") opts.title = String(raw.title);
		else problems.push(`title muss Text sein, ist ${typeName(raw.title)}`);
	}
	opts.interface = textList(raw.interface, "interface", problems);
	for (const i of opts.interface ?? []) if (i !== "*" && !IFACE_RE.test(i)) problems.push(`interface: ${show(i)} ist kein Interface-Name`);
	opts.touches = textList(raw.touches, "touches", problems);
	opts.groups = textList(raw.groups, "groups", problems) ?? [];
	if (raw.path !== undefined && raw.path !== null) {
		if (typeof raw.path === "string") opts.path = raw.path.trim().replace(/^\/+|\/+$/g, "");
		else problems.push("path: Ordnerpfad als Text erwartet");
	}
	if (raw.group !== undefined && raw.group !== null) {
		const g = String(raw.group).trim() as FwGroup;
		if (FW_GROUPS.includes(g)) opts.group = g;
		else problems.push(`group: ${show(raw.group)} unbekannt (erlaubt: ${FW_GROUPS.join(", ")})`);
	}
	if (raw.disabled !== undefined && raw.disabled !== null) {
		if (typeof raw.disabled === "boolean") opts.disabled = raw.disabled;
		else problems.push(`disabled muss true oder false sein, ist ${show(raw.disabled)}`);
	}
	const actions = textList(raw.action, "action", problems);
	if (actions) {
		opts.action = [];
		for (const a of actions) {
			const k = a.toLowerCase() as FwAction;
			if (FW_ACTIONS.includes(k)) opts.action.push(k);
			else problems.push(`action: ${show(a)} unbekannt (erlaubt: ${FW_ACTIONS.join(", ")})`);
		}
		if (!opts.action.length) opts.action = undefined;
	}
	return { opts, problems };
}

/** Splits at `|` that is not escaped; `\|` stays as `|`. */
function splitFields(s: string): string[] {
	const out: string[] = [];
	let cur = "";
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === "\\" && (s[i + 1] === "|" || s[i + 1] === "!")) {
			cur += c + s[i + 1];
			i++;
		} else if (c === "|") {
			out.push(cur);
			cur = "";
		} else cur += c;
	}
	out.push(cur);
	return out.map((f) => f.trim());
}

const unescape = (s: string) => s.replace(/\\([|!])/g, "$1");

/** Normalized protocol, or undefined when unknown. */
export function fwProtocol(s: string): FwProtocol | undefined {
	const k = s.trim().toLowerCase().replace(/\s+/g, "");
	if (k === "*" || k === "alle" || k === "all") return "any";
	if (k === "tcp+udp" || k === "udp/tcp" || k === "tcp,udp") return "tcp/udp";
	return (FW_PROTOCOLS as readonly string[]).includes(k) ? (k as FwProtocol) : undefined;
}

export function fwOperand(s: string): FwOperand | undefined {
	const t = s.trim();
	if (!t) return undefined;
	const low = t.toLowerCase();
	if (low === "any" || t === "*" || low === "alle") return { text: t, kind: "any" };
	if (low === "firewall" || low === "(self)" || low === "self" || low === "this firewall") return { text: t, kind: "self" };
	if (isCidr(t)) return { text: t, kind: "cidr" };
	if (isIPv4(t) || isIPv6(t)) return { text: t, kind: "ip" };
	if (IFNET_RE.test(t)) return { text: t, kind: "ifnet" };
	if (IFADDR_RE.test(t)) return { text: t, kind: "ifaddr" };
	if (NAME_RE.test(t)) return { text: t, kind: "alias" };
	return undefined;
}

export function fwPort(s: string): FwPort | undefined {
	const t = s.trim();
	if (/^\d+$/.test(t)) {
		const n = Number(t);
		return n >= 1 && n <= 65535 ? { text: t, kind: "number", number: n } : undefined;
	}
	const r = /^(\d+)[-:](\d+)$/.exec(t);
	if (r) {
		const a = Number(r[1]);
		const b = Number(r[2]);
		return a >= 1 && b <= 65535 && a < b ? { text: `${a}-${b}`, kind: "range" } : undefined;
	}
	const low = t.toLowerCase();
	if (FW_SERVICES[low] !== undefined) return { text: low, kind: "service", number: FW_SERVICES[low] };
	if (/^[A-Za-z][A-Za-z0-9_.-]*$/.test(t)) return { text: t, kind: "alias" };
	return undefined;
}

/** Parses `[!]a,b[:port,port]` (IPv6 with port in brackets: `[fd08::1]:443`). */
function parseEndpoint(spec: string, what: string, push: (msg: string) => void): FwEndpoint | undefined {
	let s = spec.trim();
	if (!s) {
		push(`${what} fehlt`);
		return undefined;
	}
	const not = s.startsWith("!");
	if (not) s = s.slice(1).trim();
	let addr = s;
	let port: string | undefined;
	const v6 = /^\[([^\]]+)\](?::(.+))?$/.exec(s);
	if (v6) {
		addr = v6[1];
		port = v6[2];
	} else if ((s.match(/:/g) ?? []).length === 1) {
		const i = s.indexOf(":");
		addr = s.slice(0, i);
		port = s.slice(i + 1);
	}
	const items: FwOperand[] = [];
	for (const part of addr.split(",")) {
		const op = fwOperand(part);
		if (op) items.push(op);
		else push(`${what}: ${show(part.trim())} ist weder any, Firewall, Interface, Alias, Adresse noch Netz`);
	}
	const ports: FwPort[] = [];
	if (port !== undefined) {
		if (!port.trim()) push(`${what}: Port nach „:“ fehlt`);
		for (const part of port.split(",")) {
			if (!part.trim()) continue;
			const p = fwPort(part);
			if (p) ports.push(p);
			else push(`${what}: Port ${show(part.trim())} ungültig (Zahl 1–65535, Bereich wie 51825-51826 oder Port-Alias)`);
		}
	}
	if (!items.length) return undefined;
	if (items.some((i) => i.kind === "any") && items.length > 1) push(`${what}: any nicht mit anderen Einträgen mischen`);
	return { not, items, ports };
}

/** Parses one rule line. `defaults`: interfaces for lines without own interface. */
export function parseFirewallLine(raw: string, line: number, defaults: string[] | undefined): FwRule {
	const issues: Issue[] = [];
	const field = `Zeile ${line}`;
	const err = (message: string) => issues.push({ field, message, severity: "error" });
	const warn = (message: string) => issues.push({ field, message, severity: "warning" });
	const rule: FwRule = { line, interfaces: [], allInterfaces: false, disabled: false, log: false, reflection: false, ip: "v4", raw: raw.trim(), issues };

	const fields = splitFields(raw);
	if (fields.length < 4) {
		err("zu wenige Felder: Interface Seq | Proto | Aktion | Quelle > Ziel[:Port] @ZWECK erwartet");
		return rule;
	}
	if (fields.length > 5) err("zu viele Felder (höchstens fünf, getrennt durch |; im Text \\| schreiben)");

	// Markers may stand in the route or in the note
	let route = fields[3];
	let note = fields[4] ?? "";
	const takeFlags = (s: string, warnUnknown: boolean): string => {
		const kept: string[] = [];
		for (const tok of s.split(/\s+/)) {
			const m = FLAG_RE.exec(tok);
			if (!m) {
				if (warnUnknown && /^![A-Za-z]/.test(tok)) warn(`unbekannter Marker ${show(tok)} (erlaubt: !aus, !log, !v4, !v6, !v46, !reflexion; sonst \\! schreiben)`);
				kept.push(tok);
				continue;
			}
			const f = m[1].toLowerCase();
			if (f === "aus" || f === "off") rule.disabled = true;
			else if (f === "log") rule.log = true;
			else if (f === "reflexion" || f === "reflection") rule.reflection = true;
			else rule.ip = f as FwIpVersion;
		}
		return kept.join(" ");
	};
	note = takeFlags(note, true);
	// In the route only trailing markers count (a leading ! negates)
	const routeToks = route.split(/\s+/);
	while (routeToks.length && FLAG_RE.test(routeToks[routeToks.length - 1])) takeFlags(routeToks.pop() as string, false);
	route = routeToks.join(" ");

	// Interfaces and sequence
	const head = fields[0].split(/[\s,]+/).filter(Boolean);
	const seqTok = head.pop();
	if (seqTok === undefined) err("Sequenz fehlt (erstes Feld: [Interfaces] Seq)");
	else if (!/^\d+$/.test(seqTok)) err(`Sequenz ${show(seqTok)} ist keine Zahl (erstes Feld: [Interfaces] Seq)`);
	else rule.seq = Number(seqTok);
	const ifaces = head.length ? head : defaults ?? [];
	if (!ifaces.length) err("Interface fehlt: vor die Sequenz schreiben oder interface: in den Optionen setzen");
	for (const i of ifaces) {
		if (i === "*") rule.allInterfaces = true;
		else if (IFACE_RE.test(i)) rule.interfaces.push(i);
		else err(`Interface ${show(i)} ungültig`);
	}
	if (rule.allInterfaces && rule.interfaces.length) err("* (ohne Interface) nicht mit Interfaces mischen");

	const proto = fwProtocol(fields[1]);
	if (proto) rule.protocol = proto;
	else err(`Protokoll ${show(fields[1])} unbekannt (erlaubt: ${FW_PROTOCOLS.map((p) => p.toUpperCase()).join(", ")})`);

	let action = fields[2].trim().toLowerCase();
	if (action === "rdr" || action === "dnat" || action === "forward") action = "nat";
	if (FW_ACTIONS.includes(action as FwAction)) rule.action = action as FwAction;
	else err(`Aktion ${show(fields[2])} unbekannt (erlaubt: PASS, BLOCK, REJECT, NAT für Port-Forwards)`);

	// Route: Quelle > Ziel[:Port] [=> Umleitung[:Port]] [via Gateway] [@ZWECK]
	const arrow = route.split(/\s*=>\s*/);
	if (arrow.length > 2) err("nur ein => je Zeile (Port-Forward: Quelle > WAN-IP:Port => Ziel[:Port])");
	let tail: string[] = [];
	if (arrow.length >= 2) {
		const rt = arrow[1].replace(/@/g, " @").trim().split(/\s+/).filter(Boolean);
		const target = rt.shift() ?? "";
		rule.redirect = parseEndpoint(target.replace(/\s*,\s*/g, ","), "Umleitung", err);
		tail = rt;
		if (rule.redirect && (rule.redirect.not || rule.redirect.items.length !== 1 || rule.redirect.items[0].kind === "any"))
			err("Umleitung: genau eine Adresse oder ein Alias, ohne ! und ohne any");
		if (rule.redirect && rule.redirect.ports.length > 1) err("Umleitung: höchstens ein Port (bei Bereichen der erste Port)");
	}
	const norm = arrow[0].replace(/\s*,\s*/g, ",").replace(/@/g, " @");
	const parts = norm.split(/\s*>\s*/);
	if (parts.length !== 2) err(parts.length < 2 ? "Quelle > Ziel fehlt im vierten Feld" : "nur ein > im vierten Feld (Quelle > Ziel)");
	else {
		const src = parts[0].trim();
		if (/\s/.test(src)) err(`Quelle ${show(src)}: mehrere Einträge mit Kommas trennen`);
		rule.source = parseEndpoint(src, "Quelle", err);
		const toks = parts[1].trim().split(/\s+/).filter(Boolean);
		const dst = toks.shift() ?? "";
		toks.push(...tail);
		rule.destination = parseEndpoint(dst, "Ziel", err);
		while (toks.length) {
			const t = toks.shift() as string;
			if (t === "via") {
				const gw = toks.shift();
				if (gw && NAME_RE.test(gw)) rule.gateway = gw;
				else err("via: Gateway-Name fehlt");
			} else if (t.startsWith("@")) {
				const p = t.slice(1);
				if (!p) err("Zweck nach @ fehlt");
				else if (rule.purpose) err("nur ein @ZWECK je Regel");
				else rule.purpose = p;
			} else err(`unerwartet im vierten Feld: ${show(t)} (erlaubt nach dem Ziel: via Gateway, @ZWECK, !aus, !log)`);
		}
	}
	if (!rule.purpose) warn("Zweck fehlt (@ZWECK hinter dem Ziel, wie in der OPNsense-Beschreibung)");
	if (rule.action === "nat") {
		if (!rule.redirect && rule.destination) err("Port-Forward ohne Umleitung: => Ziel[:Port] hinter das Ziel schreiben");
		if (rule.gateway) err("via (Gateway) gibt es bei Port-Forwards nicht");
		if (rule.allInterfaces || rule.interfaces.length > 1) err("Port-Forward auf genau einem Interface (meist WAN)");
	} else {
		if (rule.redirect) err("=> (Umleitung) nur bei Aktion NAT (Port-Forward)");
		if (rule.reflection) err("!reflexion nur bei Aktion NAT (Port-Forward)");
	}

	const portsUsed = (rule.source?.ports.length ?? 0) + (rule.destination?.ports.length ?? 0) + (rule.redirect?.ports.length ?? 0) > 0;
	if (portsUsed && rule.protocol && !["tcp", "udp", "tcp/udp"].includes(rule.protocol)) err(`Ports gibt es nur bei TCP und UDP, nicht bei ${rule.protocol.toUpperCase()}`);

	const text = unescape(note).trim();
	if (text) rule.note = text;
	return rule;
}

/** Parses the rule lines of a block (the part below `---`). */
export function parseFirewall(body: string, opts: FwOptions, firstLine = 1): ParsedFirewall {
	const rules: FwRule[] = [];
	const issues: Issue[] = [];
	const lines = body.split(/\r?\n/);
	lines.forEach((l, i) => {
		const t = l.trim();
		if (!t || t.startsWith("//")) return;
		const rule = parseFirewallLine(t, firstLine + i, opts.interface);
		// A line without the four fields is no rule; its problem goes to the block
		if (rule.seq === undefined && rule.protocol === undefined && rule.action === undefined) issues.push(...rule.issues);
		else rules.push(rule);
	});
	return { rules, issues };
}

/**
 * Splits a block into options and rule lines at `---`. Without `---`, a block whose lines hold no
 * `|` is all options (a view like `touches: vm_homeassistant`); otherwise all rule lines.
 */
export function splitFirewallSource(source: string): TreeSource {
	const parts = splitTreeSource(source);
	if (parts.header === null && !parts.body.split(/\r?\n/).some((l) => l.includes("|") && !l.trim().startsWith("//")))
		return { header: parts.body, body: "", bodyLine: parts.bodyLine };
	return parts;
}

/** True when the block body has at least one rule line (else it is a view). */
export function hasFirewallRules(body: string): boolean {
	return body.split(/\r?\n/).some((l) => {
		const t = l.trim();
		return !!t && !t.startsWith("//");
	});
}

/** Floating (several or no interfaces), group (one interface listed in `groups`) or interface rule. */
export function fwStage(rule: FwRule, groups: string[]): FwStage {
	if (rule.action === "nat") return "nat";
	if (rule.allInterfaces || rule.interfaces.length !== 1) return "floating";
	return groups.includes(rule.interfaces[0]) ? "group" : "interface";
}

export function fwPortText(p: FwPort): string {
	return p.kind === "service" && p.number !== undefined ? String(p.number) : p.text;
}

/** Comparable form of a rule, for duplicate checks. */
export function fwRuleKey(r: FwRule): string {
	const ep = (e: FwEndpoint | undefined) =>
		e ? `${e.not ? "!" : ""}${e.items.map((i) => i.text.toLowerCase()).sort().join(",")}:${e.ports.map(fwPortText).sort().join(",")}` : "";
	const ifs = r.allInterfaces ? "*" : [...r.interfaces].sort().join(",");
	return [ifs, r.seq ?? "", r.protocol ?? "", r.action ?? "", ep(r.source), ep(r.destination), ep(r.redirect), r.gateway ?? "", r.ip].join("|");
}

/** All names a rule refers to (operands and ports, lower case), for `touches`. */
export function fwNames(r: FwRule): string[] {
	const out: string[] = [];
	for (const e of [r.source, r.destination, r.redirect]) {
		if (!e) continue;
		for (const i of e.items) out.push(i.text.toLowerCase());
		for (const p of e.ports) {
			out.push(p.text.toLowerCase());
			if (p.number !== undefined) out.push(String(p.number));
		}
	}
	if (r.gateway) out.push(r.gateway.toLowerCase());
	return out;
}

/** OPNsense-like one-line form: `TCP | PASS | vm_docker > vm_homeassistant:1883@MQTT`. */
export function fwSummary(r: FwRule): string {
	const ep = (e: FwEndpoint | undefined) => (e ? `${e.not ? "!" : ""}${e.items.map((i) => i.text).join(",")}${e.ports.length ? ":" + e.ports.map((p) => p.text).join(",") : ""}` : "?");
	return `${(r.protocol ?? "?").toUpperCase()} | ${(r.action ?? "?").toUpperCase()} | ${ep(r.source)} > ${ep(r.destination)}${r.redirect ? " => " + ep(r.redirect) : ""}${r.purpose ? "@" + r.purpose : ""}`;
}

// ---------------------------------------------------------------------------
// Collection over several notes

export interface FwBlockRecord {
	/** Path of the note */
	path: string;
	/** 1-based line of the opening fence in the note */
	line: number;
	/** Heading above the block (text after the #), if any */
	heading?: string;
	opts: FwOptions;
	problems: string[];
	parsed: ParsedFirewall;
}

export interface FwEntry {
	rule: FwRule;
	path: string;
	heading?: string;
	/** Line of the rule in the note (block line + rule line) */
	noteLine: number;
	key: string;
}

export interface FwCollection {
	entries: FwEntry[];
	/** Problems per block (option problems, malformed lines, duplicates), with note and line */
	problems: { path: string; heading?: string; line: number; issues: Issue[] }[];
}

/** Rules of all definition blocks plus checks across blocks (the same rule documented twice). */
export function collectFirewall(blocks: FwBlockRecord[]): FwCollection {
	const entries: FwEntry[] = [];
	const problems: FwCollection["problems"] = [];
	const seen = new Map<string, FwEntry>();
	for (const b of blocks) {
		const issues: Issue[] = [
			...b.problems.map((message) => ({ field: "Optionen", message, severity: "error" as const })),
			...b.parsed.issues,
		];
		const ruleIssues: Issue[] = [];
		b.parsed.rules.forEach((parsed, i) => {
			// The parsed rules are kept between two collections: findings across blocks go onto a copy.
			let rule = parsed;
			const key = `${b.path}#${b.line}:${i}`;
			const dupKey = fwRuleKey(rule);
			const first = seen.get(dupKey);
			if (first && rule.seq !== undefined) {
				const duplicate: Issue = {
					field: `Zeile ${rule.line}`,
					message: `dieselbe Regel steht schon in ${first.path.split("/").pop()?.replace(/\.md$/, "")} (Zeile ${first.noteLine})`,
					severity: "error",
				};
				rule = { ...parsed, issues: [...parsed.issues, duplicate] };
			}
			const entry: FwEntry = { rule, path: b.path, heading: b.heading, noteLine: b.line + rule.line, key };
			if (!seen.has(dupKey)) seen.set(dupKey, entry);
			entries.push(entry);
			ruleIssues.push(...rule.issues);
		});
		if (issues.length || ruleIssues.length) problems.push({ path: b.path, heading: b.heading, line: b.line, issues: [...issues, ...ruleIssues] });
	}
	return { entries, problems };
}

export interface FencedBlock {
	lang: string;
	/** 1-based line of the opening fence */
	line: number;
	/** Heading above the block (text after the #), if any */
	heading?: string;
	source: string;
}

/**
 * Finds all ```homelab-firewall blocks in a note's text, with the heading above each block.
 * Returns the raw parts; the caller parses the YAML options (Obsidian or js-yaml).
 */
export function findFirewallBlocks(text: string): FencedBlock[] {
	return findFencedBlocks(text).filter((b) => b.lang === "homelab-firewall");
}

/** The line with the tabs at its start (and behind list markers) as spaces, four columns each. */
function expandTabs(line: string): string {
	const lead = /^(?:\s*(?:[-*+]|\d{1,9}[.)])(?=\s))*\s*/.exec(line)![0];
	if (!lead.includes("\t")) return line;
	let out = "";
	for (const c of lead) out += c === "\t" ? " ".repeat(4 - (out.length % 4)) : c;
	return out + line.slice(lead.length);
}

/**
 * Fenced code blocks and headings of a note's text. Fences may be backticks or ~, three or more, also
 * inside list items. The source of a block comes without the indentation of its fence, as Obsidian
 * passes it to the block.
 */
function scanNote(text: string): { blocks: FencedBlock[]; headings: string[] } {
	const blocks: FencedBlock[] = [];
	const headings: string[] = [];
	const lines = text.split(/\r?\n/);
	let i = 0;
	// Skip frontmatter
	if (lines[0] === "---") {
		const end = lines.findIndex((l, j) => j > 0 && (l === "---" || l === "..."));
		if (end > 0) i = end + 1;
	}
	/** Where the text of the open list items starts, outer to inner */
	let items: number[] = [];
	const base = () => items[items.length - 1] ?? 0;
	/** The line before is running text: a line further out may still continue it. */
	let running = false;
	for (; i < lines.length; i++) {
		const l = expandTabs(lines[i]);
		if (!l.trim()) running = false;
		else {
			const at = /^\s*/.exec(l)![0].length;
			// Not a list: a line like "* * *", and what stands four spaces further in (indented code).
			const inner = items.filter((x) => x <= at);
			const markers = at - (inner[inner.length - 1] ?? 0) < 4 && !/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(l) ? /^(?:\s*(?:[-*+]|\d{1,9}[.)])(?=\s))*/.exec(l)![0] : "";
			const own = markers || /^\s*(?:#{1,6}\s|`{3}|~{3}|>)/.test(l);
			if (own || !running) items = inner;
			for (const m of markers.matchAll(/[-*+]|\d{1,9}[.)]/g)) {
				const text = m.index + m[0].length;
				const gap = /^\s*/.exec(l.slice(text))![0].length;
				// More than four spaces: the item starts with indented code.
				items.push(text + (gap > 4 || !l.slice(text).trim() ? 1 : gap));
			}
			running = !/^\s*(?:#{1,6}\s|`{3}|~{3})/.test(l);
		}
		// Fence, maybe behind list markers; no backticks behind a backtick fence (that is inline code).
		const fence = /^((?:\s*(?:[-*+]|\d{1,9}[.)])\s+)*\s*)(?:(`{3,})(?!.*`)|(~{3,}))\s*(\S*)/.exec(l);
		// Four spaces further in than the text around are an indented code block, not a fence.
		if (fence && fence[1].length - base() < 4) {
			const indent = fence[1].length;
			const mark = fence[2] ?? fence[3];
			const start = i;
			const body: string[] = [];
			for (i++; i < lines.length; i++) {
				const line = expandTabs(lines[i]);
				const close = /^(\s*)(`{3,}|~{3,})\s*$/.exec(line);
				if (close && close[1].length <= indent + 3 && close[2][0] === mark[0] && close[2].length >= mark.length) break;
				if (line.trim() && /^\s*/.exec(line)![0].length < base()) {
					i--; // text further out ends the list item, and with it the block
					break;
				}
				body.push(line.slice(Math.min(indent, /^\s*/.exec(line)![0].length)));
			}
			blocks.push({ lang: fence[4], line: start + 1, heading: headings[headings.length - 1], source: body.join("\n") });
			continue;
		}
		const h = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(l);
		if (h && h[1]) headings.push(h[1]);
	}
	return { blocks, headings };
}

/** All fenced code blocks of a note's text. */
export const findFencedBlocks = (text: string): FencedBlock[] => scanNote(text).blocks;

/** All headings of a note's text (without the #), none from inside code blocks. */
export const findHeadings = (text: string): string[] => scanNote(text).headings;
