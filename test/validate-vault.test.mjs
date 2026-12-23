// scripts/validate-vault.mjs on small vaults in the temp folder: what it checks, what it counts and
// what it never looks at. „issues 0“ in the last line is read as: all notes are fine.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const plugin = fileURLToPath(new URL("..", import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "hv-test-"));
after(() => fs.rmSync(temp, { recursive: true, force: true }));

function folder(files) {
	const dir = fs.mkdtempSync(path.join(temp, "x-"));
	for (const [name, text] of Object.entries(files)) {
		const file = path.join(dir, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	return dir;
}
/** Runs the script on a vault with these notes in homelab-docs/docs. */
async function validate(notes, gitops = "") {
	const vault = folder(Object.fromEntries(Object.entries({ "README.md": "", ...notes }).map(([name, text]) => [`homelab-docs/docs/${name}`, text])));
	const { stdout } = await promisify(execFile)(process.execPath, [path.join(plugin, "scripts/validate-vault.mjs"), vault], { env: { ...process.env, HV_PLUGIN: plugin, HV_GITOPS: gitops } });
	const lines = stdout.trimEnd().split("\n");
	const summary = lines.pop();
	return { lines, summary, issues: Number(/ issues (\d+)$/.exec(summary)[1]) };
}
const front = (yaml, body = "") => `---\n${yaml}\n---\n${body}`;
const block = (lang, body) => `\`\`\`${lang}\n${body}\n\`\`\`\n`;

const BACKUP = `backup: {schema: 1, id: a, system: restic, source: {restic: "host-a:/backup"}, schedule: {times: ["02:30"]}, tz: Europe/Berlin}`;

describe("validate-vault", () => {
	test("a vault without mistakes: everything is counted, issues 0", async () => {
		const notes = {
			"Größe.md": front(BACKUP, block("homelab-tree", "Wurzel\n  Blatt | Text")),
			"fluss.md": block("homelab-flow", "direction: right\n---\nEins -> Zwei"),
			"regeln.md": block("homelab-firewall", "interface: LAN\n---\n1 | TCP | PASS | any > ziel:443 @WEB"),
			"_nav.md": "# Teil\n\n- [[Größe]]\n- [[fluss|Der Fluss]] – mit Text\n",
			"karten.md": block("homelab-toc", "[[Größe]] | Beschreibung"),
		};
		for (const [ending, vault] of [["LF", notes], ["CRLF", Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, v.replaceAll("\n", "\r\n")]))]]) {
			const { lines, summary } = await validate(vault);
			assert.deepEqual(lines, [], ending);
			assert.match(summary, /^backup blocks 1 .* tree blocks 1 flow blocks 1 table blocks 1 firewall rules 1 nav sets 1 issues 0$/, ending);
		}
	});

	test("one mistake per note: each is named with its place and counted", async () => {
		const RULE = block("homelab-firewall", "interface: LAN\n---\n1 | TCP | PASS | any > ziel:443 @WEB");
		const { lines, issues } = await validate({
			"sicherung.md": front(BACKUP.replace("Europe/Berlin", "Europa/Berlin")),
			"baum.md": block("homelab-tree", "farbe: rot\n---\nWurzel"),
			"fluss.md": `Text\n\n${block("homelab-flow", "Eins -> Zwei\n-> Drei")}`,
			"karte.md": `Text\n\n${block("homelab-toc", "[[baum]] | gibt es\n[[fehlt]] | gibt es nicht")}`,
			"regel-1.md": RULE,
			"regel-2.md": `Text\n\n${RULE}`,
			"teil/_nav.md": "- [[baum]]\n- [[auch weg]]",
		});
		const expected = [
			/sicherung\.md backup\.tz „Europa\/Berlin“ ist keine bekannte IANA-Zeitzone/,
			/baum\.md homelab-tree unbekannte Option „farbe“/,
			/fluss\.md homelab-flow Zeile 2 Verbindung ohne Namen vor dem ersten Pfeil/,
			/karte\.md homelab-toc Zeile 5 Notiz „fehlt“ nicht gefunden/,
			/regel-2\.md homelab-firewall Zeile 6 dieselbe Regel steht schon in .*regel-1 \(Zeile 4\)/,
			/teil\/_nav\.md _nav\.md Zeile 2 \[\[auch weg\]\] nicht gefunden/,
		];
		assert.equal(lines.length, expected.length, lines.join("\n"));
		expected.forEach((e, i) => assert.match(lines[i], e));
		assert.equal(issues, expected.length);
	});

	test("_privat and _private are not read and not listed", async () => {
		const secret = front("backup: [kaputt", block("homelab-tree", "farbe: rot\n---\nWurzel"));
		const { lines, summary } = await validate({
			"_privat/geheim.md": secret,
			"teil/_private/geheim.md": secret,
			"teil/_private/_nav.md": "- [[nichts]]",
			"karte.md": block("homelab-toc", "[[geheim]] | Text"),
			"_nav.md": "- [[geheim]]",
		});
		assert.equal(lines.length, 2, lines.join("\n"));
		assert.match(lines[0], /karte\.md homelab-toc Zeile 2 Notiz „geheim“ nicht gefunden/);
		assert.match(lines[1], /docs\/_nav\.md _nav\.md Zeile 1 \[\[geheim\]\] nicht gefunden/);
		assert.match(summary, /^backup blocks 0 .* tree blocks 0 .* nav sets 1 issues 2$/);
	});

	test("a note whose frontmatter cannot be read is an issue", { todo: "BUG HV-4: validate-vault meldet „issues 0“, obwohl das Frontmatter einer Notiz nicht lesbar ist und ihre Blöcke deshalb ungeprüft bleiben" }, async () => {
		const { lines, issues } = await validate({ "a.md": front(BACKUP.slice(0, -1)) });
		assert.match(lines.join("\n"), /a\.md unexpected end of the stream/);
		assert.equal(issues, 1);
	});

	test("a block counts however its fence is written", { todo: "BUG HV-20: validate-vault übersieht Baum-, Fluss- und Tabellenblöcke, deren Zaun nicht genau aus drei Backticks und dem Namen besteht" }, async () => {
		const { issues } = await validate({ "a.md": "```homelab-tree \nfarbe: rot\n---\nWurzel\n```\n", "b.md": "~~~homelab-tree\nfarbe: rot\n---\nWurzel\n~~~\n", "c.md": "````homelab-tree\nfarbe: rot\n---\nWurzel\n````\n" });
		assert.equal(issues, 3);
	});
});

// The notes of a vault carry backslashes in their paths on Windows, the annotation doku does not.
describe("validate-vault with HV_GITOPS", { skip: path.sep === "\\" && "compares note paths with slashes" }, () => {
	const NOTES = {
		"Alarmregeln.md": front(`alarmregeln:
  schema: 1
  stufen: [{name: kritisch, weg: Push}, {name: warnung, weg: Mail}]
  regeln:
    - {name: PodHaengt, stufen: [kritisch], quelle: metriken}
    - {name: ZuWarm, stufen: [kritisch, warnung], quelle: metriken}
    - {name: Voll, stufen: [warnung], quelle: metriken}
    - {name: Aus, stufen: [kritisch], quelle: metriken}
  gatus: [{gruppe: Apps, stufe: warnung, checks: [app-a, app-b]}]
  grundschutz: [{name: k3s-app, regeln: [PodHaengt, ZuWarm, Voll, Aus]}]`),
		"faelle/Pod.md": front("stoerung: {schema: 1, titel: Pod hängt, dringlichkeit: kritisch, alarme: [PodHaengt, ZuWarm, Voll]}"),
		"faelle/Aus.md": front("stoerung: {schema: 1, titel: Aus, dringlichkeit: kritisch, alarme: [Aus]}"),
		"app.md": front("monitoring: {schema: 1, gatus: [app-a, app-b]}"),
	};
	const rule = (alert, severity, doku = "homelab-docs/docs/faelle/Pod") => ({ alert, labels: { severity }, annotations: { doku } });
	const gitops = (rules, endpoints) =>
		folder({
			// JSON is YAML too; the rules are a text inside a ConfigMap
			"apps/k3s/monitoring/manifests/rules.yaml": JSON.stringify({ data: { "rules.yaml": JSON.stringify({ groups: [{ rules }] }) } }),
			"apps/k3s/gatus/manifests/config.yaml": JSON.stringify({ endpoints }),
		});

	test("catalog, alert rules and checks agree", async () => {
		const rules = [rule("PodHaengt", "kritisch"), rule("ZuWarm", "warnung"), rule("ZuWarm", "kritisch"), rule("Voll", "warnung"), rule("Aus", "kritisch", "homelab-docs/docs/faelle/Aus")];
		const { lines, summary } = await validate(NOTES, gitops(rules, [{ name: "app-a", group: "Apps" }, { name: "app-b", group: "Apps" }]));
		assert.deepEqual(lines, []);
		assert.match(summary, /gitops rules 4 .* issues 0$/);
	});

	test("every difference is an issue", async () => {
		const rules = [rule("ZuWarm", "warnung", ""), rule("Voll", "warnung", "homelab-docs/docs/faelle/Weg"), rule("Aus", "kritisch"), rule("Neu", "kritisch")];
		const { lines, issues } = await validate(NOTES, gitops(rules, [{ name: "app-a", group: "Andere" }, { name: "app-c", group: "Apps" }]));
		assert.deepEqual(lines.map((l) => l.replace("ISSUE homelab-docs/docs/Alarmregeln.md alarmregeln.", "")), [
			"regeln[0] Regel PodHaengt fehlt in rules.yaml",
			"regeln[1].stufen ZuWarm: rules.yaml hat warnung, Katalog kritisch, warnung",
			"regeln[1] ZuWarm: Annotation doku fehlt in rules.yaml",
			"regeln[2] Voll: doku homelab-docs/docs/faelle/Weg ist kein Störungsfall",
			"regeln[3] Aus: doku homelab-docs/docs/faelle/Pod nennt die Regel nicht unter alarme",
			"regeln Regel Neu aus rules.yaml fehlt im Katalog",
			"gatus Gatus-Check „app-a“: Gruppe in Gatus Andere, im Katalog Apps",
			"gatus Gatus-Check „app-c“ (Apps) fehlt im Katalog",
			"gatus Gatus-Check „app-b“ gibt es in Gatus nicht",
		]);
		assert.equal(issues, 9);
	});
});
