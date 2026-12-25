import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { parsePersona, parseColor, wikiValue, parseSuno, sunoLimits, lyricsStanzas, lyricsPieces, lyricsForSuno, findCodeBlocks, findLyrics, sameBlock, parseAlbum, albumTracks, parseImagePrompt, discography, parseDiscography, parseTracklist, releaseKey, showDate, syllables, lineSyllables, rhymeKey, lyricsAnalysis, isArchivePath, lyricsStructure, sectionName } = core;

describe("persona", () => {
	test("reads the profile with image, voice, colours and album link", () => {
		const { persona, issues } = parsePersona(
			y(`
name: Kagari Yomai
original: 篝 夜舞
bild: "[[Kagari Avatar.png]]"
konzept: LIGHTSICK
alter: 20
stimme:
  clean: weich
  scream: elektrisch
farben:
  - "staubiges Lila #9a86b8"
  - Aschgrau 7d7a80
  - Creme
album: "[[_Album LIGHTSICK|LIGHTSICK]]"
weitere:
  Lebt: unter einer Straßenlaterne
`),
		);
		assert.deepEqual(issues, []);
		assert.equal(persona.name, "Kagari Yomai");
		assert.equal(persona.bild, "Kagari Avatar.png");
		assert.deepEqual(persona.lines, [["Alter", "20"]]);
		assert.deepEqual(persona.stimme, [["clean", "weich"], ["scream", "elektrisch"]]);
		assert.deepEqual(persona.farben, [{ name: "staubiges Lila", hex: "#9a86b8" }, { name: "Aschgrau", hex: "#7d7a80" }, { name: "Creme" }]);
		assert.deepEqual(persona.album, { text: "LIGHTSICK", link: "_Album LIGHTSICK" });
		assert.deepEqual(persona.weitere, [["Lebt", "unter einer Straßenlaterne"]]);
	});
	test("name is required, wrong types are reported, unknown keys are free rows (1.30.3)", () => {
		const { persona, issues } = parsePersona(y(`farben: 3\nfoo: x\nleit-album: "[[_Album L|L]]"`));
		assert.equal(persona.name, "Persona");
		assert.deepEqual(issues.map((i) => i.field).sort(), ["persona.farben", "persona.name"]);
		assert.deepEqual(persona.weitere, [["Foo", "x"], ["Leit album", "[[_Album L|L]]"]]);
		assert.equal(parsePersona("Kagari").persona, undefined);
	});
	test("colours: #hex anywhere, bare six digits only at the end", () => {
		assert.deepEqual(parseColor("#abc"), { name: "#abc", hex: "#abc" });
		assert.deepEqual(parseColor("Bernstein #E7A23A"), { name: "Bernstein", hex: "#e7a23a" });
		assert.deepEqual(parseColor("Rot"), { name: "Rot" });
		assert.deepEqual(parseColor("decade"), { name: "#decade", hex: "#decade" });
	});
	test("wiki values", () => {
		assert.deepEqual(wikiValue("[[A#B|C]]"), { text: "C", link: "A" });
		assert.deepEqual(wikiValue("![[bild.png]]"), { text: "bild.png", link: "bild.png" });
		assert.deepEqual(wikiValue("nur Text"), { text: "nur Text" });
	});
});

describe("suno", () => {
	test("reads the prompt fields", () => {
		const { block, issues } = parseSuno(
			y(`
persona: "[[Kagari Yomai]]"
model: v5
style: |
  metalcore, emo
exclude: male vocals
vocal: female
weirdness: 45
style-influence: "70 %"
lyrics: "[[Sleep Tight]]"
`),
		);
		assert.deepEqual(issues, []);
		assert.deepEqual(block, {
			style: "metalcore, emo",
			exclude: "male vocals",
			model: "v5",
			vocal: "female",
			weirdness: 45,
			styleInfluence: 70,
			audioInfluence: undefined,
			title: undefined,
			persona: "Kagari Yomai",
			lyrics: "Sleep Tight",
		});
	});
	test("style is required; ranges and vocal are checked", () => {
		assert.deepEqual(parseSuno(null).issues.map((i) => i.field), ["style"]);
		const { block, issues } = parseSuno(y(`style: x\nvocal: robot\nweirdness: 120\ntempo: 3\nvoice: f29c\ntakes-b: [[Take B]]`));
		assert.deepEqual(issues.map((i) => i.field).sort(), ["vocal", "weirdness"]);
		// Unknown keys are free fields (Tobias 25.12.), unquoted wiki links included.
		assert.deepEqual(block.weitere, [["Tempo", "3"], ["Voice", "f29c"], ["Takes b", "[[Take B]]"]]);
	});
	test("limits by model", () => {
		assert.deepEqual(sunoLimits(undefined), { style: 1000, exclude: 1000, lyrics: 5000 });
		assert.deepEqual(sunoLimits("v4.5"), { style: 1000, exclude: 1000, lyrics: 5000 });
		assert.deepEqual(sunoLimits("v4"), { style: 200, exclude: 200, lyrics: 3000 });
	});
});

describe("lyrics", () => {
	const text = `[Intro - music box]

Hush now.
Close your eyes.

[Verse 1]

YOU TOLD ME WHEN TO SPEAK [scream]
(oh oh) you told me

[Whisper]
Sweet dreams.
[End]
`;
	test("stanzas without metatags; round brackets and capitals stay; a direction tag does not split", () => {
		assert.deepEqual(lyricsStanzas(text), ["Hush now.\nClose your eyes.", "YOU TOLD ME WHEN TO SPEAK\n(oh oh) you told me\nSweet dreams."]);
	});
	test("pieces mark the tags", () => {
		assert.deepEqual(lyricsPieces("a [b] c"), [
			{ text: "a ", tag: false },
			{ text: "[b]", tag: true },
			{ text: " c", tag: false },
		]);
	});
	test("text for Suno keeps the tags, trims outer blank lines", () => {
		assert.equal(lyricsForSuno("\n[Intro]\r\nla\n\n"), "[Intro]\nla");
	});
	test("finds the blocks of a note, also with ~~~ and longer fences", () => {
		const note = "# Song\n```suno\nstyle: x\n```\n\n````lyrics\n[Verse]\n```\nla\n````\n~~~lyrics\nzwei\n~~~\n";
		assert.deepEqual(findCodeBlocks(note, "suno"), ["style: x"]);
		assert.equal(findLyrics(note), "[Verse]\n```\nla");
		assert.equal(findLyrics("```text\nx\n```"), undefined);
	});
});

describe("sameBlock", () => {
	test("matches the first suno block regardless of line endings and trailing newline", () => {
		const note = "```suno\nstyle: a\n```\n\n```suno\nstyle: b\n```\n";
		const [first, second] = findCodeBlocks(note, "suno");
		assert.equal(sameBlock(first, "style: a\n"), true);
		assert.equal(sameBlock(first, "style: a\r\n"), true);
		assert.equal(sameBlock(first, second), false);
	});
});

describe("album", () => {
	test("reads the profile, unknown keys become free rows", () => {
		const { album, issues } = parseAlbum(
			y(`
titel: LIGHTSICK
interpret: "[[Akari Kills]]"
cover: "![[cover.png]]"
kurz: Konzeptalbum über eine Motte und das Licht
status: entwurf
farben: ["Lila #9a86b8"]
links:
  Hörfassung A: https://suno.com/playlist/abc
jahr: 2026
`),
		);
		assert.equal(album.titel, "LIGHTSICK");
		assert.deepEqual(album.interpret, { text: "Akari Kills", link: "Akari Kills" });
		assert.equal(album.cover, "cover.png");
		assert.deepEqual(album.links, [["Hörfassung A", "https://suno.com/playlist/abc"]]);
		assert.equal(album.farben[0].hex, "#9a86b8");
		assert.equal(issues.length, 0);
		assert.deepEqual(album.weitere, [["Jahr", "2026"]]);
	});

	test("requires a title", () => {
		const { issues } = parseAlbum({ kurz: "x" });
		assert.ok(issues.some((i) => i.severity === "error"));
	});

	test("lists the songs by track, then by link order, without old versions", () => {
		const c = (name, fm) => ({ path: `A/${name}.md`, name, ...fm });
		const tracks = albumTracks(
			"LIGHTSICK",
			"_Album LIGHTSICK",
			[
				c("Porchlight", { album: "LIGHTSICK", version: 2 }),
				c("Dead Air", { album: "LIGHTSICK", version: 3 }),
				c("Dead Air (v2)", { album: "LIGHTSICK", status: "ersetzt" }),
				c("Old", { album: "LIGHTSICK", status: "ersetzt" }),
				c("_Analyse LIGHTSICK", { album: "LIGHTSICK" }),
				c("Other", { album: "Else" }),
				c("Static I", { album: "[[_Album LIGHTSICK|LIGHTSICK]]", track: "1" }),
			],
			["Static I", "Dead Air", "Porchlight"],
		);
		assert.deepEqual(
			tracks.map((t) => [t.nr, t.title, t.version]),
			[
				[1, "Static I", undefined],
				[2, "Dead Air", "v3"],
				[3, "Porchlight", "v2"],
			],
		);
	});

	test("strips the track number from file names", () => {
		const [t] = albumTracks("X", "_Album X", [{ path: "01 Do That Again.md", name: "01 Do That Again", album: "x", track: 1 }], []);
		assert.equal(t.title, "Do That Again");
		const [m] = albumTracks("X", "_Album X", [{ path: "0 Back.md", name: "0 Back", album: "X", track: 9 }], []);
		assert.equal(m.title, "0 Back");
	});
});

describe("bildprompt", () => {
	test("plain text is the whole prompt", () => {
		const src = "Create an anime character sheet.\nLandscape 3:2.\n";
		const { block, issues } = parseImagePrompt(undefined, src);
		assert.equal(block.prompt, "Create an anime character sheet.\nLandscape 3:2.");
		assert.equal(issues.length, 0);
	});

	test("YAML with fields, links and free fields", () => {
		const { block, issues } = parseImagePrompt(
			y(`
titel: Avatar Entwurf 3
zweck: Avatar
format: "3:2"
persona: "[[Half Past Awake]]"
prompt: |-
  Create a NEW refined original anime VTuber reference sheet.
negativ: lettering, watermark
bilder:
  - "![[avatar-3.png]]"
  - "[[avatar-3b.png]]"
seed: 4
`),
			"",
		);
		assert.equal(block.prompt, "Create a NEW refined original anime VTuber reference sheet.");
		assert.equal(block.persona, "Half Past Awake");
		assert.deepEqual(block.bilder, ["avatar-3.png", "avatar-3b.png"]);
		assert.equal(block.format, "3:2");
		assert.equal(issues.length, 0);
		assert.deepEqual(block.weitere, [["Seed", "4"]]);
	});

	test("an empty block is an error", () => {
		const { issues } = parseImagePrompt(null, "  ");
		assert.ok(issues.some((i) => i.severity === "error"));
	});
});

describe("diskografie", () => {
	const rel = (path, raw, extra = {}) => ({ path, name: path.split("/").pop().replace(/\.md$/, ""), album: parseAlbum(raw).album, songs: 3, ...extra });

	test("albumkarte knows typ and erschienen", () => {
		const { album, issues } = parseAlbum({ titel: "Glow", typ: "Single", erschienen: new Date("2026-12-20T00:00:00Z") });
		assert.equal(album.typ, "single");
		assert.equal(album.erschienen, "2026-12-20");
		assert.equal(issues.length, 0);
		assert.equal(parseAlbum({ titel: "X" }).album.typ, "album");
		assert.equal(releaseKey("LP"), "album");
		const odd = parseAlbum({ titel: "X", typ: "Hörspiel" });
		assert.equal(odd.album.typ, "Hörspiel");
		assert.equal(odd.issues[0].severity, "warning");
		assert.equal(showDate("2026-12-20"), "20.12.2026");
		assert.equal(showDate("2026"), "2026");
	});

	test("groups the releases of one performer by kind and date", () => {
		const releases = [
			rel("A/_Album LIGHTSICK.md", { titel: "LIGHTSICK", interpret: "[[Akari Kills]]" }, { interpretPath: "A/Akari Kills.md" }),
			rel("A/_Single Glow.md", { titel: "Glow", typ: "single", interpret: "[[Akari Kills]]", erschienen: "2027-01-10" }, { interpretPath: "A/Akari Kills.md" }),
			rel("A/_Single Ash.md", { titel: "Ash", typ: "single", interpret: "[[Akari Kills]]", erschienen: "2026-12-01" }, { interpretPath: "A/Akari Kills.md" }),
			rel("A/_Single Later.md", { titel: "Later", typ: "single", interpret: "[[Akari Kills]]" }, { interpretPath: "A/Akari Kills.md" }),
			rel("M/_Album 8.md", { titel: "8 LIVES LEFT", interpret: "[[Mio Kurone]]" }, { interpretPath: "M/Mio Kurone.md" }),
			rel("A/_EP Text.md", { titel: "Text", typ: "ep", interpret: "Akari Kills" }),
		];
		const groups = discography("A/Akari Kills.md", "Akari Kills", releases);
		assert.deepEqual(groups.map((g) => g.label), ["Alben", "EPs", "Singles"]);
		assert.deepEqual(groups[2].releases.map((r) => r.album.titel), ["Ash", "Glow", "Later"]);
		assert.equal(discography("M/Mio Kurone.md", "Mio Kurone", releases).length, 1);
	});

	test("block options", () => {
		assert.deepEqual(parseDiscography(null).block, { typen: [] });
		const { block, issues } = parseDiscography({ interpret: "[[Mio Kurone]]", typen: ["Singles", "ep"] });
		assert.equal(block.interpret, "Mio Kurone");
		assert.deepEqual(block.typen, ["single", "ep"]);
		assert.equal(issues.length, 0);
	});
});

describe("trackliste", () => {
	test("songs, sections and free columns in first-seen order", () => {
		const { list, issues } = parseTracklist(
			y(`
- abschnitt: ACT I · THE INVITATION
- song: "[[Static I]]"
  Akt: I
  Rolle: Sprachnachricht
- song: "[[Dead Air]]"
  Rolle: Einsamkeit
  Dauer: "2:34"
- abschnitt: ACT II
  text: Konditionierung
- "[[Porchlight]]"
`),
		);
		assert.equal(issues.length, 0);
		assert.deepEqual(list.spalten, ["Akt", "Rolle", "Dauer"]);
		assert.equal(list.rows.length, 5);
		assert.deepEqual(list.rows[0], { kind: "abschnitt", text: "ACT I · THE INVITATION", extra: undefined });
		assert.equal(list.rows[1].nr, "1");
		assert.equal(list.rows[1].link, "Static I");
		assert.equal(list.rows[2].cells.Dauer, "2:34");
		assert.equal(list.rows[3].extra, "Konditionierung");
		assert.equal(list.rows[4].nr, "3");
	});

	test("spalten fixes order and choice, nr and titel override", () => {
		const { list, issues } = parseTracklist({
			titel: "LIGHTSICK",
			spalten: ["Rolle", "Akt"],
			tracks: [{ song: "[[Lightsick|LIGHTSICK]]", nr: "14", Akt: "IV", Rolle: "Erkenntnis", Notiz: "x" }, { song: "Bonus", titel: "Bonus Track" }],
		});
		assert.deepEqual(list.spalten, ["Rolle", "Akt"]);
		assert.equal(list.rows[0].title, "LIGHTSICK");
		assert.equal(list.rows[0].nr, "14");
		assert.equal(list.rows[1].title, "Bonus Track");
		assert.equal(list.rows[1].link, undefined);
		assert.equal(list.rows[1].nr, "2");
		assert.deepEqual(issues.map((i) => [i.field, i.severity]), [["trackliste.Notiz", "warning"]]);
	});

	test("errors for entries without song", () => {
		const { issues } = parseTracklist([{ Akt: "I" }, 5]);
		assert.equal(issues.length, 2);
		assert.ok(issues.every((i) => i.severity === "error"));
	});
});

describe("lyrics analysis", () => {
	test("syllables per word and line", () => {
		const cases = { the: 1, light: 1, burns: 1, lonely: 2, little: 2, radio: 3, places: 2, lives: 1, burned: 1, wanted: 2, someone: 2, everything: 3, beautiful: 3, tonight: 2 };
		for (const [w, n] of Object.entries(cases)) assert.equal(syllables(w), n, w);
		assert.equal(lineSyllables("Between the weather report"), 7);
		assert.equal(lineSyllables("Till the speakers bleed (bleed)"), 5);
		assert.equal(lineSyllables("(leave it on)"), 3);
		assert.equal(lineSyllables("Static-filled"), 3);
	});

	test("rhyme letters per stanza", () => {
		const [lines] = lyricsAnalysis(["I live on a channel\nThat nobody sells\nBetween the weather report\nAnd the church bells"]);
		assert.deepEqual(lines.map((l) => l.rhyme).join(""), "ABCB");
		assert.deepEqual(lines.map((l) => l.rhymed), [false, true, false, true]);
		assert.equal(rhymeKey("hold me tight"), rhymeKey("burning through the night"));
		assert.equal(rhymeKey("I see the glow"), rhymeKey("you never let me go"));
		assert.equal(rhymeKey("and I stay"), rhymeKey("I come back anyway"));
		const [again] = lyricsAnalysis(["a\nb"]);
		assert.equal(again[0].rhyme, "A");
	});

	test("archive folders", () => {
		assert.equal(isArchivePath("Raptured Drum/_archive/_Album X.md"), true);
		assert.equal(isArchivePath("Raptured Drum/Akari Kills/_Archiv/x.md"), true);
		assert.equal(isArchivePath("Raptured Drum/Akari Kills/_Album LIGHTSICK.md"), false);
	});
});

describe("lyrics structure", () => {
	test("section names from metatags", () => {
		assert.equal(sectionName("[Verse 1 - close-mic, soft]"), "Verse 1");
		assert.equal(sectionName("[Pre-Chorus: building]"), "Pre-Chorus");
		assert.equal(sectionName("[Hook]"), "Hook");
		assert.equal(sectionName("[Bridge (half-time)]"), "Bridge");
		assert.equal(sectionName("[Whisper]"), undefined);
	});

	test("stanzas keep their tags, sections and inline tags; breaks as lyricsStanzas", () => {
		const text = "[Intro - static]\n\nIs this on?\n\n[Verse 1]\n[Soft whisper]\nI live here\nSix. [glitch] Five.\n[Whisper]\nquiet now\n\n[End]";
		const s = lyricsStructure(text);
		assert.equal(s.stanzas.length, 2);
		assert.equal(s.stanzas[0].section, "Intro");
		assert.deepEqual(s.stanzas[1].tags, ["[Verse 1]", "[Soft whisper]"]);
		assert.equal(s.stanzas[1].section, "Verse 1");
		assert.deepEqual(s.stanzas[1].lines[1], { text: "Six. Five.", raw: "Six. [glitch] Five.", at: s.stanzas[1].lines[1].at });
		assert.deepEqual(s.stanzas[1].lines[2].lead, ["[Whisper]"]);
		assert.deepEqual(s.end, ["[End]"]);
		assert.deepEqual(s.stanzas.map((st) => st.lines.map((l) => l.text).join("\n")), lyricsStanzas(text));
	});

	test("direction tags with blank lines stay in the stanza; section tags and plain blank lines split", () => {
		const text = "[Verse 2]\nI feel you buzzing\nNineteen times\n\n[Whisper]\n\nCome home.\n\n[Explosive scream]\n\nI THROW THE PHONE\n\n[Hook]\nRun, run\n\nDon't look back\n\n[Snarl]\n\nThen I see it";
		const s = lyricsStructure(text);
		assert.deepEqual(s.stanzas.map((st) => [st.section, st.lines.map((l) => l.text)]), [
			["Verse 2", ["I feel you buzzing", "Nineteen times", "Come home.", "I THROW THE PHONE"]],
			["Hook", ["Run, run"]],
			[undefined, ["Don't look back", "Then I see it"]],
		]);
		assert.deepEqual(s.stanzas[0].lines[2].lead, ["[Whisper]"]);
		// A section set by hand splits at the tags before that line (not elsewhere).
		const m = lyricsStructure(text, new Set(["Then I see it", "Nineteen times"]));
		assert.deepEqual(m.stanzas.map((st) => st.lines.length), [4, 1, 1, 1]);
		assert.deepEqual(m.stanzas[3].tags, ["[Snarl]"]);
	});

	test("a section tag at the start of the first line", () => {
		const s = lyricsStructure("[Chorus] Turn me up\nTurn me up");
		assert.equal(s.stanzas[0].section, "Chorus");
		assert.equal(s.stanzas[0].lines[0].text, "Turn me up");
	});
});

test("trackliste: RC mark toggles status and restores the old one (1.31.0)", () => {
	const { toggleRc, isRcStatus } = core;
	const fm = { status: "entwurf", version: 6 };
	assert.equal(toggleRc(fm), "rc");
	assert.deepEqual(fm, { status: "rc", version: 6, "status-vorher": "entwurf" });
	assert.equal(toggleRc(fm), "entwurf");
	assert.deepEqual(fm, { status: "entwurf", version: 6 });
	const none = {};
	toggleRc(none);
	assert.deepEqual(none, { status: "rc" });
	assert.equal(toggleRc(none), "entwurf");
	assert.ok(isRcStatus("RC") && isRcStatus(" rc ") && !isRcStatus("entwurf") && !isRcStatus(undefined));
	const odd = { status: "RC", "status-vorher": "rc" };
	assert.equal(toggleRc(odd), "entwurf");
});
