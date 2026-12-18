import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { core, y } from "./helpers.mjs";

const { parsePersona, parseColor, wikiValue, parseSuno, sunoLimits, lyricsStanzas, lyricsPieces, lyricsForSuno, findCodeBlocks, findLyrics, sameBlock, parseAlbum, albumTracks, parseImagePrompt } = core;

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
	test("name is required, unknown keys and wrong types are reported", () => {
		const { persona, issues } = parsePersona(y(`farben: 3\nfoo: x`));
		assert.equal(persona.name, "Persona");
		assert.deepEqual(issues.map((i) => i.field).sort(), ["persona.farben", "persona.foo", "persona.name"]);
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
		const { issues } = parseSuno(y(`style: x\nvocal: robot\nweirdness: 120\ntempo: 3`));
		assert.deepEqual(issues.map((i) => i.field).sort(), ["tempo", "vocal", "weirdness"]);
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
	test("stanzas without metatags; round brackets and capitals stay", () => {
		assert.deepEqual(lyricsStanzas(text), ["Hush now.\nClose your eyes.", "YOU TOLD ME WHEN TO SPEAK\n(oh oh) you told me", "Sweet dreams."]);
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
	test("reads the profile and flags unknown keys", () => {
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
		assert.equal(issues.length, 1);
		assert.match(issues[0].field, /jahr/);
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

	test("YAML with fields, links and unknown keys", () => {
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
		assert.equal(issues.length, 1);
		assert.match(issues[0].field, /seed/);
	});

	test("an empty block is an error", () => {
		const { issues } = parseImagePrompt(null, "  ");
		assert.ok(issues.some((i) => i.severity === "error"));
	});
});
