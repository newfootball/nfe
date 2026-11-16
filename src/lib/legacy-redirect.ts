export function permanentRedirect(location: string) {
	return new Response(null, { status: 301, headers: { Location: location } });
}
