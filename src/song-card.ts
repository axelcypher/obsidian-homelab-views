/**
 * The suno card, rendered the same way inline (code block) and in the side column.
 * Synchronous: the caller hands in the song texts of the notes it already read.
 */
import { parseYaml } from "obsidian";
import type HomelabViewsPlugin from "./main";
import { NoteRef, isPrivatePath, noteRef } from "./model/index";
import { PERSONA_KEY, findCodeBlocks, findLyrics, parsePersona, parseSuno } from "./model/song";
import { el } from "./render/dom";
import { PersonaRef, renderSuno } from "./render/song";

/** The parts of a note the song cards need. */
export interface SongTexts {
	/** Source of the first suno block. */
	suno?: string;
	/** Text of the first lyrics block. */
	lyrics?: string;
}

export function songTexts(note: string): SongTexts {
	return { suno: findCodeBlocks(note, "suno")[0], lyrics: findLyrics(note) };
}

/** Path of the note whose lyrics a suno block uses (its own, or the one in `lyrics:`), null when the link is broken. */
export function sunoLyricsPath(plugin: HomelabViewsPlugin, source: string, sourcePath: string): string | null {
	try {
		const { block } = parseSuno(source.trim() ? parseYaml(source) : null);
		if (!block.lyrics) return sourcePath;
		return plugin.app.metadataCache.getFirstLinkpathDest(block.lyrics, sourcePath)?.path ?? null;
	} catch {
		return sourcePath;
	}
}

/** Name and picture of the persona note a suno block links to. */
export function personaRef(plugin: HomelabViewsPlugin, link: string | undefined, sourcePath: string, watch?: (path: string) => void): PersonaRef | undefined {
	if (!link) return undefined;
	const { metadataCache } = plugin.app;
	const file = metadataCache.getFirstLinkpathDest(link, sourcePath);
	if (!file || isPrivatePath(file.path)) return { name: link };
	watch?.(file.path);
	const parsed = parsePersona(metadataCache.getFileCache(file)?.frontmatter?.[PERSONA_KEY]);
	const env = plugin.env(file.path);
	const name = parsed.persona && parsed.persona.name !== "Persona" ? parsed.persona.name : file.basename;
	const thumb = parsed.persona?.bild ? env.image?.(parsed.persona.bild) : undefined;
	return { name, target: noteRef(file.path), thumb };
}

/** Renders the suno card of `source`; `textsOf` gives the song texts of a note, undefined while unread. */
export function renderSunoSource(
	plugin: HomelabViewsPlugin,
	target: HTMLElement,
	source: string,
	sourcePath: string,
	textsOf: (path: string) => SongTexts | undefined,
	watch?: (path: string) => void,
): void {
	let raw: unknown = null;
	try {
		raw = source.trim() ? parseYaml(source) : null;
	} catch (e) {
		el(target, "div", { cls: "hv-root hv-notice is-error", text: `Der suno-Block ist kein gültiges YAML: ${(e as Error).message}` });
		return;
	}
	const { block, issues } = parseSuno(raw);
	let lyrics: { text?: string; from?: NoteRef; problem?: string } = {};
	if (block.lyrics) {
		const file = plugin.app.metadataCache.getFirstLinkpathDest(block.lyrics, sourcePath);
		if (!file || isPrivatePath(file.path)) lyrics = { problem: `Notiz „${block.lyrics}“ aus lyrics: nicht gefunden.` };
		else {
			watch?.(file.path);
			const found = textsOf(file.path)?.lyrics;
			lyrics = found !== undefined ? { text: found, from: noteRef(file.path) } : { problem: `Kein lyrics-Block in „${file.basename}“.`, from: noteRef(file.path) };
		}
	} else {
		const found = textsOf(sourcePath)?.lyrics;
		lyrics = found !== undefined ? { text: found } : { problem: "Kein lyrics-Block in dieser Notiz. Den Songtext mit Metatags als Codeblock lyrics einfügen." };
	}
	renderSuno(target, block, issues, noteRef(sourcePath).name, lyrics, plugin.env(sourcePath), personaRef(plugin, block.persona, sourcePath, watch));
}
