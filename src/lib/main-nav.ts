export type MainNavItem = "scouting" | "explore" | "messages";

/** Accounts with scouting rights see Scouting instead of Explorer; everyone else sees Explorer. */
export function mainNavItems(scout: boolean): MainNavItem[] {
	return scout ? ["scouting", "messages"] : ["explore", "messages"];
}
