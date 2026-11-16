import { infiniteQueryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import {
	createContentReport,
	decideContentReport,
	listBlocks,
	setBlock,
} from "./safety.server";
import {
	validateBlock,
	validateBlockList,
	validateContentDecision,
	validateContentReport,
} from "./safety-input";

export const setBlocked = createServerFn({ method: "POST" })
	.validator(validateBlock)
	.handler(({ data }) => setBlock(data));
const getBlockedAccounts = createServerFn({ method: "GET" })
	.validator(validateBlockList)
	.handler(({ data }) => listBlocks(data));
export const reportContent = createServerFn({ method: "POST" })
	.validator(validateContentReport)
	.handler(({ data }) => createContentReport(data));
export const moderateContentReport = createServerFn({ method: "POST" })
	.validator(validateContentDecision)
	.handler(({ data }) => decideContentReport(data));
export const blockedAccountsOptions = () =>
	infiniteQueryOptions({
		queryKey: ["blocks"],
		initialPageParam: null as string | null,
		queryFn: async ({ pageParam }) => {
			const r = await getBlockedAccounts({ data: { cursor: pageParam } });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		getNextPageParam: (page) => page.nextCursor,
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});
