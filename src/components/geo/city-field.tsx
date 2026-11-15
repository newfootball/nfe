import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { citiesOptions } from "../../lib/geo";
import type { Place } from "../../lib/geo-contract";
import { geoMessages } from "../../lib/geo-messages";
import type { Locale } from "../../lib/messages";
import { cn } from "../../lib/utils";
import { Icon } from "../home/icon";

export function CityField({
	locale,
	label,
	labelClassName,
	inputClassName,
	defaultPlace = null,
	defaultText = "",
	required = false,
	name = "place",
	onChange,
}: {
	locale: Locale;
	label: string;
	labelClassName?: string;
	inputClassName?: string;
	defaultPlace?: Place | null;
	defaultText?: string;
	required?: boolean;
	name?: string;
	onChange?: (place: Place | null) => void;
}) {
	const t = geoMessages[locale];
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	const [place, setPlace] = useState(defaultPlace);
	const [text, setText] = useState(defaultPlace?.label ?? defaultText);
	const [q, setQ] = useState("");
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(0);
	useEffect(() => {
		const timer = setTimeout(() => setQ(text.trim()), 300);
		return () => clearTimeout(timer);
	}, [text]);
	const searching = open && !place && q.length >= 2;
	const query = useQuery({
		...citiesOptions({ q: q.slice(0, 80), locale }),
		enabled: searching,
	});
	const options = searching ? (query.data ?? []) : [];
	const legacy = !place && !!text && text === defaultText && !open;
	useEffect(() => {
		input.current?.setCustomValidity(
			text.trim() && !place && text !== defaultText ? t.pick : "",
		);
	}, [text, place, defaultText, t.pick]);
	function select(next: Place | null) {
		setPlace(next);
		setText(next?.label ?? "");
		setOpen(false);
		onChange?.(next);
	}
	return (
		<div className="relative block space-y-1.5">
			<label htmlFor={id} className={labelClassName}>
				{label}
			</label>
			<div className="relative">
				<Icon
					name="location"
					className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<input
					ref={input}
					id={id}
					role="combobox"
					aria-expanded={open && options.length > 0}
					aria-controls={`${id}-list`}
					aria-autocomplete="list"
					aria-activedescendant={
						open && options[active] ? `${id}-${active}` : undefined
					}
					name={`${name}Text`}
					autoComplete="off"
					maxLength={80}
					required={required}
					placeholder={t.placeholder}
					value={text}
					className={cn(inputClassName, "pl-9 pr-9")}
					onChange={(e) => {
						setText(e.target.value);
						setOpen(true);
						setActive(0);
						if (place) {
							setPlace(null);
							onChange?.(null);
						}
					}}
					onFocus={() => setOpen(true)}
					onBlur={() => setTimeout(() => setOpen(false), 150)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown" || e.key === "ArrowUp") {
							e.preventDefault();
							if (!options.length) return;
							setActive(
								(i) =>
									(i + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
									options.length,
							);
						} else if (e.key === "Enter" && open && options[active]) {
							e.preventDefault();
							select(options[active]);
						} else if (e.key === "Escape") setOpen(false);
					}}
				/>
				{text && (
					<button
						type="button"
						aria-label={t.clear}
						onClick={() => {
							select(null);
							input.current?.focus();
						}}
						className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm px-1.5 text-muted-foreground hover:text-foreground"
					>
						×
					</button>
				)}
			</div>
			<input
				type="hidden"
				name={name}
				value={place ? JSON.stringify(place) : ""}
			/>
			{legacy && <p className="text-xs text-muted-foreground">{t.legacy}</p>}
			{searching && (
				<div
					id={`${id}-list`}
					role="listbox"
					className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-hair bg-background py-1 text-sm shadow-lg"
				>
					{query.isPending && (
						<div className="px-3 py-2 text-muted-foreground">{t.loading}</div>
					)}
					{query.isError && (
						<div className="px-3 py-2 text-muted-foreground">{t.error}</div>
					)}
					{query.isSuccess && !options.length && (
						<div className="px-3 py-2 text-muted-foreground">{t.empty}</div>
					)}
					{options.map((option, index) => (
						<div
							key={option.id}
							id={`${id}-${index}`}
							role="option"
							tabIndex={-1}
							aria-selected={index === active}
							onMouseDown={(e) => {
								e.preventDefault();
								select(option);
							}}
							onMouseEnter={() => setActive(index)}
							className="cursor-pointer px-3 py-2 aria-selected:bg-muted"
						>
							{option.label}
						</div>
					))}
				</div>
			)}
		</div>
	);
}
export function readCityText(form: FormData, name = "place") {
	return String(form.get(`${name}Text`) ?? "").trim();
}
export function readPlace(form: FormData, name = "place"): Place | null {
	const raw = String(form.get(name) ?? "");
	if (!raw) return null;
	try {
		return JSON.parse(raw) as Place;
	} catch {
		return null;
	}
}
