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
