/** Groups the ids asked for in the same tick into one read of at most `size`. */
export function batched<T>(
	read: (ids: string[]) => Promise<T>,
	size: number,
): (id: string) => Promise<T> {
	let open: { ids: Set<string>; result: Promise<T> } | null = null;
	return (id) => {
		if (open && (open.ids.has(id) || open.ids.size < size)) {
			open.ids.add(id);
			return open.result;
		}
		const ids = new Set([id]);
		const batch = {
			ids,
			result: new Promise<void>((resolve) => setTimeout(resolve)).then(() => {
				if (open === batch) open = null;
				return read([...ids]);
			}),
		};
		open = batch;
		return batch.result;
	};
}
