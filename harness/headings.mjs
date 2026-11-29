// Shared by the harness build and the tests.
/** Headings of a note (outside fenced code), as Obsidian's metadata cache lists them. */
export function headingsOf(text) {
	const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, "");
	const out = [];
	let fence = null;
	for (const line of body.split(/\r?\n/)) {
		const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
		if (f) {
			if (!fence) fence = f[1];
			else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
			continue;
		}
		if (fence) continue;
		const m = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
		if (m && m[1]) out.push(m[1]);
	}
	return out;
}
