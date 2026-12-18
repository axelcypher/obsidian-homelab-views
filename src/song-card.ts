/**
 * The suno card, rendered the same way inline (code block) and in the side column.
 * Synchronous: the caller hands in the song texts of the notes it already read.
 */
import { TFile, getLinkpath, parseYaml } from "obsidian";
import type HomelabViewsPlugin from "./main";
import { NoteRef, isArchivePath, isPrivatePath, noteRef } from "./model/index";
import { ALBUM_KEY, AlbumTrack, PERSONA_KEY, Release, TrackCandidate, albumTracks, findCodeBlocks, findLyrics, parseAlbum, parsePersona, parseSuno } from "./model/song";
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

/** Songs in the album note's folder whose `album` names it, in track order. */
export function collectAlbumTracks(plugin: HomelabViewsPlugin, file: TFile, titel: string): AlbumTrack[] {
	const { metadataCache } = plugin.app;
	const candidates: TrackCandidate[] = [];
	for (const child of file.parent?.children ?? []) {
		if (!(child instanceof TFile) || child.extension !== "md" || child.path === file.path || isPrivatePath(child.path)) continue;
		const fm = metadataCache.getFileCache(child)?.frontmatter;
		if (!fm) continue;
		candidates.push({ path: child.path, name: child.basename, album: fm.album, track: fm.track, version: fm.version, status: fm.status });
	}
	const links = (metadataCache.getFileCache(file)?.links ?? []).map((l) => (getLinkpath(l.link).split("/").pop() ?? "").trim());
	return albumTracks(titel, file.basename, candidates, links);
}

/** Every note with a valid `albumkarte` (outside private and archive folders), with its song count. */
export function collectReleases(plugin: HomelabViewsPlugin): Release[] {
	const { metadataCache, vault } = plugin.app;
	const out: Release[] = [];
	for (const file of vault.getMarkdownFiles()) {
		if (isPrivatePath(file.path) || isArchivePath(file.path)) continue;
		const raw = metadataCache.getFileCache(file)?.frontmatter?.[ALBUM_KEY];
		if (raw === undefined) continue;
		const { album } = parseAlbum(raw);
		if (!album) continue;
		const interpretPath = album.interpret?.link ? metadataCache.getFirstLinkpathDest(album.interpret.link, file.path)?.path : undefined;
		out.push({ path: file.path, name: file.basename, album, interpretPath, songs: collectAlbumTracks(plugin, file, album.titel).length });
	}
	return out;
}
