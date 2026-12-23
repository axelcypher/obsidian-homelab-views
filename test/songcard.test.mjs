import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSongCard, archivedVersions, revisionList, versionLabel } from "../build/test/core.mjs";

test("songkarte: fixed fields, free rows and sections", () => {
	const { card, issues } = parseSongCard({
		art: "Opener, Ballade",
		beschreibung: "Zeile eins\nZeile zwei\n",
		bild: "[[Storyboard 1.png]]",
		tempo: 78,
		stimmung: ["düster", "leise"],
		weitere: { Produzent: "Suno v4.5" },
		verbindungen: ["[[Between Stations]]", { song: "[[Sign-Off|Abspann]]", art: "Callback", notiz: "gleiche Zeile" }, { art: "x" }],
		revisionen: [{ version: 2, datum: new Date("2026-12-17"), notiz: "Bridge gekürzt" }, "v1: erste Fassung", "[[_archive/Song (v0)]]"],
		notizen: "nur eine",
		abschnitte: { Idee: "Radio" },
	});
	assert.deepEqual(card.art, ["Opener", "Ballade"]);
	assert.equal(card.beschreibung, "Zeile eins\nZeile zwei");
	assert.equal(card.bild, "Storyboard 1.png");
	assert.deepEqual(card.zeilen, [["Tempo", "78"], ["Stimmung", "düster · leise"], ["Produzent", "Suno v4.5"]]);
	assert.deepEqual(card.verbindungen[0], { song: { text: "Between Stations", link: "Between Stations" } });
	assert.deepEqual(card.verbindungen[1], { song: { text: "Abspann", link: "Sign-Off" }, art: "Callback", notiz: "gleiche Zeile" });
	assert.equal(card.verbindungen.length, 2);
	assert.equal(issues.length, 1);
	assert.deepEqual(card.revisionen[0], { version: "v2", datum: "2026-12-17", notiz: "Bridge gekürzt", link: undefined });
	assert.deepEqual(card.revisionen[1], { version: "v1", notiz: "erste Fassung" });
	assert.deepEqual(card.revisionen[2], { version: "v0", link: "_archive/Song (v0)" });
	assert.deepEqual(card.notizen, ["nur eine"]);
	assert.deepEqual(card.abschnitte, [["Idee", "Radio"]]);
	assert.ok(parseSongCard(null).card);
	assert.equal(parseSongCard("text").card, undefined);
});

test("songkarte: version files and revision list", () => {
	assert.equal(versionLabel("3"), "v3");
	assert.equal(versionLabel("V2"), "v2");
	const files = archivedVersions("Dead Air", ["A/_archive/Dead Air (v1).md", "A/_archive/Dead Air (v2).md", "A/Dead Air.md", "A/Dead Air Remix (v1).md"]);
	assert.deepEqual(files.map((f) => f.version), ["v2", "v1"]);
	const list = revisionList("3", [{ version: "v2", notiz: "kürzer" }], files);
	assert.deepEqual(
		list.map((r) => [r.version, r.aktuell, r.notiz ?? "", r.path ?? ""]),
		[
			["v3", true, "", ""],
			["v2", false, "kürzer", "A/_archive/Dead Air (v2).md"],
			["v1", false, "", "A/_archive/Dead Air (v1).md"],
		],
	);
});

test("songcard: free fields keep wiki links, also unquoted and in lists (1.30.1)", async () => {
	const { parseSongCard, freeText } = await import("../build/test/core.mjs");
	assert.equal(freeText([["_Analyse LIGHTSICK|Analyse"]]), "[[_Analyse LIGHTSICK|Analyse]]");
	assert.equal(freeText(["[[A]]", "[[B]]"]), "[[A]] · [[B]]");
	const { card } = parseSongCard({ vorgänger: "[[Pfad/X (v2)|X v2]]", analyse: [["Y"]] });
	assert.deepEqual(card.zeilen, [["Vorgänger", "[[Pfad/X (v2)|X v2]]"], ["Analyse", "[[Y]]"]]);
});
