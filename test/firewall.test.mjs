import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { splitTreeSource, firewallOptions, parseFirewall, parseFirewallLine, hasFirewallRules, fwStage, collectFirewall, findFirewallBlocks, fwNames, fwSummary } = core;

function block(source, isView) {
	const { header, body, bodyLine } = splitTreeSource(source);
	const view = isView ?? !hasFirewallRules(body);
	const { opts, problems } = firewallOptions(header ? y(header) : null, view);
	return { opts, problems, ...parseFirewall(body, opts, bodyLine) };
}

const MC = `title: Von außen
interface: WAN
---
// Minecraft
329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @JAVA
341 | UDP | PASS | any > svc_minecraft:udp_minecraft_bedrock@BEDROCK | Bedrock-Clients
127 | TCP | PASS | Firewall > 10.8.0.15:25565 @GAME | alter Weg !aus
LANcarbon, LANlithium 11 | UDP | PASS | any > 224.0.0.251:5353 @mDNS
LANberyllium,LANcarbon 111 | ANY | PASS | any > !net_local via WAN_PPPOE @INTERNET !log
* 1 | ANY | PASS | 10.6.0.40 > any via VPNJAPAN_EXIT_VPNV4 @PIA_JAPAN !aus
`;

describe("homelab-firewall: lines", () => {
	test("parses interface default, ports, purpose, note and markers", () => {
		const b = block(MC);
		assert.deepEqual(b.problems, []);
		assert.deepEqual(b.issues, []);
		assert.equal(b.rules.length, 6);
		const [r329, r341, r127, r11, r111, r1] = b.rules;
		assert.deepEqual(r329.interfaces, ["WAN"]);
		assert.equal(r329.seq, 329);
		assert.equal(r329.protocol, "tcp");
		assert.equal(r329.action, "pass");
		assert.equal(r329.source.items[0].kind, "any");
		assert.deepEqual(r329.destination.items.map((i) => [i.text, i.kind]), [["svc_minecraft", "alias"]]);
		assert.deepEqual(r329.destination.ports.map((p) => [p.text, p.kind]), [["tcp_minecraft", "alias"]]);
		assert.equal(r329.purpose, "JAVA");
		assert.equal(r329.line, 5, "line relative to the block source");
		assert.equal(r341.purpose, "BEDROCK");
		assert.equal(r341.note, "Bedrock-Clients");
		assert.equal(r127.disabled, true);
		assert.equal(r127.source.items[0].kind, "self");
		assert.equal(r127.destination.items[0].kind, "ip");
		assert.equal(r127.note, "alter Weg");
		assert.deepEqual(r11.interfaces, ["LANcarbon", "LANlithium"]);
		assert.equal(r111.destination.not, true);
		assert.equal(r111.gateway, "WAN_PPPOE");
		assert.equal(r111.log, true);
		assert.equal(r1.allInterfaces, true);
		assert.equal(r1.disabled, true);
		for (const r of b.rules) assert.deepEqual(r.issues, [], r.raw);
	});

	test("stages: floating, group, interface", () => {
		const b = block(MC);
		const groups = ["LANservers"];
		assert.equal(fwStage(b.rules[0], groups), "interface");
		assert.equal(fwStage(b.rules[3], groups), "floating");
		assert.equal(fwStage(b.rules[5], groups), "floating");
		const g = parseFirewallLine("LANservers 1 | TCP | PASS | vm_docker > vm_homeassistant:8099 @VIBECODE-API", 1);
		assert.equal(fwStage(g, groups), "group");
		assert.equal(fwStage(g, []), "interface");
	});

	test("interface nets, networks, service ports, IPv4+6", () => {
		const r = parseFirewallLine("LANoxygen 3029 | TCP/UDP | PASS | vm_k3s_agent > LANfluorite @MINECRAFT_STATUS", 1);
		assert.deepEqual(r.issues, []);
		assert.equal(r.destination.items[0].kind, "ifnet");
		const n = parseFirewallLine("LANfluorite 2629 | ANY | BLOCK | LANfluorite > 10.0.0.0/8 @ANY !log", 1);
		assert.equal(n.destination.items[0].kind, "cidr");
		assert.equal(n.action, "block");
		const s = parseFirewallLine("LANcarbon,LANhelium 31 | TCP/UDP | PASS | any > Firewall:domain @DNS !v46", 1);
		assert.deepEqual(s.destination.ports.map((p) => [p.kind, p.number]), [["service", 53]]);
		assert.equal(s.ip, "v46");
		const range = parseFirewallLine("WAN 479 | UDP | PASS | any > svc_wireguard:51825-51826 @WGNEON", 1);
		assert.deepEqual(range.destination.ports.map((p) => p.kind), ["range"]);
		const multi = parseFirewallLine("LANoxygen 3729 | UDP | PASS | vm_cluster_k3s_evangelion, vm_docker > net_pantheon:udp_sma_speedwire @SMA_SPEEDWIRE", 1);
		assert.deepEqual(multi.source.items.map((i) => i.text), ["vm_cluster_k3s_evangelion", "vm_docker"]);
		assert.deepEqual(multi.issues, []);
		// An alias that merely starts with LAN is no interface net
		assert.equal(parseFirewallLine("WAN 1 | TCP | PASS | LAN_PRIVATE_NET > any @X", 1).source.items[0].kind, "alias");
	});

	test("reports malformed lines", () => {
		const msgs = (line) => parseFirewallLine(line, 4).issues.map((i) => i.message).join(" / ");
		assert.match(msgs("WAN 1 | TCP | PASS"), /zu wenige Felder/);
		assert.match(msgs("WAN x | TCP | PASS | a > b @X"), /Sequenz/);
		assert.match(msgs("12 | TCP | PASS | a > b @X"), /Interface fehlt/);
		assert.match(msgs("WAN 1 | SCTP | PASS | a > b @X"), /Protokoll/);
		assert.match(msgs("WAN 1 | TCP | ALLOW | a > b @X"), /Aktion/);
		assert.match(msgs("WAN 1 | TCP | PASS | a b @X"), /Quelle > Ziel fehlt/);
		assert.match(msgs("WAN 1 | ICMP | PASS | a > b:80 @X"), /nur bei TCP und UDP/);
		assert.match(msgs("WAN 1 | TCP | PASS | a > b:99999 @X"), /Port/);
		assert.match(msgs("WAN 1 | TCP | PASS | a > b extra @X"), /unerwartet/);
		assert.match(msgs("WAN 1 | TCP | PASS | a > b @X | Text !wichtig"), /unbekannter Marker/);
		const warn = parseFirewallLine("WAN 1 | TCP | PASS | a > b", 1).issues;
		assert.equal(warn.length, 1);
		assert.equal(warn[0].severity, "warning");
		assert.equal(warn[0].field, "Zeile 1");
		// \\| and \\! keep the character in the note
		assert.equal(parseFirewallLine("WAN 1 | TCP | PASS | a > b @X | A \\| B \\!wichtig", 1).note, "A | B !wichtig");
	});

	test("lines without the four fields go to the block issues", () => {
		const b = block("interface: WAN\n---\nnur Text\n329 | TCP | PASS | any > x @Y\n");
		assert.equal(b.rules.length, 1);
		assert.equal(b.issues.length, 1);
		assert.equal(b.issues[0].field, "Zeile 3");
	});
});

describe("homelab-firewall: options", () => {
	test("view options and view-only options in a definition block", () => {
		const v = firewallOptions(y("touches: vm_homeassistant\ngroups: [LANservers]\ngroup: interface\naction: [pass]\ndisabled: false"), true);
		assert.deepEqual(v.problems, []);
		assert.deepEqual(v.opts.touches, ["vm_homeassistant"]);
		assert.deepEqual(v.opts.groups, ["LANservers"]);
		assert.equal(v.opts.group, "interface");
		assert.deepEqual(v.opts.action, ["pass"]);
		assert.equal(v.opts.disabled, false);
		const d = firewallOptions(y("touches: x\nfoo: 1\ngroup: quer"), false);
		assert.equal(d.problems.length, 3);
		assert.match(d.problems.join(" "), /nur für Sammelkarten/);
		assert.equal(hasFirewallRules("// nur Kommentar\n\n"), false);
	});
});

describe("homelab-firewall: collection", () => {
	const note = `---
app: {}
---
# Minecraft

\`\`\`homelab-tree
Baum
\`\`\`

## Netz und Firewall

\`\`\`homelab-firewall
interface: WAN
---
329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @JAVA
\`\`\`

## Übersicht

\`\`\`homelab-firewall
touches: svc_minecraft
\`\`\`
`;

	test("finds blocks with their heading and line", () => {
		const found = findFirewallBlocks(note);
		assert.equal(found.length, 2);
		assert.equal(found[0].heading, "Netz und Firewall");
		assert.equal(found[0].line, 12);
		assert.match(found[0].source, /^interface: WAN/);
		assert.equal(found[1].heading, "Übersicht");
	});

	test("fences in list items end where they should and come without their indentation", () => {
		const F = "```";
		const text = `- ${F}bash\n  ls\n  ${F}\n\n1. Punkt\n\n   ${F}homelab-firewall\n   interface: WAN\n   ---\n   A\n     B\n   ${F}\n\n    ${F}homelab-firewall\n\nEnde\n\n    ${F}homelab-firewall\n\n${F}homelab-firewall${F} ist Text\n\n${F}homelab-firewall\nC\n${F}\n`;
		const found = findFirewallBlocks(text.replace(`    ${F}homelab-firewall\n\nEnde`, "Ende"));
		assert.deepEqual(found.map((b) => b.source), ["interface: WAN\n---\nA\n  B", "C"]);
	});

	test("an unclosed fence ends with its list item, tabs count as four columns, inline code hides no heading", () => {
		const F = "```";
		const text = `- ${F}bash\n  ls\n\n# Eins\n\n${F}homelab-firewall\nA\n${F}\n\nText\n\n\t${F}homelab-firewall\n\n${F}x${F} ist Text\n\n## Zwei\n\n- Punkt\n\t${F}homelab-firewall\n\tB\n\t\tC\n\t${F}\n`;
		assert.deepEqual(findFirewallBlocks(text).map((b) => [b.heading, b.source]), [["Eins", "A"], ["Zwei", "B\n    C"]]);
		assert.deepEqual(core.findHeadings(text), ["Eins", "Zwei"]);
	});

	test("a fence below a list belongs to the item only when it is indented like its text", () => {
		const F = "```";
		const after = `- Punkt\n\n ${F}homelab-firewall\nA\n${F}\n\n# Eins\n\n${F}homelab-firewall\nB\n${F}\n`;
		assert.deepEqual(findFirewallBlocks(after).map((b) => b.source), ["A", "B"]);
		assert.deepEqual(findFirewallBlocks(`* * *\n\n    ${F}homelab-firewall\n    A\n    ${F}\n`), []);
		const nested = `1. eins\n   - zwei\n\n     ${F}homelab-firewall\n     A\n     ${F}\n\n   ${F}homelab-firewall\n   B\n   ${F}\n`;
		assert.deepEqual(findFirewallBlocks(nested).map((b) => b.source), ["A", "B"]);
		const wide = `-   Punkt\n\n      ${F}homelab-firewall\n      A\n      ${F}\n\n1. eins\n  läuft weiter\n\n    ${F}homelab-firewall\n    B\n    ${F}\n`;
		assert.deepEqual(findFirewallBlocks(wide).map((b) => b.source), ["A", "B"]);
	});

	test("collects rules, flags duplicates across notes", () => {
		const rec = (path, line, source) => {
			const b = block(source, false);
			return { path, line, heading: "Netz", opts: b.opts, problems: b.problems, parsed: { rules: b.rules, issues: b.issues } };
		};
		const c = collectFirewall([
			rec("a.md", 10, "interface: WAN\n---\n329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @JAVA"),
			rec("b.md", 3, "WAN 329 | TCP | PASS | any > svc_minecraft:tcp_minecraft @ANDERS\nWAN 330 | TCP | PASS | any > x @Y"),
		]);
		assert.equal(c.entries.length, 3);
		assert.equal(c.entries[0].noteLine, 13);
		assert.equal(c.problems.length, 1);
		assert.equal(c.problems[0].path, "b.md");
		assert.match(c.problems[0].issues[0].message, /steht schon in a \(Zeile 13\)/);
	});

	test("names for touches and summary", () => {
		const r = parseFirewallLine("LANcarbon 929 | TCP | PASS | devices_tobias_MAC > vm_docker,vm_homeassistant:445 @SMB", 1);
		assert.ok(fwNames(r).includes("vm_homeassistant"));
		assert.ok(fwNames(r).includes("445"));
		assert.equal(fwSummary(r), "TCP | PASS | devices_tobias_MAC > vm_docker,vm_homeassistant:445@SMB");
	});
});

describe("homelab-firewall: port forwards (NAT)", () => {
	test("parses target, reflection and the interface address", () => {
		const r = parseFirewallLine("WAN 650 | TCP | NAT | any > WAN-IP:tcp_minecraft => svc_minecraft @JAVA | Minecraft !reflexion", 1);
		assert.deepEqual(r.issues, []);
		assert.equal(r.action, "nat");
		assert.equal(r.destination.items[0].kind, "ifaddr");
		assert.deepEqual(r.redirect.items.map((i) => [i.text, i.kind]), [["svc_minecraft", "alias"]]);
		assert.equal(r.redirect.ports.length, 0);
		assert.equal(r.reflection, true);
		assert.equal(r.purpose, "JAVA");
		assert.equal(r.note, "Minecraft");
		assert.equal(fwStage(r, []), "nat");
		assert.ok(fwNames(r).includes("svc_minecraft"));
		assert.equal(fwSummary(r), "TCP | NAT | any > WAN-IP:tcp_minecraft => svc_minecraft@JAVA");
		const p = parseFirewallLine("WAN 1100 | UDP | RDR | peer_pantheon_wg > WAN-IP:52421-52422 => svc_wireguard:52421 @WGPANTHEON", 1);
		assert.deepEqual(p.issues, []);
		assert.equal(p.action, "nat");
		assert.equal(p.redirect.ports[0].text, "52421");
	});

	test("reports NAT mistakes", () => {
		const msgs = (line) => parseFirewallLine(line, 1).issues.map((i) => i.message).join(" / ");
		assert.match(msgs("WAN 1 | TCP | NAT | any > WAN-IP:80 @X"), /ohne Umleitung/);
		assert.match(msgs("WAN 1 | TCP | PASS | any > WAN-IP:80 => a @X"), /nur bei Aktion NAT/);
		assert.match(msgs("WAN,LANoxygen 1 | TCP | NAT | any > WAN-IP:80 => a @X"), /genau einem Interface/);
		assert.match(msgs("WAN 1 | TCP | NAT | any > WAN-IP:80 => a,b @X"), /genau eine Adresse/);
		assert.match(msgs("WAN 1 | TCP | PASS | any > a @X !reflexion"), /nur bei Aktion NAT/);
	});
});
