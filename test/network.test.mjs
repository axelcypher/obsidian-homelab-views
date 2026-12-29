import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y, fields, find } from "./helpers.mjs";

const { parseNetwork } = core;
const issuesOf = (text) => parseNetwork(y(text)).flatMap((p) => p.issues);

describe("network-flow: valid blocks", () => {
	test("examples of the schema note", () => {
		const examples = [
			`
schema: 1
kind: app
name: immich
runs-on: k3s-evangelion
hostnames:
  - name: immich.pendzialek.net
    entry: beide
    target: 10.20.0.50:443
    traefik: cluster`,
			`
schema: 2
kind: app
name: ophir-figures
runs-on: [vm-docker-02]
hostnames:
  - name: ophir.zenbyte.win
    entry: internet
    cloudflare: true
    target: 10.8.0.15:443
    traefik: traefik-02
    path: /figures`,
			`
schema: 1
kind: machine
name: k3s-asuka-01
type: vm
host: sol
cluster: k3s-evangelion
addresses:
  - ip: 10.8.0.34
    subnet: oxygen
    mac: bc:24:11:48:c7:4e
web-interface: 10.8.0.34:8006`,
			`
- schema: 1
  kind: subnet
  name: oxygen
  network: 10.20.0.0/16
  vlan: 8
  medium: LAN
- schema: 1
  kind: subnet
  name: pantheon
  network: 10.108.0.0/24
  vlan: null
  medium: WireGuard
- schema: 1
  kind: site
  name: Pantheon
  subnet: pantheon`,
			`
- schema: 2
  kind: rack
  name: Wandschrank
  units: 12
  shelves:
    - position: 3
      units: 1
- schema: 2
  kind: device
  name: sg300
  type: switch
  rack: {name: Wandschrank, position: 9}
  connections:
    - {port: g1, to: "opnsense:igb0", kind: copper}
    - {port: wg, to: Pantheon, kind: vpn}
- schema: 2
  kind: machine
  name: sol
  type: host
  rack: {name: Wandschrank, shelf: 3, units: 2, side: back}`,
			`
schema: 1
kind: cluster
name: k3s-evangelion
machines: [k3s-magi-01, k3s-magi-02]
lb-ips:
  - ip: 10.8.0.45
  - {ip: 10.20.0.50, services: [traefik]}`,
			`
schema: 1
kind: app
name: unifi-network
runs-on: [vm-docker-01]
ports:
  - {port: 8443, protocol: tcp, purpose: UniFi web administration}
  - {port: 3478, protocol: udp}`,
		];
		for (const text of examples) assert.deepEqual(issuesOf(text), [], text.slice(0, 50));
	});

	test("typed values", () => {
		const [app] = parseNetwork(y("{schema: 1, kind: app, name: immich, runs-on: k3s-evangelion}"));
		assert.deepEqual(app.res.runsOn, ["k3s-evangelion"]);
		assert.equal(app.res.runsOnCluster, true);
		const [subnet] = parseNetwork(y("{schema: 1, kind: subnet, name: x, network: 10.1.0.0/24, vlan: null}"));
		assert.equal(subnet.res.vlan, null);
	});
});

describe("network-flow: errors", () => {
	test("missing required fields", () => {
		assert.deepEqual(fields(issuesOf("{schema: 1, kind: app, name: x}")), ["network-flow.runs-on"]);
		assert.deepEqual(fields(issuesOf("{schema: 1, kind: machine, name: x}")), ["network-flow.type"]);
		assert.deepEqual(fields(issuesOf("{kind: subnet}")).sort(), ["network-flow.name", "network-flow.network", "network-flow.schema"]);
		assert.deepEqual(
			fields(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b}]}")).sort(),
			["network-flow.hostnames[0].entry", "network-flow.hostnames[0].target"],
		);
	});

	test("entry values: internal and extern are not in the schema", () => {
		const i = find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: internal, target: '1.2.3.4:443'}]}"), "network-flow.hostnames[0].entry");
		assert.match(i.message, /erlaubt: internet, intern, beide/);
		// the value is kept for display
		const [p] = parseNetwork(y("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: internal, target: '1.2.3.4:443'}]}"));
		assert.equal(p.res.hostnames[0].entry, "internal");
	});

	test("unknown fields and fields of another kind", () => {
		assert.equal(find(issuesOf("{schema: 1, kind: machine, name: x, type: vm, adresses: []}"), "network-flow.adresses").message, "unbekanntes Feld");
		assert.match(find(issuesOf("{schema: 1, kind: machine, name: x, type: vm, runs-on: [a]}"), "network-flow.runs-on").message, /gehört nicht zu kind: machine/);
		assert.ok(find(issuesOf("{schema: 1, kind: machine, name: x, type: vm, addresses: [{ip: 10.0.0.1, subnet: a, vlan: 3}]}"), "network-flow.addresses[0].vlan"));
	});

	test("version rules: path, rack and kind rack need schema 2", () => {
		assert.match(
			find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, target: 'a.b:80', path: /x}]}"), "network-flow.hostnames[0].path").message,
			/erst ab schema: 2/,
		);
		assert.match(find(issuesOf("{schema: 1, kind: machine, name: x, type: host, rack: Wandschrank}"), "network-flow.rack").message, /erst ab schema: 2/);
		assert.match(find(issuesOf("{schema: 1, kind: device, name: x, type: nas, rack: {name: W, position: 3}}"), "network-flow.rack").message, /erst ab schema: 2/);
		assert.deepEqual(issuesOf("{schema: 1, kind: device, name: x, type: nas, rack: Wandschrank}"), []);
		assert.match(find(issuesOf("{schema: 1, kind: rack, name: W, units: 12}"), "network-flow.kind").message, /erst ab schema: 2/);
		assert.match(find(issuesOf("{schema: 7, kind: site, name: S}"), "network-flow.schema").message, /Version 7 ist unbekannt/);
	});

	test("rack placement rules", () => {
		assert.match(issuesOf("{schema: 2, kind: device, name: x, type: ups, rack: {name: W, position: 1, shelf: 2}}")[0].message, /schließen sich aus/);
		assert.match(find(issuesOf("{schema: 2, kind: device, name: x, type: ups, rack: {name: W, units: 2}}"), "network-flow.rack.units").message, /nur zusammen/);
		assert.match(issuesOf("{schema: 2, kind: device, name: x, type: ups, rack: {name: W, position: 47, units: 3}}")[0].message, /über HE 48/);
		assert.match(issuesOf("{schema: 2, kind: rack, name: W, units: 12, shelves: [{position: 12, units: 2}]}")[0].message, /Höhe des Racks/);
		assert.ok(find(issuesOf("{schema: 2, kind: device, name: x, type: ups, rack: {name: W, position: 3, side: left}}"), "network-flow.rack.side"));
	});

	test("value formats", () => {
		assert.match(
			find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, target: 10.8.0.97}]}"), "network-flow.hostnames[0].target").message,
			/adresse:port/,
		);
		assert.deepEqual(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, target: '[fd00::1]:443'}]}"), []);
		assert.match(
			find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, cloudflare: true, target: 'a.b:443'}]}"), "network-flow.hostnames[0].cloudflare").message,
			/nur bei entry internet oder beide/,
		);
		assert.ok(find(issuesOf("{schema: 1, kind: machine, name: x, type: vm, addresses: [{ip: 10.0.0.300, subnet: a}]}"), "network-flow.addresses[0].ip"));
		assert.ok(find(issuesOf("{schema: 1, kind: machine, name: x, type: vm, addresses: [{ip: 10.0.0.3, subnet: a, mac: bc-24-11}]}"), "network-flow.addresses[0].mac"));
		assert.ok(find(issuesOf("{schema: 1, kind: subnet, name: x, network: 10.0.0.0}"), "network-flow.network"));
		assert.ok(find(issuesOf("{schema: 1, kind: subnet, name: x, network: 10.0.0.0/24, vlan: 5000}"), "network-flow.vlan"));
		assert.ok(find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], ports: [{port: 70000, protocol: tcp}]}"), "network-flow.ports[0].port"));
		assert.ok(find(issuesOf("{schema: 1, kind: app, name: x, runs-on: [a], ports: [{port: 80, protocol: http}]}"), "network-flow.ports[0].protocol"));
		assert.ok(find(issuesOf("{schema: 2, kind: device, name: x, type: switch, connections: [{port: g1, to: opnsense, kind: copper}]}"), "network-flow.connections[0].to"));
	});
});

describe("network-flow schema 3", () => {
	const VM = `
schema: 3
kind: machine
name: k3s-misato-01
type: vm
host: sol
addresses:
  - {ip: 10.8.0.35, subnet: oxygen, mac: "bc:24:11:ea:35:08", iface: enp6s18}
  - {ip: 10.1.0.35, subnet: hydrogen, mac: "bc:24:11:ea:35:01", iface: enp6s19}
interfaces:
  - {name: net0, mac: "bc:24:11:ea:35:08", subnet: oxygen, vlan: 8}
  - {name: net1, mac: "bc:24:11:ea:35:01", subnet: hydrogen, vlan: null}
  - {name: net3, mac: "bc:24:11:ea:35:09", subnet: fluorite, vlan: 9}
`;
	test("a VM with interfaces, iface and an interface without IP is valid", () => {
		const [p] = parseNetwork(y(VM));
		assert.deepEqual(p.issues, []);
		assert.equal(p.res.schema, 3);
		assert.equal(p.res.addresses[0].iface, "enp6s18");
		assert.deepEqual(p.res.interfaces[1], { name: "net1", mac: "bc:24:11:ea:35:01", subnet: "hydrogen", vlan: null });
		assert.equal(p.res.interfaces[2].vlan, 9);
	});
	test("subnet role, device home and switch ports", () => {
		const parsed = parseNetwork(
			y(`
- {schema: 3, kind: subnet, name: hydrogen, network: 10.1.0.0/24, vlan: null, medium: LAN, role: management}
- schema: 3
  kind: device
  name: sg300
  type: switch
  home: beryllium
  ports:
    - {port: Po1, pvid: 1, vlans: {untagged: [1], tagged: [2, 3, 4, 5, 6, 8, 9, 23, 199]}}
    - {port: 5, pvid: 4, vlans: {untagged: [4], tagged: []}}
`),
		);
		assert.deepEqual(parsed.flatMap((p) => p.issues), []);
		assert.equal(parsed[0].res.role, "management");
		assert.equal(parsed[1].res.home, "beryllium");
		assert.deepEqual(parsed[1].res.switchPorts[1], { port: "5", pvid: 4, untagged: [4], tagged: [] });
	});
	test("duplicate card, duplicate port and a VLAN twice at a port are errors", () => {
		const card = issuesOf(VM.replace("name: net3", "name: net0"));
		assert.match(find(card, "network-flow.interfaces[2].name").message, /doppelt/);
		const ports = issuesOf("{schema: 3, kind: device, name: s, type: switch, ports: [{port: 5}, {port: 5}]}");
		assert.match(find(ports, "network-flow.ports[1].port").message, /doppelt/);
		const vlan = issuesOf("{schema: 3, kind: device, name: s, type: switch, ports: [{port: 5, vlans: {untagged: [4], tagged: [4, 8, 8]}}]}");
		assert.match(find(vlan, "network-flow.ports[0].vlans.tagged[0]").message, /schon in untagged/);
		assert.match(find(vlan, "network-flow.ports[0].vlans.tagged[2]").message, /doppelt/);
	});
	test("unknown role, vlan out of range", () => {
		assert.ok(find(issuesOf("{schema: 3, kind: subnet, name: x, network: 10.0.0.0/24, role: dmz}"), "network-flow.role"));
		assert.ok(find(issuesOf(VM.replace("vlan: 9", "vlan: 5000")), "network-flow.interfaces[2].vlan"));
	});
	test("the new fields in schema 1 or 2 point to schema 3", () => {
		assert.match(find(issuesOf(VM.replace("schema: 3", "schema: 2")), "network-flow.interfaces").message, /erst ab schema: 3/);
		assert.match(find(issuesOf(VM.replace("schema: 3", "schema: 2")), "network-flow.addresses[0].iface").message, /erst ab schema: 3/);
		assert.match(find(issuesOf("{schema: 1, kind: subnet, name: x, network: 10.0.0.0/24, role: server}"), "network-flow.role").message, /erst ab schema: 3/);
		assert.match(find(issuesOf("{schema: 2, kind: device, name: s, type: switch, ports: []}"), "network-flow.ports").message, /erst ab schema: 3/);
	});
	test("schema 3 keeps the schema 2 features (path, rack objects)", () => {
		assert.deepEqual(issuesOf("{schema: 3, kind: machine, name: x, type: host, rack: {name: W, position: 3}}"), []);
		assert.deepEqual(issuesOf("{schema: 3, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, target: 'a.b:80', path: /x}]}"), []);
	});
});

describe("network-flow schema 4 (front view)", () => {
	const SW = `
schema: 4
kind: device
name: sg300
type: switch
front:
  - [gi1, gi2, gi3, gi4, gi5, gi6, gi7, gi8, null, gi17, null, gi19]
  - [gi9, gi10, gi11, gi12, gi13, gi14, gi15, gi16, null, gi18, null, gi20]
port-types: {gi19: combo, gi20: combo}
`;
	test("front with gaps and combo ports is valid; numbers are read as text", () => {
		const [p] = parseNetwork(y(SW));
		assert.deepEqual(p.issues, []);
		assert.equal(p.res.front[0][8], null);
		assert.equal(p.res.portTypes.gi19, "combo");
		const [n] = parseNetwork(y("{schema: 4, kind: device, name: hpe, type: switch, front: [[1, 2, 3, 4, null, 5, 6, 7, 8]], back: [[inlet]], port-types: {inlet: inlet}}"));
		assert.deepEqual(n.issues, []);
		assert.equal(n.res.front[0][0], "1");
	});
	test("a connector twice, empty rows, unknown types and port-types outside the view are errors", () => {
		assert.match(find(issuesOf(SW.replace("gi20]", "gi1]")), "network-flow.front[1][11]").message, /steht schon in front\[0\]\[0\]/);
		assert.ok(find(issuesOf("{schema: 4, kind: device, name: s, type: switch, front: [[]]}"), "network-flow.front[0]"));
		assert.ok(find(issuesOf("{schema: 4, kind: device, name: s, type: switch, front: [[null, null]]}"), "network-flow.front[0]"));
		assert.ok(find(issuesOf("{schema: 4, kind: device, name: s, type: switch, front: []}"), "network-flow.front"));
		assert.match(find(issuesOf(SW.replace("gi20: combo", "gi20: lc")), "network-flow.port-types.gi20").message, /nicht erlaubt/);
		assert.match(find(issuesOf(SW.replace("gi20: combo", "gi21: combo")), "network-flow.port-types.gi21").message, /weder in front noch in back/);
	});
	test("front in schema 3 points to schema 4; schema 4 keeps the schema 3 fields", () => {
		assert.match(find(issuesOf(SW.replace("schema: 4", "schema: 3")), "network-flow.front").message, /erst ab schema: 4/);
		assert.deepEqual(issuesOf(`${SW}ports:\n  - {port: Po1, pvid: 1, vlans: {untagged: [1], tagged: [2]}}\n`), []);
	});
});

describe("network-flow schema 4: poe", () => {
	test("poe lists connectors of the view, once each", () => {
		const [p] = parseNetwork(y("{schema: 4, kind: device, name: hpe, type: switch, front: [[1, 2, 3, 4, null, 5, 6, 7, 8]], poe: [1, 2, 3, 4]}"));
		assert.deepEqual(p.issues, []);
		assert.deepEqual(p.res.poe, ["1", "2", "3", "4"]);
		assert.match(find(issuesOf("{schema: 4, kind: device, name: h, type: switch, front: [[1, 2]], poe: [1, 9]}"), "network-flow.poe[1]").message, /weder in front noch in back/);
		assert.match(find(issuesOf("{schema: 4, kind: device, name: h, type: switch, front: [[1, 2]], poe: [1, 1]}"), "network-flow.poe[1]").message, /doppelt/);
		assert.match(find(issuesOf("{schema: 3, kind: device, name: h, type: switch, poe: [1]}"), "network-flow.poe").message, /erst ab schema: 4/);
	});
});

describe("network-flow schema 5: zigbee", () => {
	const Z = `{schema: 5, kind: zigbee, name: Küche/Sensoren/Bewegungssensor, ieee: "0x00158D0001a2b3c4", role: end-device, coordinator: SLZB-MR3U, room: Küche}`;
	test("valid block; ieee is read in lower case", () => {
		const [p] = parseNetwork(y(Z));
		assert.deepEqual(p.issues, []);
		assert.equal(p.res.kind, "zigbee");
		assert.equal(p.res.ieee, "0x00158d0001a2b3c4");
		assert.equal(p.res.zigbeeRole, "end-device");
		assert.equal(p.res.coordinator, "SLZB-MR3U");
		assert.equal(p.res.room, "Küche");
	});
	test("unquoted ieee is read as a number and gets its own message", () => {
		const issues = issuesOf(Z.replace('"0x00158D0001a2b3c4"', "0x00158d0001a2b3c4"));
		assert.match(find(issues, "network-flow.ieee").message, /Anführungszeichen/);
	});
	test("bad ieee, missing fields, wrong role", () => {
		assert.match(find(issuesOf(Z.replace("0x00158D0001a2b3c4", "0x1234")), "network-flow.ieee").message, /keine IEEE-Adresse/);
		const issues = issuesOf("{schema: 5, kind: zigbee, name: x, role: hub}");
		assert.ok(find(issues, "network-flow.ieee"));
		assert.ok(find(issues, "network-flow.coordinator"));
		assert.match(find(issues, "network-flow.role").message, /nicht erlaubt/);
	});
	test("zigbee only from schema 5; zigbee keys are not allowed at a device", () => {
		assert.match(find(issuesOf(Z.replace("schema: 5", "schema: 4")), "network-flow.kind").message, /erst mit schema: 5/);
		assert.match(find(issuesOf("{schema: 5, kind: device, name: d, type: other, ieee: \"0x00158d0001a2b3c4\"}"), "network-flow.ieee").message, /gehört nicht zu kind: device/);
	});
	test("schema 5 reads the other kinds like schema 4", () => {
		assert.deepEqual(issuesOf("{schema: 5, kind: device, name: hpe, type: switch, front: [[1, 2]], poe: [1]}"), []);
	});
});

describe("network-flow: what network-flow refuses does not pass here", () => {
	const app = (hostname) => `{schema: 2, kind: app, name: x, runs-on: [a], hostnames: [{name: a.b, entry: intern, target: '10.8.0.50:443', ${hostname}}]}`;
	test("the name of the app behind web-interface", () => {
		assert.match(find(issuesOf("{schema: 1, kind: app, name: Weboberfläche, runs-on: [a]}"), "network-flow.name").message, /web-interface/);
	});
	test("targets: a number that is no IPv4 address, a name with an underscore", () => {
		const target = (value) => issuesOf(`{schema: 1, kind: machine, name: m, type: vm, web-interface: '${value}'}`);
		for (const bad of ["10.8.0.300:443", "10.08.0.3:443", "my_host:443", "a.b.:443", "a b:443", "a:0"])
			assert.ok(find(target(bad), "network-flow.web-interface"), bad);
		for (const good of ["10.8.0.30:443", "my-host.axlc.de:443", "[fd00::1]:443"]) assert.deepEqual(target(good), [], good);
	});
	test("paths: spaces, ?, # and empty segments", () => {
		for (const bad of ["/mit leerzeichen", "/a?b", "/a#b", "/a//b", "//", "/a/"])
			assert.ok(find(issuesOf(app(`path: '${bad}'`)), "network-flow.hostnames[0].path"), bad);
		for (const good of ["/", "/figures", "/a/b"]) assert.deepEqual(issuesOf(app(`path: '${good}'`)), [], good);
	});
	test("services of an LB IP are a list", () => {
		const cluster = (services) => issuesOf(`{schema: 1, kind: cluster, name: k, machines: [a], lb-ips: [{ip: 10.20.0.50, services: ${services}}]}`);
		assert.ok(find(cluster("traefik"), "network-flow.lb-ips[0].services"));
		assert.deepEqual(cluster("[traefik]"), []);
	});
	test("the other end of a connection has a name and a port, a VPN at least a name", () => {
		const to = (value, kind = "copper") => issuesOf(`{schema: 1, kind: device, name: d, type: other, connections: [{port: 1, to: '${value}', kind: ${kind}}]}`);
		for (const bad of ["sg300:", ":5", "sg300"]) assert.ok(find(to(bad), "network-flow.connections[0].to"), bad);
		assert.ok(find(to("sg300:", "vpn"), "network-flow.connections[0].to"));
		assert.deepEqual([...to("sg300:5"), ...to("sg300", "vpn")], []);
	});
	test("ports as numbers are whole and not negative", () => {
		const block = (port) => issuesOf(`{schema: 3, kind: device, name: d, type: switch, ports: [{port: ${port}}], connections: [{port: ${port}, to: 'a:1', kind: copper}]}`);
		for (const bad of ["-1", "1.5", "''"]) {
			assert.ok(find(block(bad), "network-flow.ports[0].port"), bad);
			assert.ok(find(block(bad), "network-flow.connections[0].port"), bad);
		}
		for (const good of ["0", "7", "gi7"]) assert.deepEqual(block(good), [], good);
	});
	test("the key without a value; a note without the key has no block", () => {
		assert.deepEqual(parseNetwork(undefined), []);
		const [p, ...more] = parseNetwork(null);
		assert.match(p.issues[0].message, /keinen Wert/);
		assert.deepEqual(more, []);
	});
});
