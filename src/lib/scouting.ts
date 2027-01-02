import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { readScouting } from "./scouting.server";
import { type ScoutingRequest, ScoutingRequestSchema } from "./scouting-input";

const getScouting = createServerFn({ method: "GET" })
	.validator((v: unknown) => ScoutingRequestSchema.parse(v))
	.handler(({ data }) => readScouting(data));
export const scoutingOptions = (locale: string, input: ScoutingRequest) =>
	queryOptions({
		queryKey: [
			"scouting",
			locale,
			input.city ?? null,
			input.lon ?? null,
			input.lat ?? null,
			input.radius,
			input.position ?? null,
			input.level ?? null,
			input.open ?? false,
			input.foot ?? null,
			input.minAge ?? null,
			input.maxAge ?? null,
			input.minSize ?? null,
			input.maxSize ?? null,
			input.minWeight ?? null,
			input.maxWeight ?? null,
			input.gender ?? null,
			input.contract ?? null,
			input.licensed ?? null,
			input.page,
		],
		queryFn: async () => {
			const r = await getScouting({ data: input });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		staleTime: 30_000,
		retry: false,
	});
