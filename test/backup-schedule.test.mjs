// When backups, jobs and tasks run, which of them get in each other's way, and what homelab-schedule
// and homelab-backups say about it. The clock and both time zones are fixed.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Element } from "./stubs/dom.mjs";
import { loadSource } from "./vault.mjs";

const { backupsOptions, buildIndex, classify, currentWeek, findOverlaps, formatRelative, formatWindows, labelRun, nextRun, occurrences, renderBackups, renderSchedule, runsBetween, scheduleOptions, zonedToInstant } =
	await loadSource("./src/core", "./src/render/schedule", "./src/render/backups", "./src/render/options");

const BERLIN = "Europe/Berlin";
const HOUR = 3_600_000;
const at = (iso) => Date.parse(iso);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const times = (t, weekdays) => (weekdays ? { kind: "times", times: t, weekdays } : { kind: "times", times: t });
const midnight = (year, month, day, tz = BERLIN) => zonedToInstant({ year, month, day }, 0, 0, tz);

describe("next run: turn of the year, leap day, change of clocks", () => {
	const next = (s, now, tz = BERLIN) => iso(nextRun(s, tz, at(now)).at);

	test("over New Year and on 29 February", () => {
		assert.equal(next(times(["01:00"]), "2026-12-31T23:30:00+01:00"), "2027-01-01T00:00");
		assert.equal(next(times(["01:00"], ["mon"]), "2026-12-31T23:30:00+01:00"), "2027-01-04T00:00");
		assert.equal(next(times(["03:00"]), "2028-02-28T12:00:00+01:00"), "2028-02-29T02:00");
		assert.equal(next(times(["03:00"]), "2026-02-28T12:00:00+01:00"), "2026-03-01T02:00");
	});

	test("it is always the first of all starts", () => {
		const schedules = [times(["00:00", "23:59"]), times(["02:30", "03:00", "14:15"]), times(["00:15"], ["mon", "sun"]), times(["23:45"], ["thu"])];
		for (const tz of [BERLIN, "America/New_York", "Pacific/Auckland"])
			for (const day of ["2026-12-30", "2028-02-28", "2026-10-24", "2026-03-31"])
				for (let now = at(`${day}T00:20:00Z`); now < at(`${day}T00:00:00Z`) + 60 * HOUR; now += 5 * HOUR)
					for (const s of schedules) assert.equal(iso(nextRun(s, tz, now).at), iso(occurrences(s, tz, now + 1, now + 9 * 24 * HOUR)[0]), `${tz} ${iso(now)} ${s.times}`);
	});

	test("the night the clocks go forward: a start in the missing hour does not hide the one after it", { todo: "BUG HV-13: nextRun nimmt in der Nacht der Umstellung auf Sommerzeit die erste Uhrzeit der Liste statt des frühesten Laufs (02:30 wird zu 03:30, 03:00 wird übersprungen)" }, () => {
		assert.equal(next(times(["02:30", "03:00"]), "2026-03-29T01:30:00+01:00"), "2026-03-29T01:00");
	});

	test("the label counts real hours and calendar days", () => {
		const label = (run, now, tz = BERLIN) => labelRun(at(run), tz, BERLIN, at(now));
		assert.deepEqual(label("2026-03-29T06:00:00+02:00", "2026-03-28T23:00:00+01:00"), { day: "morgen", time: "06:00", relative: "in 6 h" });
		assert.deepEqual(label("2026-10-25T06:00:00+01:00", "2026-10-24T23:00:00+02:00"), { day: "morgen", time: "06:00", relative: "in 8 h" });
		assert.equal(label("2027-01-01T00:30:00+01:00", "2026-12-31T23:45:00+01:00").day, "morgen");
		assert.deepEqual(label("2026-07-01T23:30:00Z", "2026-07-01T20:00:00Z", "UTC"), { day: "morgen", time: "01:30", relative: "in 3 h 30 min", original: "23:30 UTC" });
		assert.equal(label("2026-07-01T23:30:00Z", "2026-07-01T20:00:00Z", "Europe/Paris").original, undefined);
	});

	test("no label counts 60 minutes", { todo: "BUG HV-14: kurz vor einer vollen Stunde steht „in 60 min“ oder „in 1 h 60 min“ da" }, () => {
		for (const minutes of [59.75, 119.75, 1439.75]) assert.doesNotMatch(formatRelative(minutes * 60_000), /60 min/);
	});
});

describe("the week of the schedule", () => {
	const week = (now, tz = BERLIN) => currentWeek(at(now), tz);

	test("Monday to Sunday without gaps, 23 and 25 hours long when the clocks change", () => {
		for (const [now, monday, sunday] of [["2026-03-25T12:00:00Z", "2026-03-22T23:00", 23], ["2026-10-25T23:00:00+01:00", "2026-10-18T22:00", 25], ["2026-11-26T15:00:00+01:00", "2026-11-22T23:00", 24]]) {
			const days = week(now);
			assert.equal(iso(days[0].start), monday);
			assert.deepEqual(days.map((d) => (d.end - d.start) / HOUR), [24, 24, 24, 24, 24, 24, sunday]);
			days.slice(1).forEach((d, i) => assert.equal(d.start, days[i].end));
		}
	});

	test("today is the day in the shown time zone, also over New Year", () => {
		const today = (days) => days.filter((d) => d.isToday).map((d) => [d.index, d.date.year, d.date.month, d.date.day]);
		assert.deepEqual(today(week("2026-12-31T23:30:00+01:00")), [[3, 2026, 12, 31]]);
		assert.deepEqual(today(week("2027-01-01T00:30:00+01:00")), [[4, 2027, 1, 1]]);
		// Sunday 23:30 in UTC is Monday 00:30 in Berlin: already the next week
		assert.deepEqual(today(week("2026-11-29T23:30:00Z", "UTC")), [[6, 2026, 11, 29]]);
		assert.deepEqual(today(week("2026-11-29T23:30:00Z")), [[0, 2026, 11, 30]]);
	});
});

describe("runs and overlaps", () => {
	const REPO = "restic:host-a:/backup";
	const block = (key, more) => ({ key, id: key, notePath: `${key}.md`, type: "backup", target: REPO, tz: BERLIN, schedule: times(["02:30"]), ...more });
	const [from, to] = [midnight(2026, 11, 23), midnight(2026, 11, 30)];
	const runs = (...blocks) => runsBetween(blocks, from, to);

	test("a run of last Sunday that reaches into Monday counts, one that is over by midnight does not", () => {
		const sunday = (graceMs) => runs(block("a", { schedule: times(["23:30"], ["sun"]), graceMs })).map((r) => iso(r.start));
		assert.deepEqual(sunday(3 * HOUR), ["2026-11-22T22:30", "2026-11-29T22:30"]);
		assert.deepEqual(sunday(HOUR / 2), ["2026-11-29T22:30"]);
		assert.deepEqual(sunday(undefined), ["2026-11-29T22:30"]);
	});

	test("midnight belongs to the day it opens; without a grace a run lasts a minute", () => {
		const list = runs(block("a", { schedule: times(["00:00"]) }));
		assert.equal(list.length, 7);
		assert.equal(list[0].start, from);
		assert.equal(list[0].end - list[0].start, 60_000);
	});

	test("who gets in whose way", () => {
		const job = (kind, more) => block(kind, { type: "job", job: kind, ...more });
		const [a, b] = [block("a"), block("b")];
		const elsewhere = { target: "pbs:pbs" };
		for (const [x, y, level] of [
			[a, job("prune"), "collision"],
			[job("gc"), job("verify"), "collision"],
			[job("sync"), job("prune"), "collision"],
			[a, job("prune", elsewhere), null],
			// belong together: the sync that delivers a backup, a copy and its original, two backups into one repo
			[a, job("sync"), null],
			[a, block("b", { ...elsewhere, notePath: "a.md", copyOf: "a" }), null],
			[a, b, null],
			[a, block("b", { ...elsewhere, notePath: "a.md" }), "hint"],
			[a, block("b", elsewhere), null],
			[block("a", { target: undefined }), job("prune", { target: undefined }), null],
			[a, a, null],
		]) {
			assert.equal(classify(x, y), level, `${x.key} (${x.target}) and ${y.key} (${y.target})`);
			assert.equal(classify(y, x), level, `${y.key} (${y.target}) and ${x.key} (${x.target})`);
		}
	});

	test("one entry per pair with all its windows, collisions first", () => {
		const list = findOverlaps(
			runs(
				block("long", { graceMs: 3 * HOUR }),
				block("same note", { target: "pbs:pbs", notePath: "long.md", schedule: times(["02:45"]), graceMs: HOUR }),
				block("prune", { type: "job", job: "prune", schedule: times(["04:00"], ["sun"]), graceMs: 2 * HOUR }),
				// starts the minute the long one is over
				block("gc", { type: "job", job: "gc", schedule: times(["05:30"]) }),
			),
		);
		assert.deepEqual(
			list.map((o) => [o.level, o.a.key, o.b.key, formatWindows(o.windows, BERLIN)]),
			[
				["collision", "long", "prune", "So 04:00–05:30"],
				["collision", "gc", "prune", "So 05:30"],
				["hint", "long", "same note", "täglich 02:45–03:45"],
			],
		);
	});
});

// ---------------------------------------------------------------------------
// The two views, drawn from notes

const backup = (id, more) => ({ schema: 1, id, system: "restic", what: `Was ${id}`, source: { restic: `host-a:/backup/${id}` }, schedule: { times: ["02:30"] }, tz: BERLIN, grace: "1h", ...more });
const job = (id, repo, more) => ({ schema: 1, id, type: "job", job: "prune", system: "restic", on: { restic: `host-a:/backup/${repo}` }, schedule: { times: ["03:00"], weekdays: ["sun"] }, tz: BERLIN, ...more });
const env = {
	now: at("2026-11-26T15:00:00+01:00"), // a Thursday
	displayTz: BERLIN,
	link: (parent, target, text) => void parent.append(text ?? target.name),
	bindOpen() {},
	icon() {},
};
const draw = (render) => {
	const page = new Element("div");
	render(page);
	return page;
};

describe("homelab-schedule", () => {
	const schedule = (notes, options = null) => {
		const index = buildIndex(Object.entries(notes).map(([name, frontmatter]) => ({ path: `${name}.md`, frontmatter })));
		return draw((page) => renderSchedule(page, index.backups, env, scheduleOptions(options).opts, {}, index.tasks));
	};
	/** Time, days, title and length of each line of the list. */
	const list = (page) =>
		page
			.byClass("hv-col-days")
			.map((td) => td.parentNode.children)
			.map(([time, days, what, , grace]) => [time.textContent, days.children[0].attrs["aria-label"], what.byClass("hv-what-text")[0].textContent, grace.textContent]);
	const overlaps = (page) => page.byClass("hv-ov").map((e) => e.children.map((part) => part.textContent));

	test("a time of another zone stands at the shown time and on the shown day", () => {
		const page = schedule({ a: { backup: [backup("nachts"), backup("sonntags", { schedule: { times: ["23:30"], weekdays: ["sun"] }, tz: "UTC", grace: "3h" })] } });
		assert.match(page.textContent, /Woche 23\.11\.–29\.11\. · Zeiten in Europe\/Berlin/);
		assert.deepEqual(list(page), [
			["00:3023:30 UTC", "Mo", "Was sonntags", "3 hbis 03:30"],
			["02:30", "täglich", "Was nachts", "1 hbis 03:30"],
		]);
	});

	test("overlaps name day, time, both blocks and the target or note, also from Sunday night into Monday", () => {
		const page = schedule({
			vm: { backup: [backup("vm", { schedule: { times: ["23:30"] }, grace: "3h" }), backup("vm-pbs", { system: "pbs", source: { pbs: "vm/1" }, schedule: { times: ["01:00"], weekdays: ["mon"] } })] },
			pflege: { backup: job("vm-prune", "vm/", { schedule: { times: ["00:00"], weekdays: ["wed", "thu"] }, grace: "30m" }) },
		});
		assert.deepEqual(overlaps(page), [
			["KollisionMi, Do 00:00–00:30", "vm-prune Job Pruneundvm restic", "gleichzeitig am selben Ziel: restic host-a:/backup/vm"],
			["ÜberschneidungMo 01:00–02:00", "vm resticundvm-pbs PBS", "gleichzeitig in derselben Notiz vm"],
		]);
		assert.match(page.textContent, /1 Kollision · 1 Überschneidung/);
	});

	const reboot = { schema: 1, id: "vm-neustart", kind: "reboot", what: "Neustart", runner: { cron: "host-a" }, schedule: { times: ["03:00"], weekdays: ["sat"] }, tz: BERLIN };
	test("a reboot during a backup is a collision", () => {
		const [collision, ...more] = overlaps(schedule({ vm: { backup: backup("vm"), tasks: reboot } }));
		assert.deepEqual(collision.slice(0, 2), ["KollisionSa 03:00", "vm resticundvm-neustart Host-Cron"]);
		assert.deepEqual(more, []);
	});

	test("the reason is the reboot, not a target it does not have", { todo: "BUG HV-19: Fällt ein Neustart in eine Sicherung, nennt der Zeitplan als Grund „gleichzeitig am selben Ziel“ statt „Neustart während eines Laufs derselben Notiz“" }, () => {
		const [collision] = overlaps(schedule({ vm: { backup: backup("vm"), tasks: reboot } }));
		assert.equal(collision[2], "Neustart während eines Laufs derselben Notiz vm");
	});

	test("what has no fixed or no readable time is said, not passed over", () => {
		const page = schedule({
			a: { backup: [backup("gut"), backup("intervall", { schedule: { every: "6h" } })] },
			b: { backup: [backup("ohne-zone", { tz: "Europa/Berlin" }), backup("falsche-zeit", { schedule: { times: ["2:30"] } })] },
		});
		assert.deepEqual(list(page).map((row) => row[2]), ["Was gut"]);
		assert.match(page.textContent, /Keine Überschneidungen.*Intervall-Läufe ohne feste Uhrzeit sind nicht geprüft/);
		assert.match(page.textContent, /alle 6 hWas intervall.*überfällig nach 7 h/);
		assert.match(page.textContent, /„Europa\/Berlin“ ist keine bekannte IANA-Zeitzone/);
		assert.match(page.textContent, /„2:30“ ist keine Uhrzeit/);
	});
});

describe("homelab-backups", () => {
	const backups = (notes, options = null) => {
		const index = buildIndex(Object.entries(notes).map(([name, blocks]) => ({ path: `${name}.md`, frontmatter: { backup: blocks } })));
		return draw((page) => renderBackups(page, index.backups, env, backupsOptions(options).opts, {}));
	};
	const ids = (page) => page.byClass("hv-what-id").map((e) => e.textContent);

	test("copies stand below their original, jobs after the backups", () => {
		const page = backups({
			"vm-10": [job("a-prune", "a"), backup("kopie-10", { "copy-of": "original" }), backup("zehn")],
			"vm-2": [backup("kopie-2", { "copy-of": "original" }), backup("zwei")],
			vorlage: [backup("original"), backup("a-kopie-der-kopie", { "copy-of": "kopie-2" })],
		});
		assert.deepEqual(ids(page), ["zwei", "zehn", "original", "kopie-2", "a-kopie-der-kopie", "kopie-10", "a-prune"]);
		assert.match(page.textContent, /6 Sicherungen · davon 3 Kopien · 1 Job/);
	});

	test("a copy in another system stands in the group of that system", () => {
		const page = backups({ a: [backup("original"), backup("kopie", { "copy-of": "original", system: "dumps", source: { files: "host-b:/kopien" } })] });
		assert.deepEqual(page.byClass("hv-group").map((g) => [g.byClass("hv-group-name")[0].textContent, ids(g)]), [["restic", ["original"]], ["Dumps", ["kopie"]]]);
	});

	test("every block has its row, whatever is wrong with it", () => {
		const page = backups({
			a: [backup("kopie-von-nichts", { "copy-of": "gibt-es-nicht" }), backup("kopie-von-sich", { "copy-of": "kopie-von-sich" }), backup("kopie-von-job", { "copy-of": "pflege" }), job("pflege", "x")],
			b: [backup("doppelt"), backup("kopie-von-doppelt", { "copy-of": "doppelt" }), backup("falsches-system", { system: "band" }), backup("ohne-zeit", { schedule: "nachts" })],
			c: [backup("doppelt"), backup(undefined), "Text"],
		});
		assert.deepEqual(ids(page).sort(), ["doppelt", "doppelt", "falsches-system", "kopie-von-doppelt", "kopie-von-job", "kopie-von-nichts", "kopie-von-sich", "ohne id", "ohne id", "ohne-zeit", "pflege"]);
		for (const problem of ["unbekannte id gibt-es-nicht", "verweist auf den eigenen Block", "pflege ist ein Job, keine Sicherung", "doppelte id doppelt", "doppelt ist mehrdeutig", "„band“ ist nicht erlaubt", "ein Block muss ein Objekt sein, ist „Text“"])
			assert.ok(page.textContent.includes(problem), problem);
	});

	test("two blocks that name each other as the copy", { todo: "BUG HV-18: Zeigen copy-of-Angaben im Kreis aufeinander, fehlen alle beteiligten Sicherungen ohne Hinweis in der Übersicht" }, () => {
		const page = backups({ a: [backup("eins", { "copy-of": "zwei" }), backup("zwei", { "copy-of": "eins" }), backup("drei")] });
		assert.deepEqual(ids(page).sort(), ["drei", "eins", "zwei"]);
	});

	test("the next run stands in the shown time zone, with the original beside it", () => {
		const page = backups({ a: [backup("utc", { schedule: { times: ["02:00"] }, tz: "UTC" }), backup("intervall", { schedule: { every: "6h" } })] });
		assert.deepEqual(page.byClass("hv-col-next").map((e) => e.textContent), ["Nächster Lauf", "ohne feste Uhrzeit", "morgen 03:00in 12 h · 02:00 UTC"]);
	});

	test("what is left out on purpose is listed with its reason", () => {
		const page = backups({ a: { schema: 1, id: "cache", type: "ignore", system: "pbs", why: "lässt sich neu bauen", source: { pbs: "vm/9" } } });
		assert.match(page.textContent, /Bewusst ausgenommen · 1 Ausnahme.*cache.*lässt sich neu bauen/);
	});
});
