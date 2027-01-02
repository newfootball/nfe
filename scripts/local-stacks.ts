import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const root = dirname(fileURLToPath(import.meta.url));

export type LocalStackConfig = {
	project: string;
	stateDir: string;
	stateEnv?: string;
	appwritePort: number;
	subnet: string;
	frontendPort?: number;
	abuse?: boolean;
	mailUiPort?: number;
	authStatePort?: number;
	minMemoryEnv?: string;
	downKeepsState?: boolean;
};

export type LocalStack = LocalStackConfig & {
	name: string;
	state: string;
	endpoint: string;
};

const configs = {
	auth: {
		project: "nfe-auth-51",
		stateDir: ".local",
		appwritePort: 19561,
		subnet: "10.245.61.0/24",
		authStatePort: 19661,
		minMemoryEnv: "NFE_AUTH_MIN_MEMORY_GIB",
		downKeepsState: true,
	},
	recovery: {
		project: "nfe-auth-recovery-52",
		stateDir: ".local/recovery52",
		appwritePort: 19562,
		subnet: "10.245.62.0/24",
		abuse: true,
		mailUiPort: 18052,
		authStatePort: 19652,
	},
	profile: {
		project: "nfe-profile-53",
		stateDir: ".profile-local",
		appwritePort: 19563,
		subnet: "10.245.63.0/24",
		authStatePort: 19663,
	},
	feed: {
		project: "nfe-feed-54",
		stateDir: ".feed-local",
		appwritePort: 19564,
		subnet: "10.245.64.0/24",
		authStatePort: 19664,
	},
	media: {
		project: "nfe-media-55",
		stateDir: ".media-local",
		appwritePort: 19565,
		subnet: "10.245.65.0/24",
		frontendPort: 3555,
		authStatePort: 19665,
	},
	"post-lifecycle": {
		project: "nfe-lifecycle-56",
		stateDir: ".post-lifecycle-local",
		appwritePort: 19566,
		subnet: "10.245.66.0/24",
		frontendPort: 3556,
	},
	public: {
		project: "nfe-public-61",
		stateDir: ".public-local",
		appwritePort: 19571,
		subnet: "10.245.71.0/24",
	},
	"post-text": {
		project: "nfe-post-text-56",
		stateDir: ".post-text-local",
		appwritePort: 18161,
		subnet: "10.245.156.0/24",
		authStatePort: 19676,
	},
	follow: {
		project: "nfe-follow-57",
		stateDir: ".follow-local",
		appwritePort: 18156,
		subnet: "10.245.57.0/24",
		authStatePort: 19658,
	},
	interactions: {
		project: "nfe-interactions-57",
		stateDir: ".interactions-local",
		appwritePort: 18157,
		subnet: "10.245.58.0/24",
		authStatePort: 19657,
	},
	notification: {
		project: "nfe-notifications-58",
		stateDir: ".notifications-local",
		appwritePort: 18158,
		subnet: "10.245.158.0/24",
		authStatePort: 19668,
	},
	messaging: {
		project: "nfe-messaging-59",
		stateDir: ".messaging-local",
		stateEnv: "NFE_MESSAGING_STATE",
		appwritePort: 18159,
		subnet: "10.245.159.0/24",
		authStatePort: 19659,
	},
	moderation: {
		project: "nfe-moderation-60",
		stateDir: ".moderation-local",
		appwritePort: 18160,
		subnet: "10.245.60.0/24",
		authStatePort: 19660,
	},
	safety: {
		project: "nfe-safety-99",
		stateDir: ".safety-local",
		appwritePort: 18192,
		subnet: "10.245.192.0/24",
		frontendPort: 3592,
		minMemoryEnv: "NFE_SAFETY_MIN_MEMORY_GIB",
		authStatePort: 19692,
	},
} satisfies Record<string, LocalStackConfig>;

export type LocalStackName = keyof typeof configs;

function define(name: string, config: LocalStackConfig): LocalStack {
	const override = config.stateEnv ? process.env[config.stateEnv] : undefined;
	return {
		...config,
		name,
		state: override ?? `${root}/${config.stateDir}`,
		endpoint: `http://127.0.0.1:${config.appwritePort}/v1`,
	};
}

export const localStacks = Object.fromEntries(
	Object.entries(configs).map(([name, config]) => [name, define(name, config)]),
) as Record<LocalStackName, LocalStack>;

export function isLocalStackName(value: string): value is LocalStackName {
	return Object.hasOwn(configs, value);
}

export function stackHostPorts(stack: LocalStackConfig) {
	return [stack.appwritePort, stack.mailUiPort, stack.authStatePort].filter(
		(port): port is number => port !== undefined,
	);
}
