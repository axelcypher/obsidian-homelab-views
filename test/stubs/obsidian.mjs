// Minimal stand-in for the obsidian module, enough to construct the nav view the way Obsidian does.
class El {
	constructor() { this.attrs = {}; this.classes = new Set(); this.children = []; }
	setAttribute(k, v) { this.attrs[k] = v; }
	createDiv() { const d = new El(); this.children.push(d); return d; }
	addClass(c) { this.classes.add(c); }
	empty() { this.children = []; }
}
export class Component { register() {} registerEvent() {} }
export class View extends Component {
	constructor(leaf) {
		super();
		this.app = leaf.app;
		this.leaf = leaf;
		this.containerEl = new El();
		// Like Obsidian 1.15: the base constructor already asks the subclass for its type.
		this.containerEl.setAttribute("data-type", this.getViewType());
	}
	getState() { return {}; }
	async setState() {}
}
export class ItemView extends View {
	constructor(leaf) { super(leaf); this.contentEl = this.containerEl.createDiv(); }
}
export class Plugin extends Component {}
export class MarkdownView {}
export class Menu {}
export class TFile {}
export class TFolder {}
export class WorkspaceLeaf {}
export const Keymap = { isModEvent: () => false };
export const setIcon = () => {};
export const debounce = (fn) => fn;
