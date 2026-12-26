// The lyrics card writes into the song note. Whatever is clicked, only its own code block may
// change; everything around it stays byte for byte. Obsidian is the vault in test/stubs/obsidian-vault.mjs.
import { test, describe, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { core } from "./helpers.mjs";
import { answer, loadSource, settled } from "./vault.mjs";

const { App, lyricsEditor, notices, parseYaml, stringifyYaml } = await loadSource("./src/lyrics-edit");
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-07-28T12:00:00Z") });
beforeEach(() => void (notices.length = 0));

const PATH = "Songs/Über uns (Entwurf).md";
const [RAIN, DANCE, YOU] = ["I sing in the rain", "I dance", "Für dich, mein Öl"];
const TEXT = `[Verse 1]\n${RAIN}\n${DANCE}\n\n[Chorus]\n${RAIN}\n${YOU}`;
const DATA = `take: t1
audio: '[[Aufnahme 1.mp3]]'
anmerkungen:
  - id: a1
    zeile: I dance
    stelle: dance
    art: vorschlag
    ersatz: 'fly: "hoch" $&'
    status: offen
    von: agent
  - id: a2
    zeile: I dance
    art: kommentar
    notiz: |
      zwei
      Zeilen
    status: erledigt
    datum: '2026-07-01'
  - id: a3
    zeile: I sing in the rain
    bis: I dance
    art: stilmittel
    typ: Anapher
gliederung:
  - zeile: I sing in the rain
    nr: 2
    teil: Refrain
    vorher: [Solo]
reime:
  - zeile: I dance
    reim: B
klang:
  - id: k1
    art: Reim
    laut: /æ/
    stellen:
      - zeile: I dance
        stelle: dance
betonung:
  - zeile: I dance
    muster: //
    von: agent`;
/** Start and end of some words in a line, as a selection gives them. */
const span = (line, words) => [line.indexOf(words), line.indexOf(words) + words.length];
const block = (text, data) => (data ? `${text}\n\n---\n${data}` : text);

// The sung lines also stand in the prose, in tasks, inside other code blocks (another fence, a longer one) and in a second lyrics block.
const BEFORE = `---
status: aktiv
version: 3
---
# Über uns${"  "}

I dance
- [ ] I dance
- [x] I sing in the rain

~~~md
\`\`\`lyrics
I dance
\`\`\`
- [ ] nicht anfassen
~~~

\`\`\`\`md
\`\`\`lyrics
I dance
\`\`\`
\`\`\`\`

\`\`\`lyrics
`;
const AFTER = `
\`\`\`
## Mehr

\`\`\`lyrics
I sing in the rain
I dance
\`\`\`
Kosten: $& und $1\t


`;
const LF = (s) => s;
const CRLF = (s) => s.replace(/\n/g, "\r\n");

/** Runs an action of the card on a note with this block. Gives back the block after it; the rest must be untouched. */
async function edit(src, act, { eol = LF, shown = TEXT } = {}) {
	const app = new App({ [PATH]: eol(BEFORE + src + AFTER) });
	await act(lyricsEditor(app, PATH, shown), app);
	await settled();
	const out = app.vault.text.get(PATH);
	const [before, after] = [eol(BEFORE), eol(AFTER)];
	assert.equal(out.slice(0, before.length), before);
	assert.equal(out.slice(-after.length), after);
	const changed = out.slice(before.length, -after.length);
	assert.equal(changed, eol(changed.replace(/\r\n/g, "\n")), "line ends inside the block as in the rest of the note");
	return { app, block: changed.replace(/\r\n/g, "\n") };
}

/** Text and data of a block. */
function parts(src) {
	const { text, data } = core.splitLyricsBlock(src);
	return { text, data: data === undefined ? undefined : parseYaml(data) };
}

describe("lyrics card: each action changes only its own block and only its own entry", () => {
	const save = (values, button = "Speichern") => (app) => answer(app, button, values);
	// name, action, what changes in the data, the text afterwards
	const actions = [
		[
			"comment on words of a repeated line",
			(ed, app) => (ed.annotate(2, ...span(RAIN, "sing"), "kommentar"), save({ Kommentar: 'Zeile 1\n- [ ] "Zeile 2": $&\n```' })(app)),
			(d) => d.anmerkungen.push({ id: "a4", zeile: RAIN, nr: 2, stelle: "sing", art: "kommentar", notiz: 'Zeile 1\n- [ ] "Zeile 2": $&\n```', status: "offen", datum: "2026-07-28" }),
		],
		[
			"suggestion: line breaks in the replacement become spaces",
			(ed, app) => (ed.annotate(3, ...span(YOU, "Für "), "vorschlag"), save({ "Ersetzen durch": "Nur für\n  dich" })(app)),
			(d) => d.anmerkungen.push({ id: "a4", zeile: YOU, stelle: "Für", art: "vorschlag", ersatz: "Nur für dich", status: "offen", datum: "2026-07-28" }),
		],
		[
			"stylistic device over several lines",
			(ed, app) => (ed.annotate(1, 0, 0, "stilmittel", 3), save({ Stilmittel: "Kontrast" })(app)),
			(d) => d.anmerkungen.push({ id: "a4", zeile: DANCE, bis: YOU, art: "stilmittel", typ: "Kontrast", datum: "2026-07-28" }),
		],
		["edit a comment", async (ed, app) => (ed.edit("a2"), save({ Kommentar: "neu" })(app)), (d) => void (d.anmerkungen[1].notiz = "neu")],
		["reject a suggestion", (ed) => ed.setStatus("a1", "verworfen"), (d) => Object.assign(d.anmerkungen[0], { status: "verworfen", datum: "2026-07-28" })],
		["remove a device", (ed) => ed.remove("a3"), (d) => d.anmerkungen.splice(2, 1)],
		[
			"accept a suggestion: text, date and everything that hangs on the line",
			(ed) => ed.accept("a1"),
			(d) => {
				const now = 'I fly: "hoch" $&';
				Object.assign(d.anmerkungen[0], { status: "übernommen", datum: "2026-07-28" });
				d.anmerkungen[2].bis = now;
				d.reime.push({ ...d.reime[0], zeile: now });
				d.klang[0].stellen[0].zeile = now;
				d.betonung.push({ ...d.betonung[0], zeile: now });
			},
			TEXT.replace(DANCE, () => 'I fly: "hoch" $&'),
		],
		[
			"section by hand, with parts before it",
			(ed, app) => (ed.section(0, "Verse 1", false), save({ Teil: "Bridge: #1", "Davor, ohne Gesang (mehrere mit Komma)": "Intro, Solo" })(app)),
			(d) => d.gliederung.push({ zeile: RAIN, nr: 1, teil: "Bridge: #1", vorher: ["Intro", "Solo"] }), // the second one has its own section
		],
		[
			"section by hand: parts before it that come from the metatags stay automatic",
			(ed, app) => (ed.section(2, "Chorus", false, ["Solo"]), save({ Teil: "Refrain" })(app)),
			(d) => void delete d.gliederung[0].vorher,
		],
		["section back to automatic", (ed, app) => (ed.section(2, "Refrain", true, ["Solo"], true), save({}, "Automatisch")(app)), (d) => void delete d.gliederung],
		["rhyme letter by hand", (ed, app) => (ed.rhyme(3, "A", false), save({ Buchstabe: " b' " })(app)), (d) => d.reime.push({ zeile: YOU, reim: "B′" })],
		["does not rhyme", (ed, app) => (ed.rhyme(1, "B", true), save({}, "Reimt nicht")(app)), (d) => void (d.reime[0].reim = "-")],
		["words into an existing sound group", (ed, app) => (ed.connect(3, ...span(YOU, "mein")), save({})(app)), (d) => d.klang[0].stellen.push({ zeile: YOU, stelle: "mein" })],
		[
			"words into a new sound group",
			(ed, app) => (ed.connect(2, ...span(RAIN, "rain")), save({ Gruppe: "", "Art (nur neue Gruppe)": "Assonanz", "Laut (optional, nur neue Gruppe)": "/eɪ/" })(app)),
			(d) => d.klang.push({ id: "k2", art: "Assonanz", laut: "/eɪ/", stellen: [{ zeile: RAIN, nr: 2, stelle: "rain" }] }),
		],
		["change a sound group", (ed, app) => (ed.sound("k1", 0), save({ Art: "Assonanz", "Laut (optional)": "" })(app)), (d) => void (delete d.klang[0].laut, (d.klang[0].art = "Assonanz"))],
		["last passage out of a sound group", (ed, app) => (ed.sound("k1", 0), save({}, "„dance“ herausnehmen")(app)), (d) => void delete d.klang],
		["delete a sound group", (ed, app) => (ed.sound("k1"), save({}, "Gruppe löschen")(app)), (d) => void delete d.klang],
		["stress of one syllable", (ed) => ed.stress(3, 1, "////"), (d) => d.betonung.push({ zeile: YOU, muster: "/x//" })],
		["stress back to the guess: the entry goes", (ed) => ed.stress(1, 0, "//"), (d) => void delete d.betonung],
		[
			"syllables split by hand",
			(ed, app) => (ed.syllables(3, "Für dich, mein Öl", "////", false), save({ Silben: "Für dich, me|in Öl", "Betonung (optional: x unbetont, / betont, je Silbe; leer = Vorschlag)": "x / x x /" })(app)),
			(d) => d.betonung.push({ zeile: YOU, silben: ["me|in"], muster: "x/xx/" }),
		],
	];
	for (const [name, act, change, text = TEXT] of actions)
		test(name, async () => {
			for (const eol of [LF, CRLF]) {
				const { block: out, app } = await edit(block(TEXT, DATA), act, { eol });
				const data = parseYaml(DATA);
				change(data);
				assert.deepEqual(parts(out), { text, data });
				assert.deepEqual(app.vault.writes, [`process ${PATH}`], "one single write");
				assert.deepEqual(notices, []);
			}
		});

	test("what the card cannot read stays through each of them", async () => {
		// Per list an entry with a mistake, everywhere a field the card does not know, and a key it does not know.
		const odd = {
			anmerkungen: [{ id: "a9", notiz: "ohne Zeile" }, "nur Text"],
			gliederung: [{ teil: "ohne Zeile" }],
			reime: [{ zeile: DANCE, reim: "AB" }],
			klang: [{ id: "k9", art: "ohne Stellen" }],
			betonung: [{ zeile: DANCE, muster: "laut" }],
			idee: { a: ["b"] },
		};
		const withOdd = (data) => {
			for (const [key, value] of Object.entries(odd)) data[key] = Array.isArray(value) ? [...(data[key] ?? []), ...value] : value;
			return data;
		};
		const known = parseYaml(DATA);
		for (const list of [known.anmerkungen, known.gliederung, known.reime, known.klang, known.klang[0].stellen, known.betonung]) for (const entry of list) entry.grund = "von Hand";
		for (const [name, act, change, text = TEXT] of actions) {
			const { block: out } = await edit(block(TEXT, stringifyYaml(withOdd(structuredClone(known)))), act);
			const data = structuredClone(known);
			change(data);
			assert.deepEqual(parts(out), { text, data: withOdd(data) }, name);
		}
	});
});

describe("lyrics card: data part", () => {
	test("the first entry adds it, the last one takes it away; the text stays as written", async () => {
		const text = "  [Verse 1]\n[00:01.00] I sing  in the [soft] rain\nI dance";
		const shown = { shown: text };
		const added = await edit(text, (ed) => ed.stress(1, 1, "x/"), shown);
		assert.equal(added.block, `${text}\n\n---\nbetonung:\n  - zeile: I dance\n    muster: xx`);
		const gone = await edit(added.block, (ed) => ed.stress(1, 1, "xx"), shown);
		assert.equal(gone.block, text);
	});

	test("two clicks before the first write is through: both arrive", async () => {
		const { block: out } = await edit(block(TEXT, DATA), (ed) => {
			ed.setStatus("a1", "verworfen");
			ed.remove("a3");
			ed.stress(3, 0, "////");
		});
		const { data } = parts(out);
		assert.deepEqual(data.anmerkungen.map((a) => [a.id, a.status]), [["a1", "verworfen"], ["a2", "erledigt"]]);
		assert.deepEqual(data.betonung.map((b) => b.zeile), [DANCE, YOU]);
	});

	test("entries the card cannot read are not thrown away by the next click", async () => {
		// A mapping instead of a list, two letters instead of one, a comment without its line: the card reports each of them.
		for (const [data, typed] of [
			["anmerkungen:\n  a1:\n    zeile: I dance\n    notiz: lange überlegt", /lange überlegt/],
			["reime:\n  - zeile: I dance\n    reim: AB", /reim: AB/],
			["anmerkungen:\n  - id: a1\n    notiz: lange überlegt", /lange überlegt/],
		]) {
			const { block: out } = await edit(block(TEXT, data), (ed) => ed.stress(1, 1, "x/"));
			assert.match(out, typed);
		}
	});

	test("a mapping where a list belongs joins the list with the first new entry", async () => {
		const { block: out } = await edit(block(TEXT, "anmerkungen:\n  a1:\n    zeile: I dance\n    notiz: lange überlegt"), (ed, app) => (ed.annotate(1, 0, 0, "kommentar"), answer(app, "Speichern", { Kommentar: "neu" })));
		assert.deepEqual(parts(out).data.anmerkungen.map((a) => a.notiz ?? a.a1.notiz), ["neu", "lange überlegt"]);
	});

	test("unreadable passages stay in their sound group, also when the last readable one goes", async () => {
		const src = block(TEXT, "klang:\n  - id: k1\n    art: Reim\n    stellen:\n      - zeile: I dance\n        stelle: dance\n      - zeile: ohne Wörter");
		const { block: out } = await edit(src, (ed, app) => (ed.sound("k1", 0), answer(app, "„dance“ herausnehmen")));
		assert.deepEqual(parts(out).data.klang, [{ id: "k1", art: "Reim", stellen: [{ zeile: "ohne Wörter" }] }]);
	});

	test("lines of the song after --- instead of data: nothing is written, the user is told", async () => {
		const { block: out } = await edit(block(TEXT, "We walk\nWe dance"), (ed) => ed.stress(1, 1, "x/"));
		assert.equal(out, block(TEXT, "We walk\nWe dance"));
		assert.match(notices.join(), /braucht Schlüssel wie take/);
	});

	test("deleting a sound group leaves the others alone", async () => {
		const src = block(TEXT, "klang:\n  - art: Reim\n    stellen:\n      - zeile: I dance\n        stelle: dance\n  - id: k1\n    art: Assonanz\n    stellen:\n      - zeile: I sing in the rain\n        stelle: rain");
		const { block: out } = await edit(src, (ed, app) => (ed.sound("k1", 0), answer(app, "Gruppe löschen")));
		assert.equal(parts(out).data?.klang.length, 1);
	});

	test("the card of the second block leaves the first one alone, even with the same text", async () => {
		const note = `\`\`\`lyrics\n${TEXT}\n\`\`\`\n\n~~~~lyrics\n${TEXT}\n~~~~\n`;
		const app = new App({ [PATH]: note });
		lyricsEditor(app, PATH, TEXT, { kind: "lyrics", block: 1 }).stress(1, 1, "x/");
		await settled();
		assert.equal(app.vault.text.get(PATH), note.replace("\n~~~~\n", "\n\n---\nbetonung:\n  - zeile: I dance\n    muster: xx\n~~~~\n"));
	});
});

describe("lyrics card: one occurrence of a repeated line", () => {
	const HEY = "Hey\nVerse\nHey\nEnd\nHey";
	const act = async (data, click) => parts((await edit(block(HEY, stringifyYaml(data)), click, { shown: HEY })).block).data;
	test("a click changes the setting of its own occurrence", async () => {
		const reime = [{ zeile: "Hey", nr: 1, reim: "A" }, { zeile: "Hey", nr: 2, reim: "B" }];
		const rhyme = (index, button, values) => (ed, app) => (ed.rhyme(index, "B", true), answer(app, button, values));
		assert.deepEqual((await act({ reime }, rhyme(2, "Speichern", { Buchstabe: "C" }))).reime, [reime[0], { zeile: "Hey", nr: 2, reim: "C" }]);
		assert.deepEqual((await act({ reime }, rhyme(0, "Automatisch"))).reime, [reime[1]]);
		assert.deepEqual((await act({ reime }, rhyme(4, "Speichern", { Buchstabe: "C" }))).reime, [...reime, { zeile: "Hey", nr: 3, reim: "C" }]);
		const betonung = [{ zeile: "Hey", nr: 1, muster: "x" }, { zeile: "Hey", nr: 3, muster: "x" }];
		assert.deepEqual((await act({ betonung }, (ed) => ed.stress(4, 0, "x"))).betonung, [betonung[0]]);
	});
	test("an entry that is gone by the time of the click: a notice", async () => {
		for (const click of [(ed) => ed.edit("a7"), (ed) => ed.setStatus("a7", "erledigt"), (ed) => ed.remove("a7"), (ed) => ed.sound("k7")]) {
			notices.length = 0;
			const { app } = await edit(TEXT, click);
			assert.match(notices.join(), /Eintrag steht nicht mehr in der Notiz/);
			assert.equal(app.dialogs.length, 0);
		}
	});
	test("comments in the data part stay, once", async () => {
		const src = block(TEXT, "# eigene Notiz\ntake: t1 # gut\nreime:\n  # erst mal\n  - zeile: I dance\n    reim: B");
		const once = await edit(src, (ed) => ed.stress(1, 1, "x/"));
		const twice = await edit(once.block, (ed) => ed.stress(1, 0, "x/"));
		for (const { block: out } of [once, twice]) assert.deepEqual(out.match(/#.*/g), ["# eigene Notiz", "# gut", "# erst mal"]);
		assert.equal(parts(twice.block).data.take, "t1");
	});
	test("a suno block inside a list item keeps its indentation", async () => {
		const app = new App({ [PATH]: "- Song\n\n  ```suno\n  title: x\n  text: |\n    Hey\n  ```\n- mehr\n" });
		lyricsEditor(app, PATH, "Hey", { kind: "prompt" }).annotate(0, 0, 3, "kommentar");
		await answer(app, "Speichern", { Kommentar: "k" });
		const out = app.vault.text.get(PATH);
		assert.match(out, /^- Song\n\n {2}```suno\n {2}title: x\n {2}text: \|\n {4}Hey\n {2}anmerkungen:\n[^]*\n {2}```\n- mehr\n$/);
		assert.ok(out.split("\n").slice(3, -3).every((l) => l.startsWith("  ")));
	});
});

describe("lyrics card: suggestions that take a line away", () => {
	test("an empty replacement strikes the passage, as the form offers", async () => {
		const { block: out } = await edit(TEXT, async (ed, app) => {
			ed.annotate(1, ...span(DANCE, "dance"), "vorschlag");
			await answer(app, "Speichern", { "Ersetzen durch": "" });
			ed.accept("a1");
		});
		assert.deepEqual(notices, []);
		assert.equal(parts(out).text.split("\n")[2].trim(), "I");
	});

	test("comments on other lines stay with their line", async () => {
		const src = block(`${TEXT}\nEnde`, "anmerkungen:\n  - id: a1\n    zeile: I dance\n    art: vorschlag\n    ersatz: '[Guitar Solo]'\n    status: offen\n  - id: a2\n    zeile: Für dich, mein Öl\n    art: kommentar\n    notiz: zu dir\n    status: offen");
		const { block: out } = await edit(src, (ed) => ed.accept("a1"), { shown: `${TEXT}\nEnde` });
		assert.equal(parts(out).data.anmerkungen[1].zeile, YOU);
	});
});

describe("lyrics card: nothing is written", () => {
	/** The note must be the same afterwards; gives back what the user was told. */
	async function refused(src, act, options) {
		notices.length = 0;
		const { app, block: out } = await edit(src, act, options);
		assert.equal(out, src);
		assert.equal(app.dialogs.length, 0);
		return notices.join(" | ");
	}
	const clicks = {
		annotate: (ed, app) => (ed.annotate(1, 0, 1, "kommentar"), answer(app, "Speichern", { Kommentar: "x" })),
		"annotate up to this line": (ed, app) => (ed.annotate(0, 0, 0, "stilmittel", 1), answer(app, "Speichern", { Stilmittel: "Anapher" })),
		section: (ed, app) => (ed.section(1, undefined, false), answer(app, "Speichern", { Teil: "Bridge" })),
		rhyme: (ed, app) => (ed.rhyme(1, "A", false), answer(app, "Speichern", { Buchstabe: "C" })),
		connect: (ed, app) => (ed.connect(1, 0, 1), answer(app, "Speichern")),
		stress: (ed) => ed.stress(1, 0, "x/"),
		syllables: (ed, app) => (ed.syllables(1, DANCE, "x/", false), answer(app, "Speichern", { Silben: "I dan|ce" })),
	};

	test("the line reads differently by now, or another one stands in its place", async () => {
		for (const text of [TEXT.replace(DANCE, "We dance"), TEXT.replace(`${RAIN}\n`, "")])
			for (const [name, act] of Object.entries(clicks)) assert.match(await refused(block(text, DATA), act), /Text hat sich inzwischen geändert/, name);
	});

	test("a data part that is not valid YAML stays as it is", async () => {
		const broken = block(TEXT, "anmerkungen:\n  - id: a1\n   zeile: [I dance");
		for (const act of [...Object.values(clicks), (ed) => ed.setStatus("a1", "erledigt"), (ed) => ed.accept("a1")]) assert.match(await refused(broken, act), /kein gültiges YAML/);
	});

	test("cancelled forms, wrong input", async () => {
		const ask = (open, button, values) => refused(block(TEXT, DATA), (ed, app) => (open(ed), answer(app, button, values)));
		assert.equal(await ask((ed) => ed.annotate(1, 0, 1, "kommentar"), "Abbrechen", { Kommentar: "x" }), "");
		assert.equal(await ask((ed) => ed.sound("k1", 0), "Abbrechen"), "");
		assert.match(await ask((ed) => ed.rhyme(1, "B", false), "Speichern", { Buchstabe: "AB" }), /einen Buchstaben A–Z/);
		assert.match(await ask((ed) => ed.annotate(1, 0, 0, "stilmittel"), "Speichern", { Stilmittel: "  " }), /welches Stilmittel/);
		assert.match(await ask((ed) => ed.connect(1, 1, 2), "Speichern"), /zuerst Wörter markieren/);
		assert.match(await ask((ed) => ed.syllables(1, DANCE, "x/", false), "Speichern", { Silben: "I prance" }), /Wörter müssen zur Zeile passen/);
		assert.match(await ask((ed) => ed.syllables(1, DANCE, "x/", true), "Speichern", { "Betonung (optional: x unbetont, / betont, je Silbe; leer = Vorschlag)": "x/x" }), /3 Zeichen, die Zeile hat 2 Silben/);
	});

	test("a suggestion whose passage is gone or runs through a metatag", async () => {
		const accept = (text) => refused(block(text, DATA), (ed) => ed.accept("a1"), { shown: text });
		assert.match(await accept(TEXT.replace(DANCE, "I walk")), /„I dance“ steht nicht mehr im Text/);
		assert.match(await accept(TEXT.replace(DANCE, "I dan[breath]ce")), /enthält einen Metatag/);
	});

	test("a write that fails is reported", async () => {
		const app = new App({ [PATH]: BEFORE + TEXT + AFTER });
		app.vault.broken.add(`process ${PATH}`);
		lyricsEditor(app, PATH, TEXT).annotate(1, 0, 1, "kommentar");
		await answer(app, "Speichern", { Kommentar: "lange überlegt" });
		assert.match(notices.join(), /ENOSPC/);
	});

	test("the note is gone when the form is answered", async () => {
		const app = new App({ [PATH]: BEFORE + TEXT + AFTER });
		lyricsEditor(app, PATH, TEXT).annotate(1, 0, 1, "kommentar");
		app.vault.files.delete(PATH);
		await answer(app, "Speichern", { Kommentar: "x" });
		assert.deepEqual(app.vault.writes, []);
		assert.match(notices.join(), /nicht gefunden, nichts gespeichert/);
		for (const click of [(ed) => ed.edit("a2"), (ed) => ed.connect(1, 0, 1), (ed) => ed.sound("k1")]) {
			notices.length = 0;
			click(lyricsEditor(app, PATH, TEXT));
			assert.match(notices.join(), /nicht gefunden/);
		}
	});
});

describe("prompt card: only text and anmerkungen of the suno block change", () => {
	const anm = (...list) => stringifyYaml({ anmerkungen: list });
	const A1 = { id: "a1", zeile: DANCE, art: "vorschlag", ersatz: "We dance: $&", status: "offen" };
	const A2 = { id: "a2", zeile: "I walk", art: "kommentar", notiz: "gut", status: "offen" };
	const note = (last, notes, indent = "    ") => `# Lied

\`\`\`suno
# von Hand sortiert
title: "Über: uns"
take-id: t9   # gewählt
text: |
${indent}[Verse 1]
${indent}I walk

${indent}${last}
style: >-
  dark,
  slow
${notes}
negative: 'kein $1'
\`\`\`

\`\`\`lyrics
I walk
I dance
\`\`\`

`;
	const prompt = async (src, act, eol) => {
		const app = new App({ [PATH]: eol(src) });
		await act(lyricsEditor(app, PATH, "[Verse 1]\nI walk\n\nI dance", { kind: "prompt" }), app);
		await settled();
		return app.vault.text.get(PATH);
	};

	test("comment, status and an accepted suggestion", async () => {
		const src = note(DANCE, anm(A1, A2));
		for (const eol of [LF, CRLF]) {
			const commented = await prompt(src, (ed, app) => (ed.annotate(1, 0, 1, "kommentar"), answer(app, "Speichern", { Kommentar: "wer?" })), eol);
			assert.equal(commented, eol(note(DANCE, anm(A1, A2, { id: "a3", zeile: DANCE, stelle: "I", art: "kommentar", notiz: "wer?", status: "offen", datum: "2026-07-28" }))));
			const rejected = await prompt(src, (ed) => ed.setStatus("a1", "verworfen"), eol);
			assert.equal(rejected, eol(note(DANCE, anm({ ...A1, status: "verworfen", datum: "2026-07-28" }, A2))));
			const accepted = await prompt(src, (ed) => ed.accept("a1"), eol);
			// The text itself is written anew, so it takes the indentation of the plugin.
			assert.equal(accepted, eol(note("We dance: $&", anm({ ...A1, status: "übernommen", datum: "2026-07-28" }, A2), "  ")));
		}
	});

	test("first comment and last one removed", async () => {
		const without = note(DANCE, "");
		const added = await prompt(without, (ed, app) => (ed.annotate(0, 0, 6, "stilmittel"), answer(app, "Speichern", { Stilmittel: "Anapher" })), LF);
		assert.equal(added, without.replace("negative: 'kein $1'\n", () => `negative: 'kein $1'\n${anm({ id: "a1", zeile: "I walk", art: "stilmittel", typ: "Anapher", datum: "2026-07-28" })}`));
		assert.equal(await prompt(added, (ed) => ed.remove("a1"), LF), without);
	});

	test("entries the card cannot read stay in the list", async () => {
		const src = note(DANCE, anm(A1, { id: "a2", notiz: "ohne Zeile" }));
		assert.equal(await prompt(src, (ed) => ed.setStatus("a1", "verworfen"), LF), note(DANCE, anm({ ...A1, status: "verworfen", datum: "2026-07-28" }, { id: "a2", notiz: "ohne Zeile" })));
	});

	test("a comment line inside the list does not double the entries behind it", async () => {
		const list = anm(A1, A2);
		const src = note(DANCE, list.replace("  - id: a2", "# zweite Runde\n  - id: a2"));
		assert.equal((await prompt(src, (ed) => ed.setStatus("a1", "verworfen"), LF)).match(/id: a2/g).length, 1);
	});

	test("no own text or broken YAML: nothing is written, the user is told", async () => {
		for (const [src, told] of [
			["```suno\ntitle: X\nlyrics: '[[Andere Notiz]]'\n```\n", /noch keinen eigenen text/],
			["```suno\ntext: |\n  I walk\n title: X\n```\n", /kein gültiges YAML/],
			["# kein Block\n", /Kein suno-Block/],
		]) {
			notices.length = 0;
			assert.equal(await prompt(src, (ed) => ed.setStatus("a1", "erledigt"), LF), src);
			assert.match(notices.join(), told);
		}
	});
});

describe("lyrics card: the old annotationen block moves into the lyrics block with the first change", () => {
	const note = (data, old) => `# Lied\n\n\`\`\`lyrics\n${block(TEXT, data)}\n\`\`\`\n\nZwischentext\n\n${old}## Quellen\n\n- [ ] prüfen\n`;
	const old = (yaml, head = "## Anmerkungen") => `${head}\n\n\`\`\`annotationen\n${yaml}\n\`\`\`\n\n`;
	const click = async (src, eol = LF, target) => {
		const app = new App({ [PATH]: eol(src) });
		lyricsEditor(app, PATH, TEXT, target).stress(1, 1, "x/");
		await settled();
		return app.vault.text.get(PATH);
	};
	const REIME = "reime:\n  - zeile: I dance\n    reim: B";
	const STRESS = "betonung:\n  - zeile: I dance\n    muster: xx";

	test("its entries are kept, block and heading go, the rest of the note stays", async () => {
		for (const eol of [LF, CRLF]) assert.equal(await click(note("", old(REIME)), eol), eol(note(`${REIME}\n${STRESS}`, "")));
		// A heading with another name is not ours.
		assert.equal(await click(note("", old(REIME, "## Notizen"))), note(`${REIME}\n${STRESS}`, "## Notizen\n\n"));
	});

	test("a heading that still has text below it stays, blank lines at the end of the note as well", async () => {
		assert.equal(await click(note("", `${old(REIME)}### Zu Strophe 1\n\nText\n\n`)), note(`${REIME}\n${STRESS}`, "## Anmerkungen\n\n### Zu Strophe 1\n\nText\n\n"));
		assert.equal(await click(`${note("", old(REIME))}\n\n`), `${note(`${REIME}\n${STRESS}`, "")}\n\n`);
	});

	test("an old block that cannot be read is neither moved nor deleted", async () => {
		for (const yaml of ["reime: [", "reime:\n  I dance: B", "nur Text"]) {
			notices.length = 0;
			assert.equal(await click(note("", old(yaml))), note("", old(yaml)));
			assert.match(notices.join(), /annotationen-Block ist kein gültiges YAML/);
		}
	});

	test("it stays where it is when the lyrics block has data already or another block is edited", async () => {
		assert.equal(await click(note("take: t1", old(REIME))), note(`take: t1\n${STRESS}`, old(REIME)));
		const second = `\n\`\`\`lyrics\n${TEXT}\n\`\`\`\n`;
		assert.equal(await click(note("", old(REIME)) + second, LF, { kind: "lyrics", block: 1 }), note("", old(REIME)) + second.replace(`${TEXT}\n`, `${TEXT}\n\n---\n${STRESS}\n`));
	});
});
