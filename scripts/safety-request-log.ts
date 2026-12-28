const serve = Bun.serve;
let sequence = 0;

Bun.serve = ((options: {
	fetch: (request: Request, server: unknown) => Promise<Response>;
}) =>
	serve({
		...options,
		async fetch(request: Request, server: unknown) {
			const id = ++sequence;
			const started = performance.now();
			const log = (event: string) =>
				process.stdout.write(
					`${new Date().toISOString()} #${id} ${event} ${Math.round(performance.now() - started)}ms\n`,
				);
			log(`${request.method} ${new URL(request.url).pathname}`);
			request.signal.addEventListener("abort", () => log("aborted"));
			try {
				const response = await options.fetch(request, server);
				log(`headers ${response.status}`);
				return response;
			} catch (error) {
				log("threw");
				throw error;
			}
		},
	} as unknown as Parameters<typeof serve>[0])) as typeof Bun.serve;
