import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const NOTES_TABLE = "rootspace_notes";

const MAX_BODY_LENGTH = 200_000;
const BEARER_PREFIX = "Bearer ";

export class NotesApiError extends Error {
	constructor(message, status) {
		super(message);
		this.name = "NotesApiError";
		this.status = status;
	}
}

const noteUpsertSchema = z
	.object({
		id: z.string().trim().min(1).max(200).optional(),
		title: z.string().max(500).optional(),
		body: z.string().max(MAX_BODY_LENGTH).optional(),
	})
	.refine((note) => note.title !== undefined || note.body !== undefined, {
		message: "Provide title or body.",
	});

const digest = (value) => createHash("sha256").update(value).digest();

export function isNotesApiKeyValid(authorizationHeader, expectedKey) {
	if (!(expectedKey && authorizationHeader?.startsWith(BEARER_PREFIX))) {
		return false;
	}
	// Hash both sides so timingSafeEqual gets equal-length buffers.
	return timingSafeEqual(
		digest(authorizationHeader.slice(BEARER_PREFIX.length)),
		digest(expectedKey),
	);
}

const noteAppendSchema = z.object({
	id: z.string().trim().min(1).max(200),
	body: z.string().min(1).max(MAX_BODY_LENGTH),
});

function parseWith(schema, payload) {
	const result = schema.safeParse(payload);
	if (!result.success) {
		throw new NotesApiError(result.error.issues[0]?.message ?? "Invalid note.", 400);
	}
	return result.data;
}

export const parseNoteUpsert = (payload) => parseWith(noteUpsertSchema, payload);
export const parseNoteAppend = (payload) => parseWith(noteAppendSchema, payload);

// Omitted title/body are left out of the upsert, so updates keep existing values and inserts use DB defaults.
export async function upsertNote(supabase, userId, input) {
	const row = {
		...input,
		user_id: userId,
		id: input.id ?? randomUUID(),
		updated_at: new Date().toISOString(),
	};
	const { data, error } = await supabase
		.from(NOTES_TABLE)
		.upsert(row)
		.select("id, title, body, updated_at")
		.single();
	if (error) {
		throw new NotesApiError("Could not save note.", 500);
	}
	return data;
}

// Adds text to the end of an existing note, on a new line when the note does not already end with one.
// shortcut: read-then-write, so two appends at the same instant can drop one; move to a Postgres function if callers run concurrently.
export async function appendToNote(supabase, userId, { id, body }) {
	const { data: note, error: readError } = await supabase
		.from(NOTES_TABLE)
		.select("body")
		.eq("user_id", userId)
		.eq("id", id)
		.maybeSingle();
	if (readError) {
		throw new NotesApiError("Could not load note.", 500);
	}
	if (!note) {
		throw new NotesApiError("Note not found.", 404);
	}

	const separator = note.body === "" || note.body.endsWith("\n") ? "" : "\n";
	const { data, error } = await supabase
		.from(NOTES_TABLE)
		.update({ body: `${note.body}${separator}${body}`, updated_at: new Date().toISOString() })
		.eq("user_id", userId)
		.eq("id", id)
		.select("id, title, body, updated_at")
		.single();
	if (error) {
		throw new NotesApiError("Could not save note.", 500);
	}
	return data;
}
