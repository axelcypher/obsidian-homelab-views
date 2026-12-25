// The code blocks as the plugin draws them from a vault: broken options stay the problem of one
// block, and nothing from a private folder ever shows up.
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { Element } from "./stubs/dom.mjs";
import { loadSource, settled } from "./vault.mjs";

const { App, BLOCKS, FirewallStore, HomelabStore, HomelabViewsPlugin } = await loadSource("./src/main as HomelabViewsPlugin", "./src/store", "./src/firewall-store");
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-26T14:00:00Z") });

/** A note with one entry of every kind; all of them carry its name. */
const note = (name) => `---
app: {schema: 1, name: app-${name}, what: Text, platform: docker}
backup: {schema: 1, id: backup-${name}, system: dumps, source: {files: "host-a:/x"}, schedule: {times: ["02:30"]}, tz: Europe/Berlin}
energy: {schema: 1, name: energy-${name}, kind: meter, vendor: X, model: Y}
ha: {schema: 1, kind: automation, name: ha-${name}}
monitoring: {schema: 1, gatus: [monitoring-${name}]}
network-flow: {schema: 1, kind: machine, name: network-${name}, type: vm}
tasks: {schema: 1, id: tasks-${name}, kind: update, what: Text, runner: {cron: host-a}, schedule: {times: ["03:30"]}, tz: Europe/Berlin}
---
\`\`\`homelab-firewall
interface: LAN
---
1 | TCP | PASS | any > firewall-${name}:443 @WEB
\`\`\`
`;
const VIEWS = ["backup", "schedule", "tasks", "network", "card", "apps", "energy", "ha", "monitoring", "firewall"].map((v) => BLOCKS.find((b) => b.startsWith(`homelab-${v}`)));

/** The text of a block that stands in the note docs/offen.md. */
async function draw(kind, source = "", { root = "docs", at = "docs/offen.md" } = {}) {
	const app = new App({ "docs/offen.md": note("offen"), "docs/_privat/geheim.md": note("geheim"), "_private/geheim2.md": note("geheim2") });
	const plugin = Object.assign(Object.create(HomelabViewsPlugin.prototype), {
		app,
		settings: { displayTz: "Europe/Berlin", rootFolder: root },
		store: new HomelabStore(app, () => root),
		firewall: new FirewallStore(app, () => root),
	});
	const render = () => {
		const page = new Element("div");
		plugin.renderBlock(kind, source, page, at, {});
		return page;
	};
	render(); // starts reading the firewall rules
	await settled();
	return render();
}

describe("code blocks in a vault", () => {
	test("options that are no YAML: the block says so instead of failing", async () => {
		for (const kind of BLOCKS) assert.match((await draw(kind, "title: [\n---\nEins | 2")).textContent, /sind kein gültiges YAML/, kind);
	});

	test("every view shows the notes of the root folder and never a private one", async () => {
		assert.equal(new Set(VIEWS).size, 10);
		for (const kind of VIEWS)
			for (const [source, root] of [["", "docs"], ["", ""], ["path: docs/_privat", "docs"], ["path: _private", "docs"]]) {
				const { textContent } = await draw(kind, source, { root });
				if (!source) assert.match(textContent, /-offen/, `${kind} in „${root}“`);
				assert.doesNotMatch(textContent, /-geheim/, `${kind} ${source} in „${root}“`);
			}
	});

	test("a card or a link to a private note tells nothing about it", async () => {
		assert.match((await draw("homelab-card", 'note: "[[offen]]"')).textContent, /app-offen/);
		assert.equal((await draw("homelab-card", 'note: "[[geheim]]"')).textContent, "Private Notizen werden nicht gelesen.");
		assert.equal((await draw("homelab-card", "", { at: "docs/_privat/geheim.md" })).textContent, "Private Notizen werden nicht gelesen.");
		assert.match((await draw("homelab-card", 'note: "[[fehlt]]"')).textContent, /Notiz „fehlt“ nicht gefunden/);
		// The contents list shows platform and link of the open note, of the private one only what stands in the block.
		const list = await draw("homelab-toc", "[[offen]] | Text\n[[geheim]] | Text");
		assert.equal(list.textContent, "offenDockerTextgeheimText");
		assert.deepEqual(list.all().flatMap((e) => e.attrs.href ?? []), ["docs/offen.md"]);
	});
});
