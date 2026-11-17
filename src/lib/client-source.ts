// Traefik appends the peer address last; earlier values are client-supplied.
export function clientSource(request: Request) {
	if (process.env.START_TRUST_PROXY === "false") return "direct";
	return (
		request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
		"unknown"
	);
}
