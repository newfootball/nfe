// Seed and fixture scripts write synthetic accounts and content. They may only
// target a loopback Appwrite stack, never production, whatever the shell holds.
const loopback = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const productionDomain = "nfe-foot.com";
const productionMarkers = [
	"COOLIFY_FQDN",
	"COOLIFY_URL",
	"COOLIFY_RESOURCE_UUID",
	"COOLIFY_CONTAINER_NAME",
] as const;

function host(value: string) {
	try {
		return new URL(value).hostname.toLowerCase();
	} catch {
		return null;
	}
}

const isProductionHost = (name: string) =>
	name === productionDomain || name.endsWith(`.${productionDomain}`);

export function productionReasons(
	endpoint: string,
	env: Record<string, string | undefined> = process.env,
) {
	const reasons: string[] = [];
	const target = host(endpoint);
	if (target === null) reasons.push("endpoint is not a valid URL");
	else if (isProductionHost(target))
		reasons.push(`endpoint ${target} is production`);
	else if (!loopback.has(target))
		reasons.push(`endpoint ${target} is not a loopback stack`);
	if (env.NODE_ENV === "production") reasons.push("NODE_ENV is production");
	const configured = env.START_APPWRITE_ENDPOINT
		? host(env.START_APPWRITE_ENDPOINT)
		: null;
	if (configured && isProductionHost(configured))
		reasons.push(`START_APPWRITE_ENDPOINT targets ${configured}`);
	for (const marker of productionMarkers)
		if (env[marker]) reasons.push(`${marker} is set`);
	return reasons;
}

export function assertNotProduction(
	endpoint: string,
	env: Record<string, string | undefined> = process.env,
) {
	const reasons = productionReasons(endpoint, env);
	if (reasons.length)
		throw new Error(`Refusing to seed: ${reasons.join("; ")}`);
}

// The demo seed (issue #148) may target a shared environment, but only when the
// operator names the exact host they configured and confirms it explicitly.
export function demoTargetReasons(
	endpoint: string,
	target: string | undefined,
	env: Record<string, string | undefined> = process.env,
) {
	const reasons: string[] = [];
	const name = host(endpoint);
	if (name === null) return ["endpoint is not a valid URL"];
	for (const marker of productionMarkers)
		if (env[marker]) reasons.push(`${marker} is set`);
	if (loopback.has(name) && target === undefined) return reasons;
	const configured = env.START_APPWRITE_ENDPOINT
		? host(env.START_APPWRITE_ENDPOINT)
		: null;
	if (target === undefined)
		reasons.push(`endpoint ${name} is not local; pass --target=${name}`);
	else if (target.toLowerCase() !== name)
		reasons.push(`--target=${target} does not match endpoint ${name}`);
	if (configured !== name)
		reasons.push(`START_APPWRITE_ENDPOINT does not target ${name}`);
	if (env.NFE_DEMO_SEED_CONFIRM !== "1")
		reasons.push("NFE_DEMO_SEED_CONFIRM=1 is not set");
	return reasons;
}

export function assertDemoTarget(
	endpoint: string,
	target: string | undefined,
	env: Record<string, string | undefined> = process.env,
) {
	const reasons = demoTargetReasons(endpoint, target, env);
	if (reasons.length)
		throw new Error(`Refusing to seed demo content: ${reasons.join("; ")}`);
}
