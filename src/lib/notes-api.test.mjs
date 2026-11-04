import assert from "node:assert/strict";
import test from "node:test";
import {
	appendToNote,
	isNotesApiKeyValid,
	NotesApiError,
	parseNoteAppend,
	parseNoteUpsert,
	upsertNote,
} from "./notes-api.js";

// Minimal Supabase query stub: select returns `existing`, update records the new body.
function appendStub(existing) {
	const calls = { filters: [] };
	const chain = {
		select: () => chain,
		update: (values) => {
			calls.update = values;
			return chain;
		},
		eq: (column, value) => {
			calls.filters.push([column, value]);
			return chain;
		},
		maybeSingle: () => Promise.resolve({ data: existing, error: null }),
		single: () => Promise.resolve({ data: { body: calls.update.body }, error: null }),
	};
	return { calls, supabase: { from: () => chain } };
}

test("appendToNote adds a newline only when needed", async () => {
	const cases = [
		["a", "a\nb"],
		["a\n", "a\nb"],
		["", "b"],
	];
	const notes = await Promise.all(
		cases.map(([before]) =>
			appendToNote(appendStub({ body: before }).supabase, "user-1", { id: "n1", body: "b" }),
		),
	);
	assert.deepEqual(
		notes.map((note) => note.body),
		cases.map(([, after]) => after),
	);
});

test("appendToNote scopes to user and 404s on missing note", async () => {
	const found = appendStub({ body: "a" });
	await appendToNote(found.supabase, "user-1", { id: "n1", body: "b" });
	assert.ok(
		found.calls.filters.some(([column, value]) => column === "user_id" && value === "user-1"),
	);

	const missing = appendStub(null);
	await assert.rejects(
		appendToNote(missing.supabase, "user-1", { id: "n1", body: "b" }),
		(error) => error.status === 404,
	);
});

test("parseNoteAppend requires id and non-empty body", () => {
	assert.throws(() => parseNoteAppend({ body: "x" }), NotesApiError);
	assert.throws(() => parseNoteAppend({ id: "n1", body: "" }), NotesApiError);
	assert.deepEqual(parseNoteAppend({ id: "n1", body: "x" }), { id: "n1", body: "x" });
});

test("isNotesApiKeyValid checks bearer key", () => {
	assert.equal(isNotesApiKeyValid("Bearer secret", "secret"), true);
	assert.equal(isNotesApiKeyValid("Bearer wrong", "secret"), false);
	assert.equal(isNotesApiKeyValid("secret", "secret"), false);
	assert.equal(isNotesApiKeyValid(null, "secret"), false);
	assert.equal(isNotesApiKeyValid("Bearer ", ""), false);
});

test("parseNoteUpsert requires title or body", () => {
	assert.throws(() => parseNoteUpsert({ id: "a" }), NotesApiError);
	assert.throws(() => parseNoteUpsert(null), NotesApiError);
	assert.deepEqual(parseNoteUpsert({ body: "hi" }), { body: "hi" });
});

test("upsertNote scopes to user, keeps omitted fields out, generates id", async () => {
	let sent;
	const supabase = {
		from: () => ({
			upsert: (row) => {
				sent = row;
				return {
					select: () => ({ single: () => Promise.resolve({ data: { id: row.id }, error: null }) }),
				};
			},
		}),
	};
	await upsertNote(supabase, "user-1", { body: "x", user_id: "attacker" });
	assert.equal(sent.user_id, "user-1");
	assert.equal("title" in sent, false);
	assert.ok(sent.id);
});
