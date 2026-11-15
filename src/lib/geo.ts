import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { searchCities } from "./geo.server";
import { type CitySearch, CitySearchSchema } from "./geo-contract";

export const getCities = createServerFn({ method: "GET" })
	.validator((v: unknown) => CitySearchSchema.parse(v))
	.handler(({ data }) => searchCities(data));
export const citiesOptions = (input: CitySearch) =>
	queryOptions({
		queryKey: ["cities", input.locale, input.q.toLocaleLowerCase("fr")],
		queryFn: async () => {
			const r = await getCities({ data: input });
			if (!r.ok) throw new Error(r.error);
			return r.value;
		},
		staleTime: 3600_000,
		retry: false,
	});
