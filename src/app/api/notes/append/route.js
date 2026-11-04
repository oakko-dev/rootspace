import { appendToNote, parseNoteAppend } from "@/lib/notes-api";
import { handleNotesApiRequest } from "@/lib/notes-api-handler";

// POST /api/notes/append  { id, body }
// Adds body to the end of an existing note. Unknown id: 404.
export function POST(request) {
	return handleNotesApiRequest(request, (payload, supabase, userId) =>
		appendToNote(supabase, userId, parseNoteAppend(payload)),
	);
}
