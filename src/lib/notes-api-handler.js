import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { isNotesApiKeyValid, NotesApiError } from "@/lib/notes-api";

const NO_STORE = { "cache-control": "private, no-store" };

function getServiceConfig() {
	const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
	const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
	const apiKey = process.env.NOTES_API_KEY?.trim();
	const userId = process.env.NOTES_API_USER_ID?.trim();
	if (!(url && serviceKey && apiKey && userId)) {
		throw new NotesApiError("Notes API is not configured.", 503);
	}
	return { url, serviceKey, apiKey, userId };
}

// Shared by the external notes routes: checks the API key, reads JSON, and runs `action` as NOTES_API_USER_ID.
export async function handleNotesApiRequest(request, action) {
	try {
		const config = getServiceConfig();
		if (!isNotesApiKeyValid(request.headers.get("authorization"), config.apiKey)) {
			throw new NotesApiError("Unauthorized.", 401);
		}

		let payload;
		try {
			payload = await request.json();
		} catch {
			throw new NotesApiError("Invalid JSON body.", 400);
		}

		// Service role bypasses RLS; every action must scope its writes to the userId it is given.
		const supabase = createServerClient(config.url, config.serviceKey, {
			cookies: {
				getAll: () => [],
				setAll() {
					// Stateless API-key request: no session cookies to write.
				},
			},
		});
		const note = await action(payload, supabase, config.userId);
		return NextResponse.json({ note }, { headers: NO_STORE });
	} catch (error) {
		const status = error instanceof NotesApiError ? error.status : 500;
		const message = error instanceof NotesApiError ? error.message : "Notes request failed.";
		return NextResponse.json({ message }, { status, headers: NO_STORE });
	}
}
