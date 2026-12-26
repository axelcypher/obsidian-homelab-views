/**
 * Writing from the lyrics card: annotations, manual sections and rhyme letters go into the
 * `annotationen` block of the song note (created under „## Anmerkungen“ when missing); an
 * accepted suggestion also changes the lyrics block. Nothing ends up in the metatags.
 */
import { App, Modal, Notice, TFile, parseYaml, stringifyYaml } from "obsidian";
import {
	DEVICE_KINDS,
	EMPTY_NOTES,
	LyricsNotes,
	SOUND_KINDS,
	acceptSuggestion,
	addSound,
	codeBlockRanges,
	lyricsNotesData,
	newAnnotation,
	parseLyricsNotes,
	passageAt,
	removeAnnotation,
	rhymeLetter,
	setCodeBlock,
	setRhyme,
	setSection,
	setLineStress,
	settingFor,
	codeBlock,
	setStress,
	syllableSplits,
	songLines,
	updateAnnotation,
	updateSound,
} from "./model/annotations";
import { findCodeBlocks, lineStress, lyricsStructure, stressPattern } from "./model/song";
import { LyricsData, joinLyricsBlock, lrcToLyrics, lyricsDataValues, lyricsToLrc, parseLyricsData, replaceTopKey, setLineTime, splitLyricsBlock, yamlComments, stripMetatags, stripTimes } from "./model/lyricsblock";
import { isPrivatePath } from "./model/index";
import { Issue, isObject } from "./model/check";
import type { LyricsActions, LyricsEdit } from "./render/song";

interface Field {
	key: string;
	label: string;
	value?: string;
	multiline?: boolean;
	placeholder?: string;
	/** A choice list instead of a text field */
	options?: { value: string; label: string }[];
	/** Suggestions for a text field (free text stays possible) */
	suggest?: string[];
}
interface Choice {
	label: string;
	value: string;
	cta?: boolean;
	warning?: boolean;
}

/** A small form: some text fields and a row of buttons; the chosen button and the values come back. */
class FormModal extends Modal {
	private done = false;
	constructor(
		app: App,
		private heading: string,
		private intro: string | undefined,
		private fields: Field[],
		private choices: Choice[],
		private onDone: (choice: string, values: Record<string, string>) => void,
	) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;
		this.titleEl.setText(this.heading);
		contentEl.addClass("hv-lyr-modal");
		if (this.intro) contentEl.createDiv({ cls: "hv-lyr-modal-intro", text: this.intro });
		const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
		let lists = 0;
		for (const f of this.fields) {
			const row = contentEl.createDiv("hv-lyr-modal-field");
			row.createEl("label", { text: f.label });
			if (f.options) {
				const sel = row.createEl("select", { cls: "dropdown" });
				for (const o of f.options) sel.createEl("option", { value: o.value, text: o.label });
				sel.value = f.value ?? f.options[0]?.value ?? "";
				inputs.set(f.key, sel);
				continue;
			}
			const input = f.multiline ? row.createEl("textarea") : row.createEl("input", { type: "text" });
			if (f.suggest?.length && input instanceof HTMLInputElement) {
				const id = `hv-lyr-list-${Date.now()}-${lists++}`;
				const dl = row.createEl("datalist", { attr: { id } });
				for (const v of f.suggest) dl.createEl("option", { value: v });
				input.setAttribute("list", id);
			}
			input.value = f.value ?? "";
			if (f.placeholder) input.placeholder = f.placeholder;
			if (f.multiline) (input as HTMLTextAreaElement).rows = 3;
			inputs.set(f.key, input);
			input.addEventListener("keydown", (ev: Event) => {
				const e = ev as KeyboardEvent;
				if (e.key === "Enter" && (!f.multiline || e.ctrlKey || e.metaKey)) {
					e.preventDefault();
					const cta = this.choices.find((c) => c.cta);
					if (cta) finish(cta.value);
				}
			});
		}
		const finish = (value: string) => {
			if (this.done) return;
			this.done = true;
			const values: Record<string, string> = {};
			for (const [k, i] of inputs) values[k] = i.value;
			this.close();
			if (value) this.onDone(value, values);
		};
		const bar = contentEl.createDiv("modal-button-container");
		for (const c of this.choices) {
			const b = bar.createEl("button", { text: c.label, cls: c.cta ? "mod-cta" : c.warning ? "mod-warning" : "" });
			b.addEventListener("click", () => finish(c.value));
		}
		bar.createEl("button", { text: "Abbrechen" }).addEventListener("click", () => finish(""));
		window.setTimeout(() => {
			const first = inputs.values().next().value;
			first?.focus();
			if (first instanceof HTMLInputElement) first.select();
		}, 0);
	}

	onClose() {
		this.contentEl.empty();
	}
}

function today(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Change = (notes: LyricsNotes, lyrics: string) => { notes: LyricsNotes; lyrics?: string } | { error: string };

/** Where the card's text and notes live: the n-th lyrics block (sung version) or the suno block's prompt. */
export type EditTarget = { kind: "lyrics"; block: number } | { kind: "prompt" };
export const FIRST_LYRICS: EditTarget = { kind: "lyrics", block: 0 };

/** Notes of a song note's old annotationen block (before 1.28.0 they stood apart). */
function oldNotes(note: string): { notes: LyricsNotes; issues: Issue[]; present: boolean } {
	const block = findCodeBlocks(note, "annotationen")[0];
	if (block === undefined) return { ...parseLyricsNotes(null), present: false };
	if (!block.trim()) return { ...parseLyricsNotes(null), present: true };
	try {
		return { ...parseLyricsNotes(parseYaml(block)), present: true };
	} catch (e) {
		return { notes: parseLyricsNotes(null).notes, issues: [{ field: "annotationen", message: `Kein gültiges YAML: ${(e as Error).message}`, severity: "error" }], present: true };
	}
}

/** Text, notes and data of a target as the note has them now; a string is an error. */
export interface TargetDoc {
	text: string;
	notes: LyricsNotes;
	issues: Issue[];
	/** Lyrics target: take and audio of the data part */
	data: LyricsData;
	/** Lyrics target: the notes still come from the old annotationen block */
	fromOld: boolean;
	/** Prompt target: the suno block source */
	suno?: string;
}

export function readTarget(note: string, target: EditTarget): TargetDoc | string {
	if (target.kind === "prompt") {
		const suno = findCodeBlocks(note, "suno")[0];
		if (suno === undefined) return "Kein suno-Block in der Notiz.";
		let raw: unknown;
		try {
			raw = suno.trim() ? parseYaml(suno) : null;
		} catch {
			return "Der suno-Block ist kein gültiges YAML; bitte zuerst dort korrigieren.";
		}
		const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
		if (typeof r.text !== "string" || !r.text.trim()) return "Der suno-Block hat noch keinen eigenen text:.";
		const { notes, issues } = parseLyricsNotes(r.anmerkungen !== undefined ? { anmerkungen: r.anmerkungen } : null);
		return { text: r.text.replace(/\s+$/, ""), notes, issues, data: { notes }, fromOld: false, suno };
	}
	const block = findCodeBlocks(note, "lyrics")[target.block];
	if (block === undefined) return "Kein lyrics-Block in der Notiz.";
	const parts = splitLyricsBlock(block);
	if (parts.data !== undefined && parts.data.trim()) {
		let raw: unknown;
		try {
			raw = parseYaml(parts.data);
		} catch (e) {
			return `Der Datenteil des lyrics-Blocks (nach ---) ist kein gültiges YAML: ${(e as Error).message}`;
		}
		if (!isObject(raw ?? {})) return "Der Datenteil des lyrics-Blocks (nach ---) braucht Schlüssel wie take, anmerkungen oder reime; bitte zuerst dort korrigieren.";
		const { data, issues } = parseLyricsData(raw);
		return { text: parts.text, notes: data.notes, issues, data, fromOld: false };
	}
	// Before 1.28.0 the notes stood in the annotationen block (only for the first lyrics block).
	if (target.block === 0) {
		const old = oldNotes(note);
		if (old.issues.some((i) => i.severity === "error")) return "Der annotationen-Block ist kein gültiges YAML; bitte zuerst dort korrigieren.";
		return { text: parts.text, notes: old.notes, issues: old.issues, data: { notes: old.notes }, fromOld: old.present };
	}
	return { text: parts.text, notes: EMPTY_NOTES, issues: [], data: { notes: EMPTY_NOTES }, fromOld: false };
}

/** Removes the n-th code block of a language and a heading right above it that then stands empty. */
export function removeCodeBlock(note: string, lang: string, n = 0): string {
	const eol = note.includes("\r\n") ? "\r\n" : "\n";
	const lines = note.replace(/\r\n/g, "\n").split("\n");
	const r = codeBlockRanges(lines.join("\n"), lang)[n];
	if (!r) return note;
	let from = r.open;
	let to = r.close + 1;
	while (to < lines.length && lines[to].trim() === "") to++;
	let h = from - 1;
	while (h >= 0 && lines[h].trim() === "") h--;
	const heading = /^(#{1,6})\s+Anmerkungen\s*$/.exec(lines[h] ?? "");
	const next = /^(#{1,6})\s/.exec(lines[to] ?? "");
	// A deeper heading below still belongs to it.
	if (heading && (to >= lines.length || (next && next[1].length <= heading[1].length))) from = h;
	while (from > 0 && lines[from - 1].trim() === "") from--;
	const out = to < lines.length ? [...lines.slice(0, from), ...(from > 0 ? [""] : []), ...lines.slice(to)] : [...lines.slice(0, from), ""];
	return out.join("\n").replace(/\n/g, eol);
}

/** Writes text and notes of a target back into the note (old annotationen block moves into the lyrics block). */
export function writeTarget(note: string, target: EditTarget, doc: TargetDoc, text: string, notes: LyricsNotes, data: Partial<LyricsData> = {}): string {
	if (target.kind === "prompt") {
		let src = doc.suno ?? "";
		if (text !== doc.text) src = replaceTopKey(src, "text", stringifyYaml({ text: text.replace(/\s+$/, "") + "\n" }));
		const anm = lyricsNotesData({ ...EMPTY_NOTES, anmerkungen: notes.anmerkungen, unread: notes.unread }).anmerkungen;
		src = replaceTopKey(src, "anmerkungen", anm ? stringifyYaml({ anmerkungen: anm }) : undefined);
		return setCodeBlock(note, "suno", src, 0);
	}
	const values = lyricsDataValues({ ...doc.data, ...data, notes });
	// Written anew as a whole: the comments of the data so far go on top.
	const before = splitLyricsBlock(findCodeBlocks(note, "lyrics")[target.block] ?? "").data ?? (doc.fromOld ? findCodeBlocks(note, "annotationen")[0] : undefined);
	const yaml = [...yamlComments(before ?? ""), Object.keys(values).length ? stringifyYaml(values) : ""].filter(Boolean).join("\n");
	let out = setCodeBlock(note, "lyrics", joinLyricsBlock(text, yaml), target.block);
	if (doc.fromOld) out = removeCodeBlock(out, "annotationen", 0);
	return out;
}

/** Reads the notes the lyrics card shows for a target (for the host). */
export function readLyricsNotes(note: string, target: EditTarget = FIRST_LYRICS): { notes: LyricsNotes; issues: Issue[] } {
	const doc = readTarget(note, target);
	if (typeof doc === "string") return { notes: EMPTY_NOTES, issues: [{ field: "lyrics", message: doc, severity: "error" }] };
	return { notes: doc.notes, issues: doc.issues };
}

/** Tells the user that writing (or reading) did not work; what was typed is lost otherwise without a word. */
const failed = (e: unknown) => void new Notice(`Lyrics: ${e instanceof Error ? e.message : String(e)}`);

/** The note at `path`, or undefined with a notice (renamed or deleted while the card or a form was open). */
function noteFile(app: App, path: string): TFile | undefined {
	const file = app.vault.getAbstractFileByPath(path);
	if (file instanceof TFile) return file;
	new Notice(`Lyrics: Notiz „${path}“ nicht gefunden, nichts gespeichert. Wurde sie umbenannt oder gelöscht?`);
	return undefined;
}

/** Applies one change to the note in a single write. */
async function change(app: App, path: string, target: EditTarget, run: Change) {
	const file = noteFile(app, path);
	if (!file) return;
	let problem: string | undefined;
	await app.vault.process(file, (note) => {
		const doc = readTarget(note, target);
		if (typeof doc === "string") {
			problem = doc;
			return note;
		}
		const r = run(doc.notes, doc.text);
		if ("error" in r) {
			problem = r.error;
			return note;
		}
		return writeTarget(note, target, doc, r.lyrics ?? doc.text, r.notes);
	}).catch(failed);
	if (problem) new Notice(`${target.kind === "prompt" ? "Prompt" : "Lyrics"}: ${problem}`);
}

/**
 * The editing hooks of a lyrics card. `lines` are the song lines as the card drew them; a
 * change is refused when the line no longer reads the same in the note.
 */
export function lyricsEditor(app: App, path: string, shown: string, target: EditTarget = FIRST_LYRICS): LyricsEdit {
	const shownLines = songLines(lyricsStructure(shown));
	const lineAt = (lyrics: string, index: number) => {
		const lines = songLines(lyricsStructure(lyrics));
		const want = shownLines[index];
		return want && lines[index]?.text === want.text ? { lines, line: lines[index] } : undefined;
	};
	const lost = { error: "Der Eintrag steht nicht mehr in der Notiz; nichts gespeichert." };
	/** A change to one annotation or sound group, refused when it is gone by now. */
	const entry = (id: string, run: (notes: LyricsNotes) => LyricsNotes): Change => (notes) =>
		notes.anmerkungen.some((a) => a.id === id) || notes.klang.some((g) => g.id === id) ? { notes: run(notes) } : lost;
	const stale = { error: "Der Text hat sich inzwischen geändert; bitte noch einmal versuchen." };
	const form = (heading: string, intro: string | undefined, fields: Field[], choices: Choice[], onDone: (c: string, v: Record<string, string>) => void) =>
		new FormModal(app, heading, intro, fields, choices, onDone).open();

	return {
		annotate(index, start, end, art, toIndex) {
			const line = shownLines[index];
			if (!line) return;
			const last = toIndex !== undefined && toIndex > index ? shownLines[toIndex] : undefined;
			const passage = last ? `${line.text} … ${last.text}` : line.text.slice(start, end).trim();
			const fields: Field[] =
				art === "vorschlag"
					? [
							{ key: "ersatz", label: "Ersetzen durch", value: passage, placeholder: "leer = streichen" },
							{ key: "notiz", label: "Notiz (optional)", multiline: true },
						]
					: art === "stilmittel"
						? [
								{ key: "typ", label: "Stilmittel", placeholder: "Anapher, Parallelismus, Steigerung …", suggest: DEVICE_KINDS },
								{ key: "notiz", label: "Erklärung (optional)", multiline: true },
							]
						: [{ key: "notiz", label: "Kommentar", multiline: true }];
			const heading = art === "vorschlag" ? "Vorschlag" : art === "stilmittel" ? "Stilmittel" : "Kommentar";
			form(heading, `„${passage || line.text}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
				void change(app, path, target, (notes, lyrics) => {
					const at = lineAt(lyrics, index);
					if (!at || (last && !lineAt(lyrics, toIndex!))) return stale;
					if (art === "stilmittel" && !(v.typ ?? "").trim()) return { error: "Bitte angeben, welches Stilmittel es ist." };
					const a = newAnnotation(notes, at.lines, index, start, end, art, { notiz: v.notiz, ersatz: v.ersatz, typ: v.typ, datum: today() }, last ? toIndex : undefined);
					return { notes: { ...notes, anmerkungen: [...notes.anmerkungen, a] } };
				}),
			);
		},
		edit(id) {
			const file = noteFile(app, path);
			if (!file) return;
			void app.vault.cachedRead(file).then((note) => {
				const a = readLyricsNotes(note, target).notes.anmerkungen.find((x) => x.id === id);
				if (!a) return failed(lost.error);
				const fields: Field[] = [];
				if (a.art === "vorschlag") fields.push({ key: "ersatz", label: "Ersetzen durch", value: a.ersatz ?? "", placeholder: "leer = streichen" });
				if (a.art === "stilmittel") fields.push({ key: "typ", label: "Stilmittel", value: a.typ ?? "", suggest: DEVICE_KINDS });
				fields.push({ key: "notiz", label: a.art === "vorschlag" ? "Notiz (optional)" : a.art === "stilmittel" ? "Erklärung (optional)" : "Kommentar", value: a.notiz ?? "", multiline: true });
				const heading = a.art === "vorschlag" ? "Vorschlag bearbeiten" : a.art === "stilmittel" ? "Stilmittel bearbeiten" : "Kommentar bearbeiten";
				form(heading, `„${a.bis ? `${a.zeile} … ${a.bis}` : (a.stelle ?? a.zeile)}“`, fields, [{ label: "Speichern", value: "ok", cta: true }], (_c, v) =>
					void change(app, path, target, entry(id, (notes) => {
						const upd: Partial<typeof a> = { notiz: v.notiz?.trim() || undefined };
						if (a.art === "vorschlag") upd.ersatz = (v.ersatz ?? "").replace(/\s*\n\s*/g, " ");
						if (a.art === "stilmittel" && (v.typ ?? "").trim()) upd.typ = v.typ.trim();
						return updateAnnotation(notes, id, upd);
					})),
				);
			}).catch(failed);
		},
		accept(id) {
			void change(app, path, target, (notes, lyrics) => {
				const r = acceptSuggestion(lyrics, notes, id, today());
				return "error" in r ? r : { notes: r.notes, lyrics: r.source };
			});
		},
		setStatus(id, status) {
			void change(app, path, target, entry(id, (notes) => updateAnnotation(notes, id, { status, datum: today() })));
		},
		section(index, current, manual, before = [], manualBefore = false) {
			const line = shownLines[index];
			if (!line) return;
			const shownBefore = before.join(", ");
			const choices: Choice[] = [
				{ label: "Speichern", value: "set", cta: true },
				{ label: "Kein Teil", value: "none" },
			];
			if (manual) choices.push({ label: "Automatisch", value: "auto" });
			form("Teil der Strophe", `Strophe ab „${line.text}“ (gilt für jede Strophe, die so beginnt, solange keine davon eigens gesetzt ist; landet nicht in den Metatags)`, [
					{ key: "teil", label: "Teil", value: current ?? "", placeholder: "Verse 1, Chorus, Bridge …" },
					{ key: "vorher", label: "Davor, ohne Gesang (mehrere mit Komma)", value: shownBefore, placeholder: "Intro, Instrumental, Interlude …" },
				], choices, (c, v) =>
				void change(app, path, target, (notes, lyrics) => {
					if (!lineAt(lyrics, index)) return stale;
					const teil = c === "auto" ? undefined : c === "none" ? "" : (v.teil ?? "").trim();
					const typed = (v.vorher ?? "").trim();
					// Unchanged and taken from the metatags: stays automatic.
					const vorher = !manualBefore && typed === shownBefore ? undefined : typed.split(",").map((x) => x.trim()).filter(Boolean);
					return { notes: setSection(notes, line.text, teil, vorher, line.nr) };
				}),
			);
		},
		rhyme(index, current, manual) {
			const line = shownLines[index];
			if (!line) return;
			const choices: Choice[] = [
				{ label: "Speichern", value: "set", cta: true },
				{ label: "Reimt nicht", value: "none" },
			];
			if (manual) choices.push({ label: "Automatisch", value: "auto" });
			form("Reim der Zeile", `„${line.text}“ (gleicher Buchstabe = reimt sich, A′ = unreiner Reim auf A; landet nicht in den Metatags)`, [{ key: "reim", label: "Buchstabe", value: current === "-" ? "" : current, placeholder: "A, B, A′ (unrein) …" }], choices, (c, v) =>
				void change(app, path, target, (notes, lyrics) => {
					if (!lineAt(lyrics, index)) return stale;
					const letter = rhymeLetter(v.reim ?? "");
					if (c === "set" && !/^[A-Z]′?$/.test(letter)) return { error: "Bitte einen Buchstaben A–Z angeben, für einen unreinen Reim mit ′ (z. B. A′)." };
					return { notes: setRhyme(notes, line.text, c === "auto" ? undefined : c === "none" ? "-" : letter, line.nr) };
				}),
			);
		},
		remove(id) {
			void change(app, path, target, entry(id, (notes) => removeAnnotation(notes, id)));
		},
		connect(index, start, end) {
			const line = shownLines[index];
			if (!line) return;
			const file = noteFile(app, path);
			if (!file) return;
			void app.vault.cachedRead(file).then((note) => {
				const groups = readLyricsNotes(note, target).notes.klang;
				const options = [
					{ value: "", label: "Neue Gruppe" },
					...groups.map((g) => ({ value: g.id, label: `${g.art}${g.laut ? ` ${g.laut}` : ""}: ${g.stellen.map((p) => p.stelle).join(", ")}` })),
				];
				form(
					"Klang verbinden",
					`„${line.text.slice(start, end).trim()}“ (Wörter, die klanglich zusammengehören; landet nicht in den Metatags)`,
					[
						{ key: "gruppe", label: "Gruppe", options, value: groups.length ? groups[groups.length - 1].id : "" },
						{ key: "art", label: "Art (nur neue Gruppe)", placeholder: "Assonanz, Binnenreim, Alliteration …", suggest: SOUND_KINDS },
						{ key: "laut", label: "Laut (optional, nur neue Gruppe)", placeholder: "/aɪ/" },
					],
					[{ label: "Speichern", value: "ok", cta: true }],
					(_c, v) =>
						void change(app, path, target, (notes, lyrics) => {
							const at = lineAt(lyrics, index);
							if (!at) return stale;
							const p = passageAt(at.lines, index, start, end);
							if (!p) return { error: "Bitte zuerst Wörter markieren." };
							return { notes: addSound(notes, v.gruppe || undefined, p, { art: v.art, laut: v.laut }) };
						}),
				);
			}).catch(failed);
		},
		sound(group, passage) {
			const file = noteFile(app, path);
			if (!file) return;
			void app.vault.cachedRead(file).then((note) => {
				const g = readLyricsNotes(note, target).notes.klang.find((x) => x.id === group);
				if (!g) return failed(lost.error);
				const p = passage !== undefined ? g.stellen[passage] : undefined;
				const choices: Choice[] = [{ label: "Speichern", value: "ok", cta: true }];
				if (p) choices.push({ label: `„${p.stelle}“ herausnehmen`, value: "remove" });
				choices.push({ label: "Gruppe löschen", value: "drop", warning: true });
				form(
					"Klang-Gruppe",
					g.stellen.map((x) => x.stelle).join(" · "),
					[
						{ key: "art", label: "Art", value: g.art, suggest: SOUND_KINDS },
						{ key: "laut", label: "Laut (optional)", value: g.laut ?? "", placeholder: "/aɪ/" },
					],
					choices,
					(c, v) =>
						void change(app, path, target, entry(group, (notes) => {
							if (c === "drop") return updateSound(notes, group, { drop: true });
							if (c === "remove") return updateSound(notes, group, { remove: passage });
							return updateSound(notes, group, { art: v.art, laut: v.laut });
						})),
				);
			}).catch(failed);
		},
		stress(index, syllable, meter) {
			const line = shownLines[index];
			if (!line || syllable < 0 || syllable >= meter.length) return;
			const next = meter.slice(0, syllable) + (meter[syllable] === "/" ? "x" : "/") + meter.slice(syllable + 1);
			void change(app, path, target, (notes, lyrics) => {
				if (!lineAt(lyrics, index)) return stale;
				const splits = settingFor(notes.betonung, line.text, line.nr)?.silben;
				const guess = stressPattern(lineStress(line.text, splits));
				return { notes: setStress(notes, line.text, next === guess ? undefined : next, line.nr) };
			});
		},
		syllables(index, shownSplit, meter, manual) {
			const line = shownLines[index];
			if (!line) return;
			const prefill = manual ? meter : "";
			form(
				"Silben und Betonung",
				`„${line.text}“: | trennt Silben innerhalb eines Wortes, ohne | ist ein Wort eine Silbe (z. B. T|V, I've). Gilt für jedes gleiche Wort der Zeile und landet nicht im Text.`,
				[
					{ key: "silben", label: "Silben", value: shownSplit },
					{ key: "muster", label: "Betonung (optional: x unbetont, / betont, je Silbe; leer = Vorschlag)", value: prefill, placeholder: meter },
				],
				[
					{ label: "Speichern", value: "ok", cta: true },
					{ label: "Automatisch", value: "auto" },
				],
				(c, v) =>
					void change(app, path, target, (notes, lyrics) => {
						if (!lineAt(lyrics, index)) return stale;
						if (c === "auto") return { notes: setLineStress(notes, line.text, undefined, undefined, line.nr) };
						const r = syllableSplits(line.text, v.silben ?? "");
						if ("error" in r) return r;
						const guess = stressPattern(lineStress(line.text, r.silben));
						let muster = (v.muster ?? "").replace(/\s+/g, "").toLowerCase();
						if (muster && !/^[x\/]+$/.test(muster)) return { error: "Die Betonung besteht nur aus x (unbetont) und / (betont), je Silbe eins." };
						// Silben changed, pattern left as it was: the old pattern no longer fits, take the guess.
						if (muster && muster === prefill && muster.length !== guess.length) muster = "";
						if (muster && muster.length !== guess.length) return { error: `Die Betonung hat ${muster.length} Zeichen, die Zeile hat ${guess.length} Silben.` };
						return { notes: setLineStress(notes, line.text, muster && muster !== guess ? muster : undefined, r.silben.length ? r.silben : undefined, line.nr) };
					}),
			);
		},
	};
}

/* ------------------------------------------------- one-off actions (1.28.0) */

/** What the actions need to know about the card. */
export interface LyricsActionContext {
	/** Index of the lyrics block among the note's lyrics blocks */
	block: number;
	/** Take chosen in the suno block */
	chosenTake?: string;
	title?: string;
	artist?: string;
	copy(text: string): Promise<void>;
}

/** The prompt of the note; `empty` = the suno block is fine but has no text of its own yet. */
function promptOf(note: string): { text?: string; problem?: string; empty?: boolean } {
	const suno = findCodeBlocks(note, "suno")[0];
	if (suno === undefined) return { problem: "Kein suno-Block in der Notiz." };
	try {
		const raw = (suno.trim() ? parseYaml(suno) : null) as Record<string, unknown> | null;
		const t = raw && typeof raw.text === "string" ? raw.text.replace(/\s+$/, "") : undefined;
		return t ? { text: t } : { problem: "Der suno-Block hat noch keinen eigenen text: (Prompt).", empty: true };
	} catch {
		return { problem: "Der suno-Block ist kein gültiges YAML." };
	}
}

/** Sets one top-level key of the first suno block (undefined removes it). */
function setSunoKey(note: string, key: string, value: unknown): string {
	const suno = findCodeBlocks(note, "suno")[0];
	if (suno === undefined) return note;
	return setCodeBlock(note, "suno", replaceTopKey(suno, key, value === undefined ? undefined : stringifyYaml({ [key]: value })), 0);
}

export function lyricsActions(app: App, path: string, ctx: LyricsActionContext): LyricsActions {
	const target: EditTarget = { kind: "lyrics", block: ctx.block };
	const form = (heading: string, intro: string | undefined, fields: Field[], choices: Choice[], onDone: (c: string, v: Record<string, string>) => void) =>
		new FormModal(app, heading, intro, fields, choices, onDone).open();
	const file = () => noteFile(app, path);
	/** Changes the sung version (text and data) in one write. */
	const update = async (run: (doc: TargetDoc, note: string) => { text?: string; data?: Partial<LyricsData> } | { error: string }) => {
		const f = file();
		if (!f) return;
		let problem: string | undefined;
		await app.vault.process(f, (note) => {
			const doc = readTarget(note, target);
			if (typeof doc === "string") {
				problem = doc;
				return note;
			}
			const r = run(doc, note);
			if ("error" in r) {
				problem = r.error;
				return note;
			}
			return writeTarget(note, target, doc, r.text ?? doc.text, doc.notes, r.data ?? {});
		}).catch(failed);
		if (problem) new Notice(`Lyrics: ${problem}`);
	};
	const read = async () => {
		const f = file();
		return f ? app.vault.cachedRead(f) : undefined;
	};

	return {
		fromPrompt() {
			void read().then((note) => {
				if (note === undefined) return;
				const p = promptOf(note);
				if (!p.text) return new Notice(`Lyrics: ${p.problem}`);
				const doc = readTarget(note, target);
				const filled = typeof doc !== "string" && doc.text.trim() !== "";
				form(
					"Aus Suno-Prompt übernehmen",
					filled
						? "Kopiert den Prompt-Text einmalig als gesungene Fassung und ersetzt den Text, der jetzt dort steht. Anmerkungen und Analyse bleiben im Block, passen aber evtl. nicht mehr zum Text."
						: "Kopiert den Prompt-Text einmalig als gesungene Fassung. Danach sind beide Fassungen unabhängig.",
					[],
					[
						{ label: "Ohne Metatags", value: "plain", cta: true },
						{ label: "Mit Metatags", value: "tags" },
					],
					(c) => void update(() => ({ text: c === "plain" ? stripMetatags(p.text!) : p.text! })),
				);
			}).catch(failed);
		},
		toPrompt() {
			void read().then((note) => {
				if (note === undefined) return;
				const f = file();
				if (!f) return;
				const doc = readTarget(note, target);
				if (typeof doc === "string") return new Notice(`Lyrics: ${doc}`);
				const p = promptOf(note);
				if (p.problem && !p.empty) return new Notice(`Lyrics: ${p.problem}`);
				if (!stripMetatags(doc.text).trim()) return new Notice("Lyrics: Der lyrics-Block hat noch keinen gesungenen Text.");
				const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
				const version = Number.parseInt(String(fm.version ?? "1"), 10) || 1;
				const folder = f.parent?.path && f.parent.path !== "/" ? `${f.parent.path}/` : "";
				const archive = `${folder}_archive/${f.basename} (v${version}).md`;
				if (app.vault.getAbstractFileByPath(archive)) return new Notice(`Lyrics: ${archive} gibt es schon. Bitte zuerst die Version (version: ${version}) prüfen.`);
				form(
					"Als neue Prompt-Version übernehmen",
					`Die Notiz kommt so, wie sie jetzt ist, als „${f.basename} (v${version})“ nach _archive. Danach wird die gesungene Fassung der neue Prompt (text im suno-Block), version wird ${version + 1}. Zeitstempel, Reime, Betonungen und Anmerkungen kommen nie in den Prompt.`,
					[],
					[
						{ label: "Mit Metatags", value: "tags", cta: true },
						{ label: "Ohne Metatags", value: "plain" },
					],
					(c) =>
						void (async () => {
							if (!noteFile(app, f.path)) return;
							const now = await app.vault.read(f);
							if (!app.vault.getAbstractFileByPath(`${folder}_archive`)) await app.vault.createFolder(`${folder}_archive`);
							const copy = await app.vault.create(archive, now);
							await app.fileManager.processFrontMatter(copy, (x: Record<string, unknown>) => {
								x.status = "ersetzt";
							});
							const sung = stripTimes(doc.text);
							const promptText = c === "plain" ? stripMetatags(sung) : sung.replace(/\n{3,}/g, "\n\n").trim();
							await app.vault.process(f, (n) => {
								let out = setSunoKey(n, "text", promptText + "\n");
								out = setSunoKey(out, "text-stand", "überarbeitet");
								// Closed prompt notes stay with the old version in the archive; open ones carry on.
								const pdoc = readTarget(out, { kind: "prompt" });
								if (typeof pdoc !== "string") {
									const open = pdoc.notes.anmerkungen.filter((a) => a.status === "offen");
									out = writeTarget(out, { kind: "prompt" }, pdoc, pdoc.text, { ...pdoc.notes, anmerkungen: open });
								}
								return out;
							});
							await app.fileManager.processFrontMatter(f, (x: Record<string, unknown>) => {
								x.version = version + 1;
							});
							new Notice(`Prompt-Version ${version + 1} angelegt, alte Fassung in ${archive}.`);
						})().catch(failed),
				);
			}).catch(failed);
		},
		importLrc() {
			const f = file();
			if (!f) return;
			const files = app.vault
				.getFiles()
				.filter((x) => x.extension.toLowerCase() === "lrc" && !isPrivatePath(x.path))
				.sort((a, b) => Number(b.parent?.path === f.parent?.path) - Number(a.parent?.path === f.parent?.path) || a.path.localeCompare(b.path));
			const options = [{ value: "", label: files.length ? "– Text unten einfügen –" : "keine .lrc-Datei im Vault, Text unten einfügen" }, ...files.map((x) => ({ value: x.path, label: x.path }))];
			const same = files.find((x) => x.parent?.path === f.parent?.path && x.basename === f.basename);
			form(
				"LRC importieren",
				"Die LRC wird die gesungene Fassung mit Zeitstempeln und ersetzt den Text im lyrics-Block. Der Prompt bleibt unverändert, Anmerkungen und Analyse bleiben im Block.",
				[
					{ key: "datei", label: "Datei", options, value: same?.path ?? "" },
					{ key: "inhalt", label: "oder LRC-Text", multiline: true, placeholder: "[00:12.30] erste Zeile" },
					{ key: "take", label: "Take dieser Aufnahme", value: ctx.chosenTake ?? "", placeholder: "Suno-ID der Generierung" },
				],
				[{ label: "Importieren", value: "ok", cta: true }],
				(_c, v) =>
					void (async () => {
						let content = (v.inhalt ?? "").trim();
						if (!content && v.datei) {
							const lf = app.vault.getAbstractFileByPath(v.datei);
							if (!(lf instanceof TFile)) return new Notice(`Lyrics: Datei „${v.datei}“ nicht gefunden.`);
							content = await app.vault.read(lf);
						}
						const text = content ? lrcToLyrics(content) : "";
						if (!text) return new Notice("Lyrics: keine Zeilen mit Zeitstempel gefunden.");
						await update(() => ({ text, data: v.take?.trim() ? { take: v.take.trim() } : {} }));
					})().catch(failed),
			);
		},
		exportLrc() {
			void read().then(async (note) => {
				if (note === undefined) return;
				const f = file();
				if (!f) return;
				const doc = readTarget(note, target);
				if (typeof doc === "string") return new Notice(`Lyrics: ${doc}`);
				const lrc = lyricsToLrc(doc.text, { title: ctx.title, artist: ctx.artist });
				await ctx.copy(lrc);
				const audio = doc.data.audio ? app.metadataCache.getFirstLinkpathDest(doc.data.audio, path) : null;
				const base = audio ? `${audio.parent?.path && audio.parent.path !== "/" ? `${audio.parent.path}/` : ""}${audio.basename}` : `${f.parent?.path && f.parent.path !== "/" ? `${f.parent.path}/` : ""}${f.basename}`;
				const out = `${base}.lrc`;
				const existing = app.vault.getAbstractFileByPath(out);
				if (existing instanceof TFile) await app.vault.modify(existing, lrc);
				else await app.vault.create(out, lrc);
				new Notice(`LRC kopiert und gespeichert: ${out}`);
			}).catch(failed);
		},
		newTake() {
			const take = ctx.chosenTake;
			form(
				take ? `Neue Fassung für Take ${take}` : "Neue Fassung",
				"Legt über diesem einen neuen lyrics-Block an. Die bisherige Fassung bleibt mit ihrer Analyse und ihren Zeitstempeln unverändert darunter stehen.",
				[{ key: "take", label: "Take", value: take ?? "" }],
				[
					{ label: "Aus Prompt, ohne Metatags", value: "plain", cta: true },
					{ label: "Aus Prompt, mit Metatags", value: "tags" },
					{ label: "Leer", value: "empty" },
				],
				(c, v) =>
					void (async () => {
						const f = file();
						if (!f) return;
						let problem: string | undefined;
						await app.vault.process(f, (note) => {
							const p = promptOf(note);
							if (c !== "empty" && !p.text) {
								problem = p.problem;
								return note;
							}
							const text = c === "empty" ? "" : c === "plain" ? stripMetatags(p.text!) : p.text!;
							const values = v.take?.trim() ? lyricsDataValues({ take: v.take.trim(), notes: EMPTY_NOTES }) : {};
							const body = joinLyricsBlock(text, Object.keys(values).length ? stringifyYaml(values) : "");
							const lines = note.replace(/\r\n/g, "\n").split("\n");
							const r = codeBlockRanges(lines.join("\n"), "lyrics")[ctx.block];
							if (!r) {
								problem = "lyrics-Block nicht gefunden.";
								return note;
							}
							lines.splice(r.open, 0, ...codeBlock("lyrics", body, /^\s*/.exec(lines[r.open])![0]), "");
							return lines.join(note.includes("\r\n") ? "\r\n" : "\n");
						});
						if (problem) new Notice(`Lyrics: ${problem}`);
					})().catch(failed),
			);
		},
		assignTake() {
			if (!ctx.chosenTake) return;
			void update(() => ({ data: { take: ctx.chosenTake } }));
		},
		saveTimes(times) {
			void update((doc) => {
				let text = doc.text;
				for (const [at, sec] of times) text = setLineTime(text, at, sec);
				return { text };
			});
		},
	};
}
