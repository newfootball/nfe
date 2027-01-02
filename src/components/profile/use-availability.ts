import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import type { Locale } from "../../lib/messages";
import { saveAvailability } from "../../lib/profile";
import { profileMessages } from "../../lib/profile-messages";

export function useAvailability(locale: Locale) {
	const router = useRouter(),
		queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (isOpen: boolean) => {
			const r = await saveAvailability({ data: { isOpen } });
			if (!r.ok) throw new Error(profileMessages[locale].errors[r.error]);
		},
		onSuccess: () =>
			Promise.all([
				queryClient.invalidateQueries({ queryKey: ["home"] }),
				router.invalidate(),
			]),
	});
}
