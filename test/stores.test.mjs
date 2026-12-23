// The two stores between Obsidian and the views: which notes they read, what they notice and when
// they tell the views. Obsidian is the vault in test/stubs/obsidian-vault.mjs.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { loadSource, settled } from "./vault.mjs";

const { App, TFile, FirewallStore, HomelabStore } = await loadSource("./src/firewall-store", "./src/store");

/** A vault with a store on `docs`, how often it told the views, and the events of the app. */
function start(Store, notes, root = "docs") {
	const app = new App(notes);
	const store = new Store(app, () => root);
	const at = { app, store, told: 0 };
	store.on("changed", () => at.told++);
	const { vault } = app;
	at.write = (path, text) => {
		vault.text.set(path, text);
		if (!vault.files.has(path)) vault.files.set(path, new TFile(path));
		return store.fileChanged(vault.files.get(path), text);
	};
	at.remove = (path) => {
		vault.text.delete(path);
		vault.files.delete(path);
		store.fileRemoved(path);
	};
	return at;
}

describe("frontmatter store", () => {
	const dump = (id, more = "") => `---\nbackup:\n  - {schema: 1, id: ${id}, system: dumps, source: {restic: "a:/b"}, schedule: {times: ["07:15"]}, tz: Europe/Berlin}\n${more}---\n# Notiz\n`;
	const ids = (index) => index.backups.map((e) => e.block.id).sort();

	test("private folders are left out, on the first read and on changes", () => {
		const at = start(HomelabStore, { "docs/a.md": dump("a"), "docs/_privat/b.md": dump("b"), "_private/c.md": dump("c") }, "");
		assert.deepEqual(ids(at.store.index()), ["a"]);
		assert.equal(at.write("docs/_privat/b.md", dump("neu")), false);
		assert.deepEqual([ids(at.store.index()), at.told], [["a"], 0]);
	});

	test("only a change of the homelab data rebuilds the index and tells the views", () => {
		const at = start(HomelabStore, { "docs/a.md": dump("a"), "docs/leer.md": "# leer\n" });
		const index = at.store.index();
		assert.equal(at.write("docs/a.md", `${dump("a", "status: neu\n")}mehr Text`), false);
		assert.equal(at.write("docs/leer.md", "---\nstatus: neu\n---\n"), false);
		at.remove("docs/leer.md");
		assert.equal(at.store.index(), index);
		assert.deepEqual([at.told, at.store.version], [0, 0]);

		assert.equal(at.write("docs/a.md", dump("umbenannt")), true);
		assert.equal(at.write("docs/neu.md", dump("neu")), true);
		assert.deepEqual(ids(at.store.index()), ["neu", "umbenannt"]);
		assert.equal(at.write("docs/neu.md", "# ohne Daten\n"), true);
		at.remove("docs/a.md");
		assert.deepEqual(ids(at.store.index()), []);
		assert.equal(at.told, 4);
	});

	test("headings count only for notes with Home Assistant entries", () => {
		const ha = (heading) => `---\nha:\n  - {schema: 1, kind: automation, name: Licht}\n---\n## ${heading}\n`;
		const at = start(HomelabStore, { "docs/ha.md": ha("Licht"), "docs/a.md": dump("a") });
		at.store.index();
		assert.equal(at.write("docs/ha.md", ha("Lampe")), true);
		assert.equal(at.write("docs/a.md", dump("a").replace("# Notiz", "# Anders")), false);
	});

	test("a note outside the root sees the root and its direct neighbours", () => {
		const at = start(HomelabStore, { "docs/tief/a.md": dump("a"), "Ideen/x.md": "# x\n", "Ideen/y.md": dump("y"), "Ideen/tief/z.md": dump("z"), "Andere/w.md": dump("w") });
		assert.deepEqual(ids(at.store.indexForNote("Ideen/x.md")), ["a", "y"]);
		assert.deepEqual(ids(at.store.indexForNote("docs/b.md")), ["a"]);
		assert.deepEqual(["docs", "docs/tief", "Ideen", undefined].map((p) => at.store.baseFolder(p)), ["docs", "docs", "Ideen", "docs"]);
	});

	test("a neighbour outside the root that is deleted disappears", { todo: "BUG HV-16: gelöschte Nachbarnotizen außerhalb des Wurzelordners bleiben in der Karte stehen" }, () => {
		const at = start(HomelabStore, { "Ideen/x.md": "# x\n", "Ideen/y.md": dump("y") });
		assert.deepEqual(ids(at.store.indexForNote("Ideen/x.md")), ["y"]);
		at.remove("Ideen/y.md");
		assert.deepEqual(ids(at.store.indexForNote("Ideen/x.md")), []);
	});
});

describe("firewall store", () => {
	const rules = (...nrs) => `# Regeln\n\n\`\`\`homelab-firewall\ninterface: WAN\n---\n${nrs.map((nr) => `${nr} | TCP | PASS | any > svc_app:${nr} @WEB`).join("\n")}\n\`\`\`\n`;
	const nrs = (at, folder) => at.store.collection(folder)?.entries.map((e) => `${e.path.split("/").pop()} ${e.rule.seq}`).sort();
	const messages = (at) => at.store.collection().problems.flatMap((p) => p.issues.map((i) => `${p.path}: ${i.message}`));
	const loaded = async (notes, root) => {
		const at = start(FirewallStore, notes, root);
		assert.equal(at.store.collection(), undefined);
		await settled();
		return at;
	};

	test("reads each note with a code block once, never a private one", async () => {
		const notes = { "docs/a.md": rules(1), "docs/b.md": rules(2, 3), "docs/text.md": "homelab-firewall\n", "docs/_privat/p.md": rules(4), "Andere/x.md": rules(5) };
		const at = await loaded(notes);
		assert.equal(at.told, 1);
		assert.deepEqual(nrs(at), ["a.md 1", "b.md 2", "b.md 3"]);
		assert.deepEqual(at.app.vault.reads, ["docs/a.md", "docs/b.md"]);
		// The whole vault: read when it is asked for, without reading the first folder again.
		assert.equal(nrs(at, ""), undefined);
		await settled();
		assert.deepEqual(nrs(at, ""), ["a.md 1", "b.md 2", "b.md 3", "x.md 5"]);
		assert.deepEqual(nrs(at, "Andere"), ["x.md 5"]);
		assert.deepEqual(at.app.vault.reads, ["docs/a.md", "docs/b.md", "Andere/x.md"]);
	});

	test("edits, deleted and moved notes", async () => {
		const at = await loaded({ "docs/a.md": rules(1), "docs/b.md": rules(2) });
		at.write("docs/a.md", `${rules(1)}mehr Text\n`);
		assert.equal(at.told, 1);
		at.write("docs/a.md", rules(1, 7));
		at.write("docs/neu.md", rules(8));
		at.write("docs/b.md", "# keine Regeln mehr\n");
		assert.deepEqual(nrs(at), ["a.md 1", "a.md 7", "neu.md 8"]);
		at.remove("docs/neu.md");
		assert.deepEqual(nrs(at), ["a.md 1", "a.md 7"]);
		for (const [to, left] of [["docs/tief/c.md", ["c.md 1", "c.md 7"]], ["docs/_privat/c.md", []]]) {
			const { vault } = at.app;
			const [from] = [...vault.files.keys()].filter((p) => vault.text.get(p)?.includes("homelab-firewall"));
			vault.text.set(to, vault.text.get(from));
			vault.files.set(to, new TFile(to));
			vault.text.delete(from);
			vault.files.delete(from);
			at.store.fileRenamed(vault.files.get(to), from);
			await settled();
			assert.deepEqual(nrs(at), left);
		}
		at.write("docs/_privat/c.md", rules(9));
		assert.deepEqual(nrs(at), []);
		assert.deepEqual(at.app.vault.reads.filter((p) => p.includes("_privat")), []);
	});

	test("one note that cannot be read does not hide the others", async (t) => {
		const log = t.mock.method(console, "error", () => {});
		const at = start(FirewallStore, { "docs/a.md": rules(1), "docs/b.md": rules(2) });
		at.app.vault.read = async (file) => {
			if (file.path === "docs/a.md") throw new Error("EBUSY");
			return rules(2);
		};
		at.store.collection();
		await settled();
		assert.deepEqual(nrs(at), ["b.md 2"]);
		assert.equal(log.mock.callCount(), 1);
	});

	test("broken options of one block are reported, its rules stay", async () => {
		const at = await loaded({ "docs/a.md": rules(1).replace("interface: WAN", "interface: [WAN"), "docs/b.md": rules(2) });
		assert.deepEqual(nrs(at), ["a.md 1", "b.md 2"]);
		assert.match(messages(at).join(), /docs\/a\.md: .*kein gültiges YAML/);
	});

	test("a rule that stands twice is reported once, and no longer when one of them is gone", { todo: "BUG HV-3: die Meldung über eine doppelte Firewall-Regel vervielfacht sich mit jeder Änderung und bleibt nach dem Aufräumen stehen" }, async () => {
		const at = await loaded({ "docs/a.md": rules(1), "docs/b.md": rules(1), "docs/c.md": rules(2) });
		assert.equal(messages(at).length, 1);
		at.write("docs/c.md", rules(3));
		assert.equal(messages(at).length, 1);
		at.write("docs/a.md", "# aufgeräumt\n");
		assert.equal(messages(at).length, 0);
	});

	test("the line of a rule follows when text is added above its block", { todo: "BUG HV-17: Text über einem Firewall-Block verschiebt die Zeilennummern seiner Regeln nicht mit" }, async () => {
		const at = await loaded({ "docs/a.md": rules(1) });
		const line = () => at.store.collection().entries[0].noteLine;
		assert.equal(line(), 6);
		at.write("docs/a.md", `neu\nneu\n${rules(1)}`);
		assert.equal(line(), 8);
	});

	test("other settings during the first read: everything is read again", { todo: "BUG HV-15: eine Änderung der Einstellungen während des ersten Einlesens lässt Firewall-Regeln fehlen" }, async () => {
		const at = start(FirewallStore, { "docs/a.md": rules(1), "docs/b.md": rules(2), "docs/c.md": rules(3) });
		at.store.collection();
		await Promise.resolve();
		at.store.reset();
		at.store.collection();
		await settled();
		assert.deepEqual(nrs(at), ["a.md 1", "b.md 2", "c.md 3"]);
	});
});
