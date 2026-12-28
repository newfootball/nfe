import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const redacted = "[REDACTED]";

export function redact(content: string, secrets: string[]) {
	const forms = [
		...new Set(secrets.flatMap((s) => [s, encodeURIComponent(s)])),
	].sort((a, b) => b.length - a.length);
	const clean = forms.reduce(
		(text, s) => text.replaceAll(s, redacted),
		content,
	);
	return clean.replace(/[A-Za-z0-9+/]{24,}={0,2}/g, (value) => {
		const decoded = Buffer.from(value, "base64").toString("latin1");
		return forms.some((s) => decoded.includes(s)) ? redacted : value;
	});
}

async function run(command: string[], cwd: string) {
	const child = Bun.spawn(command, { cwd, stdout: "ignore", stderr: "pipe" });
	const [stderr, exit] = await Promise.all([
		new Response(child.stderr).text(),
		child.exited,
	]);
	if (exit) throw new Error(`${command[0]} failed (${exit}): ${stderr}`);
}

async function redactTrace(source: string, target: string, secrets: string[]) {
	const dir = await mkdtemp(join(tmpdir(), "nfe-safety-trace-"));
	try {
		await run(["unzip", "-q", source, "-d", dir], dir);
		for await (const path of new Bun.Glob("**/*").scan({
			cwd: dir,
			absolute: true,
			dot: true,
		})) {
			const original = Buffer.from(await Bun.file(path).arrayBuffer());
			const content = original.toString("latin1");
			const clean = redact(content, secrets);
			if (clean !== content)
				await Bun.write(path, Buffer.from(clean, "latin1"));
		}
		await run(["zip", "-q", "-r", "-D", target, "."], dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

export async function collectDiagnostics(options: {
	results: string;
	log: string;
	output: string;
	secrets: string[];
}) {
	const { results, log, output, secrets } = options;
	await mkdir(output, { recursive: true });
	await Bun.write(
		join(output, "server.log"),
		redact(await Bun.file(log).text(), secrets),
	);
	let count = 0;
	for await (const trace of new Bun.Glob("**/trace.zip").scan({
		cwd: results,
		absolute: true,
	}))
		await redactTrace(trace, join(output, `trace-${++count}.zip`), secrets);
	return count;
}
