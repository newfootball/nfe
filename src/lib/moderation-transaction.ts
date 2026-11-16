export function sameRevision(
	before: {
		$id: string;
		$updatedAt: string;
		userId?: unknown;
		status?: unknown;
	},
	after: {
		$id: string;
		$updatedAt: string;
		userId?: unknown;
		status?: unknown;
	},
) {
	return (
		before.$id === after.$id &&
		before.$updatedAt === after.$updatedAt &&
		before.userId === after.userId &&
		before.status === after.status
	);
}
