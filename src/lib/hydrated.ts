import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// False during SSR and the hydrating render, true afterwards and on client navigation.
export function useHydrated() {
	return useSyncExternalStore(
		subscribe,
		() => true,
		() => false,
	);
}
