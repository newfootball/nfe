import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { batched } from "./batched";
import {
	changeFollow,
	readFollowedAmong,
	readFollowState,
	readOwnFollows,
} from "./follow.server";
import {
	FOLLOW_BATCH,
	validateFollowAmong,
	validateFollowList,
	validateFollowState,
	validateFollowTarget,
} from "./follow-input";

const getFollowState = createServerFn({ method: "GET" })
	.validator(validateFollowTarget)
	.handler(({ data }) => readFollowState(data));
export const setFollowing = createServerFn({ method: "POST" })
	.validator(validateFollowState)
	.handler(({ data }) => changeFollow(data));
const getOwnFollows = createServerFn({ method: "GET" })
	.validator(validateFollowList)
	.handler(({ data }) => readOwnFollows(data));
const getFollowedAmong = createServerFn({ method: "GET" })
	.validator(validateFollowAmong)
	.handler(({ data }) => readFollowedAmong(data));
const followedAmong = batched(async (ids) => {
	const r = await getFollowedAmong({ data: { ids } });
	if (!r.ok) throw new Error(r.error);
	return r.value;
}, FOLLOW_BATCH);
/** One row of a people list; rows shown together share a single request. */
export const followRowOptions = (id: string) =>
	queryOptions({
		queryKey: ["follows", "row", id],
		queryFn: async () => {
			const { viewerId, following } = await followedAmong(id);
			return { viewerId, following: following.includes(id) };
		},
		staleTime: 30_000,
		retry: false,
	});
export const followOptions = (id: string) =>
	queryOptions({
		queryKey: ["follows", "state", id],
		queryFn: async () => {
			const r = await getFollowState({ data: { id } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		staleTime: 0,
		retry: false,
	});
export const ownFollowsOptions = (direction: "followers" | "following") =>
	infiniteQueryOptions({
		queryKey: ["follows", "own", direction],
		initialPageParam: null as string | null,
		queryFn: async ({ pageParam }) => {
			const r = await getOwnFollows({ data: { direction, cursor: pageParam } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		getNextPageParam: (page) => page.nextCursor,
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});
