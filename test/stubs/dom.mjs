// A page without a browser: elements with text, attributes, classes and inline styles, enough to run
// the renderers. Text only ever becomes text; anything that would parse HTML fails.
class Text {
	constructor(data) {
		this.textContent = data;
		this.nodeType = 3;
	}
}

export class Element {
	constructor(tag) {
		this.tag = tag;
		this.tagName = tag.toUpperCase();
		this.nodeType = 1;
		this.ownerDocument = document;
		this.parentNode = null;
		this.childNodes = [];
		this.attrs = {};
		this.dataset = {};
		this.style = { setProperty() {} };
		this.classes = new Set();
		this.classList = {
			add: (...names) => names.forEach((n) => this.classes.add(n)),
			remove: (...names) => names.forEach((n) => this.classes.delete(n)),
			contains: (name) => this.classes.has(name),
			toggle: (name, on = !this.classes.has(name)) => void (on ? this.classes.add(name) : this.classes.delete(name)),
		};
	}
	set className(names) {
		this.classes = new Set(names.split(/\s+/).filter(Boolean));
	}
	setAttribute(name, value) {
		this.attrs[name] = String(value);
		if (name === "class") this.className = value;
	}
	getAttribute(name) {
		return this.attrs[name] ?? null;
	}
	removeAttribute(name) {
		delete this.attrs[name];
	}
	appendChild(node) {
		node.parentNode?.removeChild(node);
		node.parentNode = this;
		this.childNodes.push(node);
		return node;
	}
	insertBefore(node, before) {
		this.appendChild(node);
		if (before) this.childNodes.splice(this.childNodes.indexOf(before), 0, this.childNodes.pop());
		return node;
	}
	append(...nodes) {
		for (const n of nodes) this.appendChild(typeof n === "string" ? new Text(n) : n);
	}
	removeChild(node) {
		this.childNodes = this.childNodes.filter((n) => n !== node);
		node.parentNode = null;
	}
	remove() {
		this.parentNode?.removeChild(this);
	}
	get firstChild() {
		return this.childNodes[0] ?? null;
	}
	get children() {
		return this.childNodes.filter((n) => n instanceof Element);
	}
	get textContent() {
		return this.childNodes.map((n) => n.textContent).join("");
	}
	set textContent(text) {
		this.childNodes = text === "" ? [] : [new Text(String(text))];
	}
	set innerHTML(_html) {
		throw new Error("innerHTML is not allowed");
	}
	insertAdjacentHTML() {
		throw new Error("insertAdjacentHTML is not allowed");
	}
	/** This element and all below it, in the order of the page. */
	all(found = []) {
		found.push(this);
		for (const c of this.children) c.all(found);
		return found;
	}
	/** All elements with a class. */
	byClass(name) {
		return this.all().filter((e) => e.classes.has(name));
	}
	get isConnected() {
		return true;
	}
	/** The room an element has: the whole page. */
	get clientWidth() {
		return document.width;
	}
	/** The size it needs: as wide as its text, one line and 20 px per child high. */
	getBoundingClientRect() {
		return { width: 7 * this.textContent.length + 20, height: 20 * (1 + this.children.length) };
	}
	addEventListener() {}
	removeEventListener() {}
	contains(node) {
		return this.all().includes(node);
	}
	querySelector() {
		return null;
	}
	querySelectorAll() {
		return [];
	}
}

export const document = {
	width: 0,
	createElement: (tag) => new Element(tag),
	createElementNS: (_ns, tag) => new Element(tag),
	createTextNode: (text) => new Text(text),
	addEventListener() {},
	removeEventListener() {},
	defaultView: null,
};
