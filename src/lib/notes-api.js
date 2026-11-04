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

export function parseNoteUpsert(payload) {
	const result = noteUpsertSchema.safeParse(payload);
	if (!result.success) {
		throw new NotesApiError(result.error.issues[0]?.message ?? "Invalid note.", 400);
	}
	return result.data;
}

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
