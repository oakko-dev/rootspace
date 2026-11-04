import { parseNoteUpsert, upsertNote } from "@/lib/notes-api";
import { handleNotesApiRequest } from "@/lib/notes-api-handler";

// POST /api/notes  { id?, title?, body? }
// No id or unknown id: creates the note. Existing id: updates only the fields sent.
export function POST(request) {
	return handleNotesApiRequest(request, (payload, supabase, userId) =>
		upsertNote(supabase, userId, parseNoteUpsert(payload)),
	);
}
