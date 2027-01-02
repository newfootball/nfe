const PATHS = {
	ball: [
		"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
		"m12 7.5 4 2.9-1.5 4.7h-5L8 10.4z",
		"M12 3v4.5M16 10.4l4.4-1.6M14.5 15.1l2.7 3.9M9.5 15.1l-2.7 3.9M8 10.4 3.6 8.8",
	],
	heart: [
		"M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z",
	],
	comment: [
		"M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l.9-4.4A8.5 8.5 0 1 1 20.5 12z",
	],
	save: ["M6.5 3.5h11v17l-5.5-3.8-5.5 3.8z"],
	plus: ["M12 5v14M5 12h14"],
	pin: ["M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5zM12 13v7.5"],
	arrow: ["M5 12h14M13 6l6 6-6 6"],
	home: ["M4 10.5 12 4l8 6.5V20h-5v-6h-6v6H4z"],
	search: ["M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z", "m15.5 15.5 5 5"],
	user: ["M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M4.5 20.5a7.5 7.5 0 0 1 15 0"],
	share: ["M14 4.5h5.5V10", "M19.5 4.5 11 13", "M18 14v5.5H4.5V6H10"],
	info: [
		"M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z",
		"M12 11v5.5M12 7.8v.4",
	],
	bell: [
		"M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9",
		"M10 19a2 2 0 0 0 4 0",
	],
	check: ["m5 12.5 4.5 4.5L19 7.5"],
	close: ["M6 6l12 12M18 6 6 18"],
	shield: ["M12 3.5 19 6v5.5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z"],
	flag: ["M5.5 20.5v-16M5.5 4.5h11l-2 4 2 4h-11"],
	location: [
		"M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z",
		"M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
	],
	edit: ["M4.5 19.5h4l10-10-4-4-10 10z", "m13 7 4 4"],
	trash: [
		"M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13",
		"M10.5 11v5.5M13.5 11v5.5",
	],
	video: ["M3.5 6.5h12v11h-12z", "m15.5 10.5 5-3v9l-5-3"],
	image: [
		"M4 5h16v14H4z",
		"m4 16 4.5-4.5 4 4 2.5-2.5 5 5",
		"M15.5 8a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z",
	],
	boot: [
		"M5 4.5h5v6.5l5.5 2.2a3.5 3.5 0 0 1 2.2 3.3v1.5H5z",
		"M5 17.5h12.7M7.5 20h.01M11 20h.01M14.5 20h.01",
	],
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({
	name,
	className = "size-5",
	strokeWidth = 1.25,
}: {
	name: IconName;
	className?: string;
	strokeWidth?: number;
}) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			className={`shrink-0 icon ${className}`}
			style={{ strokeWidth }}
		>
			{PATHS[name].map((d) => (
				<path key={d} d={d} />
			))}
		</svg>
	);
}
