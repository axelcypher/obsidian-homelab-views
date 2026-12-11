import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { parseMonitoring, parseStoerung, parseAlarmregeln, buildIndex, regelnOf } = core;
const msgs = (issues) => issues.map((i) => `${i.field}: ${i.message}`);

const REG = y(`
alarmregeln:
  schema: 1
  stufen:
    - {name: notfall, weg: Push dringend und Mail, wiederholung: 1 h}
    - {name: kritisch, weg: Push und Mail, wiederholung: 4 h}
    - {name: warnung, weg: Mail, wiederholung: 24 h}
    - {name: watchdog, weg: Ping an healthchecks.io}
  regeln:
    - {name: PodHaengt, stufen: [kritisch], quelle: metriken, was: Pod hängt}
    - {name: CnpgInstanzAus, stufen: [kritisch], quelle: metriken}
    - {name: CpuTemperaturHoch, stufen: [warnung, kritisch], quelle: metriken}
    - {name: Watchdog, stufen: [watchdog], quelle: watchdog}
  gatus:
    - {gruppe: Apps k3s, stufe: warnung, nach: 3 min, checks: [Vaultwarden, Immich]}
    - {gruppe: Proxmox & Storage, stufe: kritisch, checks: [sol]}
  grundschutz:
    - {name: k3s-app, was: jede App in k3s, regeln: [PodHaengt]}
`);

const rec = (path, fm) => ({ path, frontmatter: fm });

describe("monitoring schemas (schema 1)", () => {
	test("valid catalog, component and case", () => {
		const [r] = parseAlarmregeln(REG.alarmregeln);
		assert.deepEqual(r.issues, []);
		assert.equal(r.block.regeln.length, 4);
		const [m] = parseMonitoring(y("schema: 1\ngatus: [Vaultwarden]\nregeln: [CnpgInstanzAus]\ndashboards: [https://grafana.example/d/x]\nluecken: [kein Login-Check]"));
		assert.deepEqual(m.issues, []);
		const [s] = parseStoerung(y("schema: 1\ntitel: Datenbank aus\ndringlichkeit: kritisch\nalarme: [CnpgInstanzAus]\nkomponenten: [vaultwarden]"));
		assert.deepEqual(s.issues, []);
	});

	test("unknown keys, wrong levels, duplicate checks", () => {
		const [r] = parseAlarmregeln(
			y(`schema: 1
stufen: [{name: kritisch}]
regeln: [{name: A, stufen: [laut], quelle: metriken}, {name: A, stufen: [kritisch], quelle: nirgends}]
gatus: [{gruppe: X, checks: [a]}, {gruppe: Y, checks: [a]}]
grundschutz: [{name: g, regeln: [B]}]`),
		);
		const m = msgs(r.issues).join("\n");
		assert.match(m, /regeln\[0\]\.stufen\[0\]: „laut“ ist keine der Stufen/);
		assert.match(m, /regeln\[1\]\.quelle/);
		assert.match(m, /regeln\[1\]\.name: „A“ steht doppelt/);
		assert.match(m, /gatus\[1\]\.checks\[0\]: „a“ steht schon in der Gruppe „X“/);
		assert.match(m, /grundschutz\[0\]\.regeln\[0\]: unbekannte Regel „B“/);
		const [mo] = parseMonitoring(y("schema: 1\nlogs: [x]"));
		assert.match(msgs(mo.issues).join("\n"), /monitoring\.logs: Log-Regeln stehen wie alle Regeln unter regeln/);
		const [s] = parseStoerung(y("schema: 1\ntitel: x\ndringlichkeit: kritisch"));
		assert.match(msgs(s.issues).join("\n"), /braucht alarme, gatus oder symptome/);
	});

	test("index: baseline by platform, cases per component, completeness of the catalog", () => {
		const index = buildIndex([
			rec("docs/monitoring/Alarmregeln.md", REG),
			rec("docs/apps/vaultwarden.md", {
				app: { schema: 1, name: "vaultwarden", what: "x", platform: "k3s" },
				monitoring: { schema: 1, gatus: ["Vaultwarden"], regeln: ["CnpgInstanzAus"] },
			}),
			rec("docs/apps/immich.md", {
				app: { schema: 1, name: "immich", what: "x", platform: "k3s" },
				monitoring: { schema: 1, gatus: ["Vaultwarden", "Unbekannt"], regeln: ["Fehlt"] },
			}),
			rec("docs/monitoring/stoerungen/Datenbank aus.md", {
				stoerung: { schema: 1, titel: "Datenbank aus", dringlichkeit: "kritisch", alarme: ["CnpgInstanzAus"], komponenten: ["[[vaultwarden]]", "gibtsnicht"] },
			}),
			rec("docs/monitoring/stoerungen/Pod.md", { stoerung: { schema: 1, titel: "Pod hängt", dringlichkeit: "laut", alarme: ["PodHaengt"], gatus: ["Immich"] } }),
		]);
		const vw = index.monitoring.find((m) => m.note.name === "vaultwarden");
		assert.deepEqual(vw.grundschutz, ["k3s-app"]);
		assert.equal(vw.grundschutzAuto, true);
		assert.deepEqual(regelnOf(vw, index).map((r) => r.name), ["CnpgInstanzAus", "PodHaengt"]);
		assert.deepEqual(vw.faelle.map((s) => s.block.titel), ["Datenbank aus"]);
		assert.match(msgs(vw.issues).join("\n"), /steht auch bei „immich“/);
		assert.equal(index.komponenteByCheck.has("Vaultwarden"), false);
		const im = index.monitoring.find((m) => m.note.name === "immich");
		const imMsgs = msgs(im.issues).join("\n");
		assert.match(imMsgs, /gatus\[0\]: Gatus-Check „Vaultwarden“ steht auch bei „vaultwarden“/);
		assert.match(imMsgs, /gatus\[1\]: Gatus-Check „Unbekannt“ steht nicht in den Alarmregeln/);
		assert.match(imMsgs, /regeln\[0\]: Regel Fehlt steht nicht in den Alarmregeln/);
		const db = index.stoerungen.find((s) => s.block.titel === "Datenbank aus");
		assert.deepEqual(db.komponenten.map((k) => k.note.name), ["vaultwarden"]);
		assert.match(msgs(db.issues).join("\n"), /komponenten\[1\]: „gibtsnicht“: keine Notiz mit monitoring-Block/);
		const pod = index.stoerungen.find((s) => s.block.titel === "Pod hängt");
		assert.match(msgs(pod.issues).join("\n"), /dringlichkeit: laut ist keine der Stufen/);
		const reg = msgs(index.alarmregeln.issues).join("\n");
		assert.match(reg, /Regel CpuTemperaturHoch gehört zu keiner Komponente/);
		assert.match(reg, /Regel CpuTemperaturHoch hat keinen Fall/);
		assert.doesNotMatch(reg, /Watchdog hat keinen Fall/);
		assert.match(reg, /Gatus-Check „sol“ gehört zu keiner Komponente/);
		assert.doesNotMatch(reg, /„Vaultwarden“ gehört zu keiner/);
		assert.match(reg, /„Immich“ gehört zu keiner/);
	});

	test("two catalogs: neither counts", () => {
		const index = buildIndex([rec("a.md", REG), rec("b.md", REG)]);
		assert.equal(index.alarmregeln, undefined);
		assert.match(msgs(index.alarmregelnAll[0].issues).join("\n"), /nur einen alarmregeln-Block/);
	});
});
