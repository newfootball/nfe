import "@tanstack/react-start/server-only";
import { signedAccountExport } from "./account-export.server";

const headers = {
	"Cache-Control": "private, no-store",
	Vary: "Cookie",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
};
export async function accountExportResponse(id: string) {
	try {
		const url = await signedAccountExport(id);
		return new Response(null, {
			status: 307,
			headers: { ...headers, Location: url },
		});
	} catch {
		return new Response(null, { status: 404, headers });
	}
}
