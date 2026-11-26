export type MainNavItem = "scouting" | "explore" | "messages";

/** Recruiters, clubs and admins land on Scouting first, on desktop and mobile alike. */
export function mainNavItems(scout: boolean): MainNavItem[] {
	return scout ? ["scouting", "explore", "messages"] : ["explore", "messages"];
}
