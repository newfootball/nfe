import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { RouteError, RoutePending } from "./components/route-states";
import { readCspNonce } from "./lib/csp-nonce";
import { pageTransitions } from "./lib/motion";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: 30_000, retry: false } },
	});
	const router = createRouter({
		routeTree,
		context: { queryClient },
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		scrollRestoration: true,
		defaultViewTransition: pageTransitions(),
		ssr: { nonce: readCspNonce() },
		defaultErrorComponent: RouteError,
		defaultPendingComponent: RoutePending,
	});
	setupRouterSsrQueryIntegration({ router, queryClient });
	return router;
}
declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
