// Shared redaction for every JSON log line: never a query string, header, body,
// cookie, credential or signed URL.
const maxPathLength = 160;
const secretPatterns: [RegExp, string][] = [
	[
		/(X-Amz-(?:Signature|Credential|Security-Token)=)[^&\s"']+/gi,
		"$1[redacted]",
	],
	[/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, "$1 [redacted]"],
	[
		/\b((?:api[_-]?key|secret|password|token|session|key)["']?\s*[=:]\s*["']?)[^&\s"',;]+/gi,
		"$1[redacted]",
	],
	[/[^\s@"'<>()]+@[^\s@"'<>()]+\.[A-Za-z]{2,}/g, "[email]"],
	[/\b[A-Za-z0-9_-]{48,}\b/g, "[redacted]"],
];

export function redactText(value: string, limit = 300) {
	let text = value;
	for (const [pattern, replacement] of secretPatterns)
		text = text.replace(pattern, replacement);
	return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

// Path only: query strings may carry return URLs, tokens or OAuth codes.
export function logPath(pathname: string) {
	const path = pathname.replace(/[^\x21-\x7e]/g, "?");
	return path.length > maxPathLength
		? `${path.slice(0, maxPathLength)}…`
		: path;
}

export function jsonLine(event: string, fields: Record<string, unknown>) {
	return `${JSON.stringify({ ts: new Date().toISOString(), event, ...fields })}\n`;
}
