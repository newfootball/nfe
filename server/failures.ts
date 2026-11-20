// Unexpected server failures caught by a result boundary. The counter lives on
// globalThis because the built app bundle and the production entry each load
// their own copy of this module in the same process.
import { trackError } from "./error-tracking";
import { jsonLine, redactText } from "./redact";

const counterKey = Symbol.for("nfe.boundaryFailures");
const maxStackFrames = 8;
const requestIdPattern = /^[A-Za-z0-9-]{1,64}$/;
const labelPattern = /^[a-z][a-z0-9_]{0,63}$/;

type Counter = { count: number };
type Sink = (line: string) => void;

function counter(): Counter {
	const scope = globalThis as typeof globalThis & { [counterKey]?: Counter };
	scope[counterKey] ??= { count: 0 };
	return scope[counterKey];
}

export function takeBoundaryFailures() {
	const current = counter();
	const count = current.count;
	current.count = 0;
	return count;
}

export function safeRequestId(value: string | null | undefined) {
	return value && requestIdPattern.test(value) ? value : undefined;
}

function stackFrames(error: Error) {
	const root = `${process.cwd()}/`;
	return (error.stack ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("at "))
		.slice(0, maxStackFrames)
		.map((line) => redactText(line.replaceAll(root, ""), 200));
}

function label(error: Error, field: "type" | "reason") {
	const value = (error as Error & Record<string, unknown>)[field];
	return typeof value === "string" && labelPattern.test(value)
		? { [field]: value }
		: {};
}

// Name, redacted message, the SDK error code and type (e.g. Appwrite's
// general_query_invalid), a failure reason label and stack frames only: never
// the error object, its cause, response body or any other SDK field.
export function describeFailure(
	module: string,
	error: unknown,
	requestId?: string,
) {
	const known = error instanceof Error;
	return {
		module,
		id: safeRequestId(requestId) ?? null,
		name: known ? error.name : typeof error,
		message: known ? redactText(error.message) : "",
		...(known && "code" in error && typeof error.code === "number"
			? { code: error.code }
			: {}),
		...(known ? label(error, "type") : {}),
		...(known ? label(error, "reason") : {}),
		stack: known ? stackFrames(error) : [],
	};
}

export function reportBoundaryFailure(
	module: string,
	error: unknown,
	requestId?: string,
	sink: Sink = (line) => process.stdout.write(line),
) {
	counter().count += 1;
	try {
		sink(
			jsonLine("boundary_failure", describeFailure(module, error, requestId)),
		);
	} catch {}
	trackError(error, { module, requestId });
}
