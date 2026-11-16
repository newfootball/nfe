import { chmod, mkdir, rm } from "node:fs/promises";
import { parse } from "yaml";
import {
	isLocalStackName,
	type LocalStack,
	type LocalStackConfig,
	localStacks,
} from "./local-stacks";

const appwriteRelease = "2.6.2";
const appwriteCommit = "54581f9698f9de23cf4b1432e353b3ee9b0012d5";

async function command(args: string[]) {
	const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited,
	]);
	if (code)
		throw new Error(
			`${args.slice(0, 2).join(" ")} failed (${code}): ${err.slice(-1500)}`,
		);
	return out;
}

function assertFreePort(port: number) {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port,
		fetch: () => new Response(""),
	});
	server.stop(true);
}

function minMemoryGiB(config: LocalStackConfig) {
	if (!config.minMemoryEnv) return 8;
	const value = Number(process.env[config.minMemoryEnv] ?? "8");
	if (!(value >= 4))
		throw new Error(`${config.minMemoryEnv} must be a number >= 4.`);
	return value;
}

function appwriteEnv(config: LocalStackConfig): Record<string, string> {
	return {
		_APP_ENV: "production",
		_APP_EDITION: "self-hosted",
		_APP_DOMAIN: "localhost",
		_APP_CONSOLE_DOMAIN: "localhost",
		_APP_CONSOLE_HOSTNAMES: "localhost,127.0.0.1",
		_APP_OPTIONS_FORCE_HTTPS: "disabled",
		_APP_OPTIONS_ABUSE: config.abuse ? "enabled" : "disabled",
		...(config.mailUiPort
			? {
					_APP_SMTP_HOST: "mailpit",
					_APP_SMTP_PORT: "1025",
					_APP_SMTP_SECURE: "",
					_APP_SYSTEM_EMAIL_ADDRESS: "noreply@example.test",
					_APP_SYSTEM_EMAIL_NAME: "NFE Synthetic",
				}
			: {}),
		_APP_OPENSSL_KEY_V1: crypto.randomUUID().replaceAll("-", ""),
		_APP_JOBS_SECRET: crypto.randomUUID().replaceAll("-", ""),
		_APP_DB_ADAPTER: "postgresql",
		_APP_DB_HOST: "postgresql",
		_APP_DB_PORT: "5432",
		_APP_DB_SCHEMA: "appwrite",
		_APP_DB_USER: "probe",
		_APP_DB_PASS: crypto.randomUUID(),
		_APP_REDIS_HOST: "redis",
		_APP_REDIS_PORT: "6379",
		_APP_WORKER_PER_CORE: "1",
		_APP_WORKERS_NUM: "1",
		_APP_WORKER_MAX_COROUTINES: "4",
		_APP_USAGE_STATS: "disabled",
		_APP_DOCUMENTSDB: "disabled",
		_APP_VECTORSDB: "disabled",
		_APP_EMBEDDING: "disabled",
		_APP_GEO_SECRET: crypto.randomUUID(),
	};
}

type Service = Record<string, unknown> & {
	volumes?: string[];
	healthcheck?: { test?: unknown };
};

function reduceService(name: string, s: Service, env: Record<string, string>) {
	s.container_name = undefined;
	s.profiles = undefined;
	s.labels = undefined;
	s.restart = undefined;
	s.extra_hosts = undefined;
	s.networks = ["probe"];
	if (name === "appwrite-geo") {
		s.environment = { GEO_SECRET: env._APP_GEO_SECRET };
	} else if (name.startsWith("appwrite")) {
		s.image = `appwrite/appwrite:${appwriteRelease}`;
		s.environment = env;
		s.depends_on = [
			"redis",
			"postgresql",
			...(name === "appwrite" ? ["appwrite-geo"] : []),
		];
	} else if (name === "postgresql") {
		s.environment = {
			POSTGRES_DB: "appwrite",
			POSTGRES_USER: "probe",
			POSTGRES_PASSWORD: env._APP_DB_PASS,
		};
		if (!s.healthcheck) throw new Error("Upstream postgresql healthcheck");
		s.healthcheck.test = ["CMD-SHELL", "pg_isready -U probe -d appwrite"];
	}
}

export function reduceCompose(
	config: LocalStackConfig,
	upstream: { services: Record<string, Service> },
	env = appwriteEnv(config),
) {
	const services: Record<string, Service> = {};
	const volumeNames = new Set<string>();
	const names = [
		"appwrite",
		"appwrite-worker-databases",
		"appwrite-worker-deletes",
		...(config.mailUiPort ? ["appwrite-worker-mails"] : []),
		"redis",
		"postgresql",
		"appwrite-geo",
	];
	for (const name of names) {
		const s = upstream.services[name];
		if (!s) throw new Error(`Upstream compose lacks ${name}`);
		reduceService(name, s, env);
		if (name === "appwrite") s.ports = [`127.0.0.1:${config.appwritePort}:80`];
		for (const v of s.volumes ?? []) {
			if (v.startsWith("/") || v.startsWith("."))
				throw new Error("Unexpected host bind in reduced compose");
			volumeNames.add(v.split(":")[0] as string);
		}
		services[name] = s;
	}
	if (config.mailUiPort)
		services.mailpit = {
			image: "axllent/mailpit:v1.29.2",
			networks: ["probe"],
			ports: [`127.0.0.1:${config.mailUiPort}:8025`],
		};
	if (config.authStatePort)
		services["auth-state"] = {
			image: "redis:7.2.4-alpine",
			networks: ["probe"],
			ports: [`127.0.0.1:${config.authStatePort}:6379`],
		};
	return {
		name: config.project,
		services,
		networks: { probe: { ipam: { config: [{ subnet: config.subnet }] } } },
		volumes: Object.fromEntries([...volumeNames].map((v) => [v, {}])),
	};
}

export function createLocalStack(stack: LocalStack) {
	const { project, state } = stack;
	const compose = [
		"docker",
		"compose",
		"--project-name",
		project,
		"--file",
		`${state}/compose.json`,
	];

	async function prepare() {
		if (await Bun.file(`${state}/compose.json`).exists())
			throw new Error(
				`Local state already exists; use down before removing ${state} manually.`,
			);
		const label = `label=com.docker.compose.project=${project}`;
		const collision = await command(["docker", "ps", "-aq", "--filter", label]);
		const volumes = await command([
			"docker",
			"volume",
			"ls",
			"-q",
			"--filter",
			label,
		]);
		if (collision.trim() || volumes.trim())
			throw new Error("Existing probe resources found; refusing reuse.");
		const info = JSON.parse(
			await command(["docker", "info", "--format", "{{json .}}"]),
		);
		const memory = minMemoryGiB(stack);
		if (info.NCPU < 2 || info.MemTotal < memory * 1024 ** 3)
			throw new Error(
				`Require >=2 CPU and >=${memory} GiB Docker memory; inspect current usage before up.`,
			);
		if (stack.frontendPort) assertFreePort(stack.frontendPort);
		const prefix = stack.subnet.replace(/0\/\d+$/, "");
		const networks = JSON.parse(
			await command([
				"docker",
				"network",
				"inspect",
				...(await command(["docker", "network", "ls", "-q"]))
					.trim()
					.split(/\s+/),
			]),
		);
		if (
			networks.some((n: { IPAM?: { Config?: { Subnet?: string }[] } }) =>
				n.IPAM?.Config?.some((c) => c.Subnet?.startsWith(prefix)),
			)
		)
			throw new Error(`Proof subnet ${stack.subnet} already in use`);
		assertFreePort(stack.appwritePort);
		const upstream = await fetch(
			`https://raw.githubusercontent.com/appwrite/appwrite/${appwriteCommit}/docker-compose.yml`,
		);
		if (!upstream.ok)
			throw new Error(`Upstream compose HTTP ${upstream.status}`);
		const source = await upstream.text();
		await mkdir(state, { recursive: true, mode: 0o700 });
		await Bun.write(
			`${state}/compose.json`,
			JSON.stringify(reduceCompose(stack, parse(source)), null, 2),
		);
		await chmod(`${state}/compose.json`, 0o600);
		await Bun.write(
			`${state}/source.json`,
			JSON.stringify({
				release: appwriteRelease,
				commit: appwriteCommit,
				sha256: new Bun.CryptoHasher("sha256").update(source).digest("hex"),
			}),
		);
		process.stdout.write(
			`Prepared private compose; loopback port ${stack.appwritePort}; fresh project ${project}.\n`,
		);
	}

	async function up() {
		process.stdout.write(
			await command([
				...compose,
				"up",
				"-d",
				"--wait",
				"--wait-timeout",
				"180",
			]),
		);
	}

	async function down() {
		process.stdout.write(
			await command([...compose, "down", "--volumes", "--remove-orphans"]),
		);
		if (stack.downKeepsState)
			await rm(`${state}/credentials.json`, { force: true });
		else await rm(state, { recursive: true, force: true });
	}

	return { ...stack, prepare, up, down };
}

if (import.meta.main) {
	const [name = "", action] = Bun.argv.slice(2);
	if (!isLocalStackName(name))
		throw new Error(
			`Use: bun scripts/local-stack.ts <${Object.keys(localStacks).join(" | ")}> <prepare | up | down>`,
		);
	const stack = createLocalStack(localStacks[name]);
	if (action === "prepare") await stack.prepare();
	else if (action === "up") await stack.up();
	else if (action === "down") await stack.down();
	else throw new Error("Use prepare | up | down");
}
