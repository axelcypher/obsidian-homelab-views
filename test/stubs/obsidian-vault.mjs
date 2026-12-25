// In-memory Obsidian for the tests that write notes or read them through the vault: files as plain
// strings, a form dialog without a screen, recorded notices. Only what src/lyrics-edit.ts, the two
// stores and the code blocks of src/main.ts use; text is never touched except by the code under test.
import yaml from "js-yaml";

// Obsidian reads YAML 1.2 (dates stay text) and reports broken YAML by throwing.
export const parseYaml = (text) => yaml.load(text, { schema: yaml.CORE_SCHEMA }) ?? null;
export const stringifyYaml = (value) => yaml.dump(value, { lineWidth: -1 });

const folderOf = (path) => path.split("/").slice(0, -1).join("/");

export class TFolder {
	constructor(path) {
		this.path = path || "/";
	}
}

export class TFile {
	constructor(path) {
		this.path = path;
		this.name = path.split("/").pop();
		this.extension = this.name.split(".").pop();
		this.basename = this.name.slice(0, -this.extension.length - 1);
		this.parent = new TFolder(folderOf(path));
	}
}

class Vault {
	constructor(notes) {
		this.text = new Map(Object.entries(notes));
		this.files = new Map([...this.text.keys()].map((path) => [path, new TFile(path)]));
		this.folders = new Set([...this.text.keys()].map(folderOf));
		/** Every write that reached the vault, in order: "process path", "create path" … */
		this.writes = [];
		/** Every read of note text, in order (private notes must never show up here) */
		this.reads = [];
		/** Writes that fail, e.g. "create Songs/a.lrc" → the disk says no */
		this.broken = new Set();
	}
	#write(kind, path, text) {
		if (this.broken.has(`${kind} ${path}`)) throw new Error("ENOSPC: no space left on device");
		this.writes.push(`${kind} ${path}`);
		if (text !== undefined) this.text.set(path, text);
	}
	getAbstractFileByPath(path) {
		return this.files.get(path) ?? (this.folders.has(path) ? new TFolder(path) : null);
	}
	getFiles() {
		return [...this.files.values()];
	}
	getMarkdownFiles() {
		return this.getFiles().filter((f) => f.extension === "md");
	}
	async read(file) {
		this.reads.push(file.path);
		if (!this.text.has(file.path)) throw new Error(`ENOENT: ${file.path}`);
		return this.text.get(file.path);
	}
	cachedRead(file) {
		return this.read(file);
	}
	async process(file, change) {
		const next = change(this.text.get(file.path));
		this.#write("process", file.path, next);
		return next;
	}
	async modify(file, text) {
		this.#write("modify", file.path, text);
	}
	async create(path, text) {
		if (this.files.has(path)) throw new Error("File already exists.");
		if (!this.folders.has(folderOf(path))) throw new Error(`ENOENT: ${path}`);
		this.#write("create", path, text);
		this.files.set(path, new TFile(path));
		return this.files.get(path);
	}
	async createFolder(path) {
		if (this.folders.has(path)) throw new Error("Folder already exists.");
		this.#write("folder", path);
		this.folders.add(path);
	}
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n?---(?=\r?\n|$)/;

export class App {
	constructor(notes = {}) {
		const vault = new Vault(notes);
		this.vault = vault;
		/** Forms waiting for an answer */
		this.dialogs = [];
		this.metadataCache = {
			getFileCache: (file) => {
				const text = vault.text.get(file.path) ?? "";
				const fm = FRONTMATTER.exec(text);
				const headings = [...text.matchAll(/^(#{1,6}) (.*)$/gm)].map((m) => ({ heading: m[2].trim(), level: m[1].length }));
				const sections = [...text.matchAll(/^```/gm)].map(() => ({ type: "code" }));
				return { ...(fm ? { frontmatter: parseYaml(fm[1]) ?? {} } : {}), headings, sections };
			},
			getFirstLinkpathDest: (link) => vault.getFiles().find((f) => [f.path, f.name, f.basename].includes(link)) ?? null,
		};
		this.fileManager = {
			processFrontMatter: async (file, change) => {
				await vault.process(file, (text) => {
					const fm = FRONTMATTER.exec(text);
					const data = (fm && parseYaml(fm[1])) || {};
					change(data);
					return `---\n${stringifyYaml(data)}---${fm ? text.slice(fm[0].length) : `\n${text}`}`;
				});
			},
		};
	}
}

/** What the plugin told the user, oldest first. */
export const notices = [];
export class Notice {
	constructor(message) {
		notices.push(message);
	}
}

/** An element of the form dialog: children, text, value and click. */
class El {
	constructor(tag, options) {
		const o = typeof options === "string" ? {} : (options ?? {});
		this.tag = tag;
		this.text = o.text ?? "";
		this.value = o.value ?? "";
		this.children = [];
		this.listeners = [];
	}
	createEl(tag, options) {
		const child = new El(tag, options);
		this.children.push(child);
		return child;
	}
	createDiv(options) {
		return this.createEl("div", options);
	}
	addEventListener(type, run) {
		this.listeners.push({ type, run });
	}
	fire(type, event = {}) {
		for (const l of this.listeners) if (l.type === type) l.run({ preventDefault() {}, ...event });
	}
	/** This element and everything below it. */
	all() {
		return [this, ...this.children.flatMap((c) => c.all())];
	}
	setText(text) {
		this.text = text;
	}
	empty() {
		this.children = [];
	}
	addClass() {}
	setAttribute() {}
	focus() {}
	select() {}
}

export class Modal {
	constructor(app) {
		this.app = app;
		this.titleEl = new El("div");
		this.contentEl = new El("div");
	}
	open() {
		this.app.dialogs.push(this);
		this.onOpen();
	}
	close() {
		this.app.dialogs = this.app.dialogs.filter((d) => d !== this);
		this.onClose();
	}
}

export class Events {
	#on = [];
	on(name, run) {
		this.#on.push({ name, run });
	}
	trigger(name, ...args) {
		for (const l of this.#on) if (l.name === name) l.run(...args);
	}
}

export const debounce = (run) => run;

// Only there so that src/main.ts loads: windows, menus and settings are not under test.
export class Plugin {}
export class MarkdownRenderChild {}
export class ItemView {}
export class MarkdownView {}
export class WorkspaceLeaf {}
export class Menu {}
export class PluginSettingTab {}
export class Setting {}
export const Platform = { isPhone: false };
export const Keymap = {};
export const setIcon = () => {};
export const getLinkpath = (link) => link.split("#")[0];
