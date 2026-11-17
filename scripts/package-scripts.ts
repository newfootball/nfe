import { localStacks } from "./local-stacks";

const proofs: Record<string, string> = {
	auth: "auth-proof.ts",
	"platform-auth": "platform-auth-proof.ts",
	profile: "profile-proof.ts",
	recovery: "recovery-proof.ts",
	feed: "feed-proof.ts",
	media: "media-proof.ts",
	"post-lifecycle": "post-lifecycle-proof.ts",
	public: "public-proof.ts",
	"post-text": "post-text-proof.ts",
	follow: "follow-proof.ts",
	interactions: "interactions-proof.ts",
	notifications: "notification-proof.ts",
	messaging: "messaging-proof.ts",
	moderation: "moderation-proof.ts",
	"account-deletion": "account-deletion-proof.ts",
	safety: "safety-proof.ts",
};

const aliases: Record<string, string> = {
	smoke: "playwright test --project smoke",
	"smoke:platform": "playwright test --project platform",
	"smoke:platform-auth": "bun scripts/platform-auth-proof.ts",
	"prod:smoke:login": "playwright test --project production",
	"prod:smoke:pwa": "playwright test production-pwa --project production-pwa",
	"prod:smoke:media":
		"playwright test production-media --project production-pwa",
};

export function generatedScripts() {
	const scripts: Record<string, string> = { ...aliases };
	for (const name of Object.keys(localStacks))
		for (const action of ["prepare", "up", "down"])
			scripts[`${name}:${action}`] =
				`bun scripts/local-stack.ts ${name} ${action}`;
	for (const [name, file] of Object.entries(proofs))
		scripts[`${name}:proof`] = `bun scripts/${file}`;
	return scripts;
}

const legacy = /^(e2e:|[a-z-]+:(prepare|up|down)$)/;

export function staleScripts(current: Record<string, string>) {
	const generated = generatedScripts();
	const changed = Object.entries(generated)
		.filter(([name, command]) => current[name] !== command)
		.map(([name]) => name);
	const orphaned = Object.keys(current).filter(
		(name) => legacy.test(name) && !(name in generated),
	);
	return [...changed, ...orphaned];
}

if (import.meta.main) {
	const path = `${import.meta.dir}/../package.json`;
	const pkg = await Bun.file(path).json();
	const stale = staleScripts(pkg.scripts);
	if (Bun.argv.includes("--check")) {
		if (stale.length)
			throw new Error(
				`package.json scripts out of date (${stale.join(", ")}); run bun scripts/package-scripts.ts`,
			);
	} else {
		const kept = Object.fromEntries(
			Object.entries(pkg.scripts as Record<string, string>).filter(
				([name]) => !legacy.test(name),
			),
		);
		pkg.scripts = { ...kept, ...generatedScripts() };
		await Bun.write(path, `${JSON.stringify(pkg, null, "\t")}\n`);
		process.stdout.write(`Updated ${stale.length} package.json scripts.\n`);
	}
}
