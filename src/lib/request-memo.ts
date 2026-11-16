export function requestMemo<T>() {
	const scopes = new WeakMap<object, Map<string, Promise<T>>>();
	return (scope: object | null, key: string, load: () => Promise<T>) => {
		if (!scope) return load();
		let entries = scopes.get(scope);
		if (!entries) {
			entries = new Map();
			scopes.set(scope, entries);
		}
		const hit = entries.get(key);
		if (hit) return hit;
		const pending = load();
		entries.set(key, pending);
		return pending;
	};
}
