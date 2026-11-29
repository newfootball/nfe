import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useState,
} from "react";

type Theme = "light" | "dark";
const ThemeContext = createContext({ toggle: () => {} });
// Static code only: no request values are interpolated into the document.
export const themeBootstrap = `try{var t=localStorage.getItem('theme');var d=t==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch{}`;

export function PlatformTheme({ children }: { children: ReactNode }) {
	const [theme, setTheme] = useState<Theme>("light");
	useEffect(() => {
		try {
			const stored = localStorage.getItem("theme");
			if (stored === "light" || stored === "dark") setTheme(stored);
		} catch {}
	}, []);
	useEffect(() => {
		const dark = theme === "dark";
		document.documentElement.classList.toggle("dark", dark);
		document.documentElement.style.colorScheme = dark ? "dark" : "light";
	}, [theme]);
	const toggle = () => {
		const next = document.documentElement.classList.contains("dark")
			? "light"
			: "dark";
		try {
			localStorage.setItem("theme", next);
		} catch {}
		setTheme(next);
	};
	return (
		<ThemeContext.Provider value={{ toggle }}>{children}</ThemeContext.Provider>
	);
}
export function usePlatformTheme() {
	return useContext(ThemeContext);
}
