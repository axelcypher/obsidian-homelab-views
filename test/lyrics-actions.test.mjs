// The one-off actions of the lyrics card that touch more than its block: prompt versions with an
// archive copy, LRC files, new blocks and times. Obsidian is the vault in test/stubs/obsidian-vault.mjs.
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { answer, loadSource, settled } from "./vault.mjs";

const { App, lyricsActions, notices, parseYaml, splitLyricsBlock } = await loadSource("./src/lyrics-edit", "./src/model/lyricsblock");
beforeEach(() => void (notices.length = 0));

const DIR = "Musik/Über uns";
const PATH = `${DIR}/Lied (Entwurf).md`;
const LF = (s) => s;
const CRLF = (s) => s.replace(/\n/g, "\r\n");

const HEAD = "---\nstatus: aktiv\nversion: 3\n---\n";
const OPEN = { id: "a1", zeile: "I walk", art: "kommentar", notiz: "bleibt", status: "offen" };
const suno = (text, stand, notes = "") => `\`\`\`suno
# von Hand
title: "Über: uns"
take-id: t9   # gewählt
text: |
${text.replace(/^(?=.)/gm, "  ")}
text-stand: ${stand}
${notes}style: dark
\`\`\`
`;
const PROMPT = "[Verse 1]\nI walk\n\n[Whisper]\nI dance: $&";
const NOTES = "anmerkungen:\n  - id: a1\n    zeile: I walk\n    art: kommentar\n    notiz: bleibt\n    status: offen\n";
const DONE = "  - id: a2\n    zeile: I walk\n    art: kommentar\n    notiz: geklärt\n    status: erledigt\n";
const SUNG = "[Verse 1]\n[00:01.00] I walk\n[00:03.50] I dance: $&\n\n[Outro]\n[00:09.00] Öl";
const DATA = "take: t1\nreime:\n  - zeile: I walk\n    reim: A";
const lyrics = (text, data = DATA) => `\`\`\`lyrics\n${text}${data ? `\n\n---\n${data}` : ""}\n\`\`\`\n`;
const MID = "\nI walk\n- [ ] I dance: $&\n\n";
const TAIL = "Kosten: 3 €\n\n\n";
const note = (prompt, sung) => `${HEAD}${prompt}${MID}${sung}${TAIL}`;
const NOTE = note(suno(PROMPT, "generiert", NOTES + DONE), lyrics(SUNG));

/** A vault with this note (and others), the actions of its lyrics card and what they copied. */
function open(src = NOTE, { path = PATH, others = {}, ...ctx } = {}) {
	const app = new App({ [path]: src, ...others });
	const copied = [];
	const actions = lyricsActions(app, path, { block: 0, chosenTake: "t9", title: "Lied", artist: "alice", copy: async (t) => void copied.push(t), ...ctx });
	return { app, actions, copied, text: (p = path) => app.vault.text.get(p) };
}
const body = (text) => text.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");
const frontmatter = (text) => parseYaml(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)[1]);

describe("sung version as the next prompt version", () => {
	const ARCHIVE = `${DIR}/_archive/Lied (Entwurf) (v3).md`;

	test("the old note is archived unchanged, then text, state, open notes and version change", async () => {
		for (const eol of [LF, CRLF]) {
			const { app, actions, text } = open(eol(NOTE));
			actions.toPrompt();
			await answer(app, "Mit Metatags");
			assert.equal(body(text(ARCHIVE)), eol(body(NOTE)));
			assert.deepEqual(frontmatter(text(ARCHIVE)), { status: "ersetzt", version: 3 });
			assert.deepEqual(frontmatter(text()), { status: "aktiv", version: 4 });
			// Times never reach the prompt; closed notes stay behind in the archive.
			assert.equal(body(text()), eol(body(note(suno("[Verse 1]\nI walk\nI dance: $&\n\n[Outro]\nÖl", "überarbeitet", NOTES), lyrics(SUNG)))));
			assert.match(notices.join(), /Prompt-Version 4 angelegt, alte Fassung in .*\(v3\)\.md/);
			assert.deepEqual(app.vault.writes.slice(0, 2), [`folder ${DIR}/_archive`, `create ${ARCHIVE}`], "archived before the note changes");
		}
	});

	test("without metatags; a note in the vault root without a version", async () => {
		const { app, actions, text } = open(NOTE.replace("version: 3\n", ""), { path: "Lied.md" });
		actions.toPrompt();
		await answer(app, "Ohne Metatags");
		assert.equal(body(text("_archive/Lied (v1).md")), body(NOTE));
		assert.equal(frontmatter(text()).version, 2);
		assert.equal(body(text()), body(note(suno("I walk\nI dance: $&\n\nÖl", "überarbeitet", NOTES), lyrics(SUNG))));
	});

	test("an archive of this version exists: nothing is asked or overwritten", async () => {
		const { app, actions, text } = open(NOTE, { others: { [ARCHIVE]: "alt" } });
		actions.toPrompt();
		await settled();
		assert.equal(app.dialogs.length, 0);
		assert.equal(text(ARCHIVE), "alt");
		assert.match(notices.join(), /gibt es schon.*version: 3/);
	});

	test("a step fails: the note itself is still as it was and the user is told", async () => {
		for (const step of [`folder ${DIR}/_archive`, `create ${ARCHIVE}`, `process ${ARCHIVE}`, `process ${PATH}`]) {
			notices.length = 0;
			const { app, actions, text } = open();
			app.vault.broken.add(step);
			actions.toPrompt();
			await answer(app, "Mit Metatags");
			assert.equal(text(), NOTE, step);
			assert.match(notices.join(), /^Lyrics: ENOSPC/, step);
		}
	});

	test("nothing to put into the prompt: no new version", async () => {
		for (const src of [`${HEAD}${lyrics(SUNG)}`, note(suno(PROMPT, "generiert"), lyrics("", ""))]) {
			const { app, actions, text } = open(src);
			actions.toPrompt();
			await settled();
			if (app.dialogs.length) await answer(app, "Mit Metatags");
			assert.equal(text(), src);
		}
	});
});

describe("prompt as the sung version", () => {
	test("replaces only the text of the block, its data stays", async () => {
		for (const eol of [LF, CRLF])
			for (const [button, text] of [
				["Mit Metatags", PROMPT],
				["Ohne Metatags", "I walk\nI dance: $&"],
			]) {
				const card = open(eol(NOTE));
				card.actions.fromPrompt();
				await answer(card.app, button);
				assert.equal(card.text(), eol(NOTE.replace(lyrics(SUNG), () => lyrics(text))));
			}
	});

	test("cancelled, or without a usable prompt: nothing changes", async () => {
		const cancelled = open();
		cancelled.actions.fromPrompt();
		await answer(cancelled.app, "Abbrechen");
		assert.equal(cancelled.text(), NOTE);
		for (const [prompt, told] of [["", /Kein suno-Block/], ["```suno\ntitle: X\n```\n", /keinen eigenen text/], ["```suno\ntext: [\n```\n", /kein gültiges YAML/]]) {
			notices.length = 0;
			const { app, actions, text } = open(note(prompt, lyrics(SUNG)));
			actions.fromPrompt();
			await settled();
			assert.equal(app.dialogs.length, 0);
			assert.equal(text(), note(prompt, lyrics(SUNG)));
			assert.match(notices.join(), told);
		}
	});

	test("a separator line in the prompt does not cut the text in two", async () => {
		const { app, actions, text } = open(note(suno("I walk\n---\nI dance", "generiert"), lyrics("", "")));
		actions.fromPrompt();
		await answer(app, "Mit Metatags");
		assert.match(splitLyricsBlock(/```lyrics\n([\s\S]*?)\n```/.exec(text())[1]).text, /I dance/);
	});
});

test("a write that fails is reported", async () => {
	for (const run of [(a) => a.saveTimes(new Map([[1, 0]])), (a) => a.assignTake(), (a) => a.exportLrc()]) {
		notices.length = 0;
		const { app, actions } = open();
		for (const write of [`process ${PATH}`, `create ${DIR}/Lied (Entwurf).lrc`]) app.vault.broken.add(write);
		run(actions);
		await settled();
		assert.match(notices.join(), /ENOSPC/);
	}
});

describe("LRC", () => {
	const LRC = "\ufeff[ti:Lied]\r\n[00:01.00]Ich gehe $&\r\n[00:02.00]\r\n[00:03.00] - [ ] Öl\r\n";
	const TIMED = "[00:01.00] Ich gehe $&\n\n[00:03.00] - [ ] Öl";

	test("import: pasted or from a file, only text and take of the block change", async () => {
		const others = { [`${DIR}/Lied (Entwurf).lrc`]: LRC, "Andere/b.lrc": "x", [`${DIR}/_privat/c.lrc`]: LRC };
		for (const [values, take] of [
			[{ "oder LRC-Text": LRC, "Take dieser Aufnahme": "" }, "t1"],
			[{}, "t9"],
		]) {
			const { app, actions, text } = open(CRLF(NOTE), { others });
			actions.importLrc();
			const choices = app.dialogs[0].contentEl.all().filter((e) => e.tag === "option").map((e) => e.value);
			assert.deepEqual(choices, ["", `${DIR}/Lied (Entwurf).lrc`, "Andere/b.lrc"], "own folder first, private files are not offered");
			await answer(app, "Importieren", values);
			assert.equal(text(), CRLF(NOTE.replace(lyrics(SUNG), () => lyrics(TIMED, DATA.replace("t1", take)))));
			assert.deepEqual(app.vault.reads.filter((p) => p.includes("_privat")), []);
		}
	});

	test("import without a single timed line: nothing changes, the user is told", async () => {
		const { app, actions, text } = open();
		actions.importLrc();
		await answer(app, "Importieren", { "oder LRC-Text": "[ti:Lied]\nnur Text" });
		assert.equal(text(), NOTE);
		assert.match(notices.join(), /keine Zeilen mit Zeitstempel/);
	});

	test("export: clipboard and file beside the recording, else beside the note; the note stays", async () => {
		const want = "[ti:Lied]\n[ar:alice]\n[00:01.00]I walk\n[00:03.50]I dance: $&\n[00:09.00]Öl\n";
		const audio = NOTE.replace("take: t1", "take: t1\naudio: '[[Aufnahme 1.mp3]]'");
		for (const [src, others, out, write] of [
			[NOTE, {}, `${DIR}/Lied (Entwurf).lrc`, "create"],
			[audio, { "Audio/Aufnahme 1.mp3": "" }, "Audio/Aufnahme 1.lrc", "create"],
			[audio, { "Aufnahme 1.mp3": "", "Aufnahme 1.lrc": "alt" }, "Aufnahme 1.lrc", "modify"],
		]) {
			const { app, actions, copied, text } = open(src, { others });
			actions.exportLrc();
			await settled();
			assert.deepEqual(copied, [want]);
			assert.equal(text(out), want);
			assert.equal(text(), src);
			assert.deepEqual(app.vault.writes, [`${write} ${out}`]);
		}
	});
});

describe("takes and times", () => {
	test("a new take gets its own block above, the old one stays as it was", async () => {
		for (const [button, take, block] of [
			["Aus Prompt, ohne Metatags", "t9", lyrics("I walk\nI dance: $&", "take: t9")],
			["Aus Prompt, mit Metatags", "", lyrics(PROMPT, "")],
			["Leer", "t9", lyrics("", "take: t9")],
		]) {
			const { app, actions, text } = open();
			actions.newTake();
			await answer(app, button, { Take: take });
			assert.equal(text(), note(suno(PROMPT, "generiert", NOTES + DONE), `${block}\n${lyrics(SUNG)}`));
		}
	});

	test("a new take keeps Windows line ends", async () => {
		const { app, actions, text } = open(CRLF(NOTE));
		actions.newTake();
		await answer(app, "Leer");
		assert.doesNotMatch(text(), /[^\r]\n/);
	});

	test("a new take needs a prompt and the block it stands above", async () => {
		for (const [src, told] of [[note("", lyrics(SUNG)), /Kein suno-Block/], [note(suno(PROMPT, "generiert"), ""), /lyrics-Block nicht gefunden/]]) {
			notices.length = 0;
			const { app, actions, text } = open(src);
			actions.newTake();
			await answer(app, "Aus Prompt, ohne Metatags");
			assert.equal(text(), src);
			assert.match(notices.join(), told);
		}
	});

	test("assigning the chosen take and saving tapped times change only that", async () => {
		for (const eol of [LF, CRLF]) {
			const card = open(eol(NOTE));
			card.actions.assignTake();
			await settled();
			assert.equal(card.text(), eol(NOTE.replace("take: t1", "take: t9")));
			// Line numbers inside the block; one line had no time yet.
			const src = NOTE.replace("[00:09.00] Öl", "Öl");
			const tapped = open(eol(src));
			tapped.actions.saveTimes(new Map([[1, 0], [2, 61.239], [5, 3599.999]]));
			await settled();
			assert.equal(tapped.text(), eol(src.replace("[00:01.00] I walk", "[00:00.00] I walk").replace("[00:03.50]", "[01:01.24]").replace("\nÖl", "\n[60:00.00] Öl")));
		}
	});
});

test("the note is gone when an action writes: a notice, nothing written", async () => {
	const { app, actions } = open();
	actions.newTake();
	app.vault.files.delete(PATH);
	await answer(app, "Leer", { Take: "t2" });
	await settled();
	assert.match(notices.join(), /nicht gefunden, nichts gespeichert/);
	notices.length = 0;
	actions.assignTake();
	await settled();
	assert.match(notices.join(), /nicht gefunden/);
	assert.deepEqual(app.vault.writes, []);
});

test("a missing note gives one notice, a new block ends where it should", async () => {
	for (const name of ["toPrompt", "exportLrc", "fromPrompt"]) {
		const { app, actions } = open();
		app.vault.files.delete(PATH);
		notices.length = 0;
		actions[name]();
		await settled();
		assert.equal(notices.length, 1, name);
	}
	const { app, actions, text } = open(note(suno("I walk\n```\n~~~~\nI dance", "generiert").replace(/^```(suno)?$/gm, "~~~~~$1"), lyrics(SUNG)));
	actions.newTake();
	await answer(app, "Aus Prompt, ohne Metatags", { Take: "" });
	await settled();
	assert.ok(text().includes("~~~~~lyrics\nI walk\n```\n~~~~\nI dance\n~~~~~\n"));
});
