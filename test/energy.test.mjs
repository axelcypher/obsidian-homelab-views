import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y, fixtureRecords } from "./helpers.mjs";

const { parseEnergy, buildIndex, lastVerified, needsAddress, linkTarget, energyAddressEntry, attachedDevices } = core;
const issuesOf = (text) => parseEnergy(y(text)).flatMap((p) => p.issues);
const find = (issues, field) => issues.find((i) => i.field === field);

const DEVICE = `
schema: 1
name: SMA-SunnyTripower8.0SE
kind: inverter-hybrid
vendor: SMA
model: STP8.0-3SE
serial: "3017486448"
firmware: 1.7.6.R
site: pantheon
status: active
rating: {ac-kw: 8.0, phases: 3, mppt: 2}
protocols:
  - {type: modbus-tcp, port: 502, unit: 3, function: 4, access: read, verified: 2026-11-28, note: "nur aus privaten Netzen"}
  - {type: https, port: 443}
registers: "[[SMA Modbus-Register]]"
consumers: [sonnenwerk]
`;

const BASE = "{schema: 1, name: x, kind: meter, vendor: v, model: m, site: s, status: active";

describe("energy devices (schema 1)", () => {
	test("valid device; unquoted dates are read as text, the link as note name", () => {
		const [p] = parseEnergy(y(DEVICE));
		assert.deepEqual(p.issues, []);
		assert.equal(p.block.kind, "inverter-hybrid");
		assert.deepEqual(p.block.rating, { acKw: 8, phases: 3, mppt: 2 });
		assert.equal(p.block.protocols[0].verified, "2026-11-28");
		assert.equal(p.block.protocols[0].unit, 3);
		assert.equal(p.block.registers, "SMA Modbus-Register");
		assert.deepEqual(p.block.consumers, ["sonnenwerk"]);
		assert.equal(lastVerified(p.block), "2026-11-28");
		assert.equal(needsAddress(p.block), true);
	});
	test("required fields and enums", () => {
		const issues = issuesOf("{schema: 2, kind: solar, status: running}");
		assert.match(find(issues, "energy.schema").message, /unbekannt/);
		for (const f of ["name", "vendor", "model", "site"]) assert.ok(find(issues, `energy.${f}`), f);
		assert.match(find(issues, "energy.kind").message, /nicht erlaubt/);
		assert.match(find(issues, "energy.status").message, /nicht erlaubt/);
	});
	test("addresses and credentials are pointed elsewhere", () => {
		const issues = issuesOf(`${BASE}, ip: 10.0.0.1, password: x, protocols: [{type: http, port: 80, user: admin}]}`);
		assert.match(find(issues, "energy.ip").message, /network-flow/);
		assert.match(find(issues, "energy.password").message, /nie in die Doku/);
		assert.match(find(issues, "energy.protocols[0].user").message, /nie in die Doku/);
	});
	test("an unquoted serial number is an error but still shown", () => {
		const [p] = parseEnergy(y(`${BASE}, serial: 3008973044}`));
		assert.match(find(p.issues, "energy.serial").message, /Anführungszeichen/);
		assert.equal(p.block.serial, "3008973044");
	});
	test("protocol rules: port for TCP/UDP, unit only and always for Modbus, read function codes", () => {
		const issues = issuesOf(
			`${BASE}, protocols: [{type: modbus-tcp, unit: 1}, {type: modbus-rtu, port: 502, unit: 1}, {type: https, port: 443, unit: 1}, {type: modbus-rtu-over-tcp, port: 8080}, {type: modbus-tcp, port: 502, unit: 3, function: 6}, {type: speedwire, port: 70000}]}`,
		);
		assert.match(find(issues, "energy.protocols[0].port").message, /Pflichtfeld fehlt \(bei modbus-tcp\)/);
		assert.match(find(issues, "energy.protocols[1].port").message, /modbus-rtu-over-tcp/);
		assert.match(find(issues, "energy.protocols[2].unit").message, /nur bei Modbus/);
		assert.match(find(issues, "energy.protocols[3].unit").message, /bei Modbus/);
		assert.match(find(issues, "energy.protocols[4].function").message, /zum Lesen/);
		assert.match(find(issues, "energy.protocols[5].port").message, /zu groß/);
	});
	test("rating: positive numbers, 1 to 3 phases, no unknown keys", () => {
		const issues = issuesOf(`${BASE}, rating: {ac-kw: 0, phases: 4, kwp: 9}}`);
		assert.match(find(issues, "energy.rating.ac-kw").message, /größer als 0/);
		assert.match(find(issues, "energy.rating.phases").message, /zu groß/);
		assert.match(find(issues, "energy.rating.kwp").message, /dc-kwp/);
	});
	test("an unquoted [[link]] in registers is a warning and still read", () => {
		const [p] = parseEnergy(y(`${BASE}, registers: [[SMA Modbus-Register]]}`));
		assert.equal(find(p.issues, "energy.registers").severity, "warning");
		assert.equal(p.block.registers, "SMA Modbus-Register");
		assert.equal(linkTarget("[[A#Kopf|B]]"), "A");
	});
	test("a device cannot hang on itself; disabled protocols need no address", () => {
		assert.match(find(issuesOf(`${BASE}, attached-to: x}`), "energy.attached-to").message, /an sich selbst/);
		const [p] = parseEnergy(y(`${BASE}, protocols: [{type: http, port: 80, enabled: false}]}`));
		assert.equal(needsAddress(p.block), false);
	});
});

describe("energy devices across notes", () => {
	const dev = (name, extra = "") => `  - {schema: 1, name: ${name}, kind: inverter, vendor: SMA, model: m, site: s, status: active${extra}}`;
	const nf = (name) => `  - {schema: 3, kind: device, name: ${name}, addresses: [{ip: 192.168.0.10, subnet: lan}]}`;
	test("duplicate names are errors at both; unknown attached-to and a missing network device are warnings", () => {
		const idx = buildIndex([
			{ path: "docs/a.md", frontmatter: y(`energy:\n${dev("WR")}\n${dev("Batt", ", attached-to: Fehlt")}\n${dev("Netz", ", protocols: [{type: http, port: 80}]")}`) },
			{ path: "docs/b.md", frontmatter: y(`energy:\n${dev("WR")}`) },
		]);
		assert.equal(idx.energy.length, 4);
		for (const e of idx.energy.filter((x) => x.block.name === "WR")) assert.match(e.issues[0].message, /mehrfach/);
		assert.equal(idx.energyByName.has("WR"), false);
		const batt = idx.energyByName.get("Batt");
		assert.equal(batt.issues[0].severity, "warning");
		assert.match(batt.issues[0].message, /kein Energiegerät/);
		assert.match(idx.energyByName.get("Netz").issues[0].message, /kein network-flow-Gerät/);
	});
	test("the address comes from the network-flow device of the same name, in any note", () => {
		const idx = buildIndex([
			{ path: "docs/anlage.md", frontmatter: y(`energy:\n${dev("WR", ", protocols: [{type: modbus-tcp, port: 502, unit: 3}]")}\n${dev("Batt", ", attached-to: WR")}`) },
			{ path: "docs/standort.md", frontmatter: y(`network-flow:\n${nf("WR")}`) },
		]);
		assert.deepEqual(idx.energy.flatMap((e) => e.issues), []);
		assert.equal(energyAddressEntry(idx, "WR").note.path, "docs/standort.md");
		assert.deepEqual(attachedDevices(idx, "WR").map((e) => e.block.name), ["Batt"]);
		assert.equal(idx.byNote.get("docs/anlage.md").energy.length, 2);
	});
	test("the example note is valid; the error note shows energy errors", () => {
		const idx = buildIndex(fixtureRecords());
		const pv = idx.byNote.get("Beispiel-PV-Anlage.md");
		assert.equal(pv.energy.length, 7);
		assert.deepEqual([...pv.energy, ...pv.network].flatMap((e) => e.issues), []);
		const err = idx.byNote.get("Beispiel-Fehler.md").energy[0];
		const f = err.issues.map((i) => i.field);
		for (const k of ["energy[0].kind", "energy[0].model", "energy[0].serial", "energy[0].ip", "energy[0].protocols[0].port", "energy[0].protocols[0].unit", "energy[0].protocols[0].function", "energy[0].protocols[0].user", "energy[0].protocols[1].unit", "energy[0].attached-to"])
			assert.ok(f.includes(k), k);
	});
});
