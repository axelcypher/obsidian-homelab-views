/**
 * Collects the `homelab-firewall` blocks of all notes. Unlike the frontmatter store this reads
 * note text: once at the first request (Obsidian's cached read, only notes with code blocks),
 * afterwards from the text Obsidian hands over with every metadata change.
 */
import { App, Events, TFile, debounce, parseYaml } from "obsidian";
import { inFolder, isPrivatePath } from "./model/index";
import { FwBlockRecord, FwCollection, collectFirewall, findFirewallBlocks, firewallOptions, hasFirewallRules, parseFirewall, splitFirewallSource } from "./model/firewall";

/** Definition blocks (with rule lines) of one note's text. */
export function firewallBlocksOf(path: string, text: string): { blocks: FwBlockRecord[]; signature: string } {
	const found = findFirewallBlocks(text);
	const blocks: FwBlockRecord[] = [];
	for (const b of found) {
		const { header, body, bodyLine } = splitFirewallSource(b.source);
		if (!hasFirewallRules(body)) continue;
		const problems: string[] = [];
		let raw: unknown = null;
		try {
			raw = header && header.trim() ? parseYaml(header) : null;
		} catch (e) {
			problems.push(`Optionen über --- sind kein gültiges YAML: ${(e as Error).message}`);
		}
		const { opts, problems: optionProblems } = firewallOptions(raw, false);
		blocks.push({ path, line: b.line, heading: b.heading, opts, problems: [...problems, ...optionProblems], parsed: parseFirewall(body, opts, bodyLine) });
	}
	return { blocks, signature: found.map((b) => `${b.line}\u0001${b.heading ?? ""}\u0001${b.source}`).join("\u0000") };
}

export class FirewallStore extends Events {
	private blocks = new Map<string, FwBlockRecord[]>();
	private signatures = new Map<string, string>();
	private cache = new Map<string, FwCollection>();
	/** Folders read completely ("" = whole vault) */
	private scanned: string[] = [];
	private loading = new Set<string>();
	/** Counts the resets: what an older read still brings no longer counts. */
	private generation = 0;
	private notify = debounce(() => this.trigger("changed"), 250, true);

	constructor(
		private app: App,
		private root: () => string,
	) {
		super();
	}

	private covered(folder: string): boolean {
		return this.scanned.some((s) => inFolder(folder, s));
	}

	/** Rules of all notes in `folder`; undefined until the folder has been read (then "changed" fires). */
	collection(folder = this.root()): FwCollection | undefined {
		if (!this.covered(folder)) {
			void this.load(folder);
			return undefined;
		}
		let c = this.cache.get(folder);
		if (!c) {
			const records = [...this.blocks.entries()]
				.filter(([path]) => inFolder(path, folder))
				.sort(([a], [b]) => a.localeCompare(b))
				.flatMap(([, list]) => list);
			c = collectFirewall(records);
			this.cache.set(folder, c);
		}
		return c;
	}

	private async load(folder: string): Promise<void> {
		if (this.loading.has(folder)) return;
		this.loading.add(folder);
		const { vault, metadataCache } = this.app;
		const generation = this.generation;
		for (const file of vault.getMarkdownFiles()) {
			if (isPrivatePath(file.path) || !inFolder(file.path, folder) || this.signatures.has(file.path)) continue;
			// Only notes with fenced code blocks can hold a homelab-firewall block, maybe inside a list
			const sections = metadataCache.getFileCache(file)?.sections;
			if (sections && !sections.some((s) => s.type === "code" || s.type === "list")) continue;
			try {
				const text = await vault.cachedRead(file);
				if (generation !== this.generation) return;
				this.update(file.path, text, false);
			} catch (e) {
				console.error("[Homelab Views] reading failed", file.path, e);
			}
		}
		if (generation !== this.generation) return;
		this.loading.delete(folder);
		this.scanned.push(folder);
		this.invalidate();
	}

	private update(path: string, text: string, notify: boolean): void {
		if (!text.includes("homelab-firewall")) {
			const had = this.blocks.delete(path);
			this.signatures.set(path, "");
			if (had && notify) this.invalidate();
			return;
		}
		const { blocks, signature } = firewallBlocksOf(path, text);
		if (this.signatures.get(path) === signature) return;
		this.signatures.set(path, signature);
		if (blocks.length) this.blocks.set(path, blocks);
		else this.blocks.delete(path);
		if (notify) this.invalidate();
	}

	/** Called with the note text on every metadata change. */
	fileChanged(file: TFile, text: string): void {
		if (isPrivatePath(file.path)) return;
		this.update(file.path, text, true);
	}

	fileRenamed(file: TFile, oldPath: string): void {
		this.fileRemoved(oldPath);
		if (isPrivatePath(file.path)) return;
		void this.app.vault.cachedRead(file).then((text) => this.update(file.path, text, true));
	}

	fileRemoved(path: string): void {
		this.signatures.delete(path);
		if (this.blocks.delete(path)) this.invalidate();
	}

	/** Settings changed: read again on the next request. */
	reset(): void {
		this.blocks.clear();
		this.signatures.clear();
		this.scanned = [];
		this.loading.clear();
		this.generation++;
		this.invalidate();
	}

	invalidate(): void {
		this.cache.clear();
		this.notify();
	}
}
