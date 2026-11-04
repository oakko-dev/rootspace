import assert from "node:assert/strict";
import test from "node:test";
import { isNotesApiKeyValid, NotesApiError, parseNoteUpsert, upsertNote } from "./notes-api.js";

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
