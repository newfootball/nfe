import type { ComponentPropsWithoutRef, ElementType } from "react";
import { cn } from "../lib/utils";

const pageWidth = {
	default: "max-w-4xl",
	content: "max-w-2xl",
	wide: "max-w-7xl",
} as const;

const pageGutter = "px-4 sm:px-6";

type PageContainerProps<T extends ElementType> = {
	as?: T;
	size?: keyof typeof pageWidth;
} & Omit<ComponentPropsWithoutRef<T>, "as">;

/** Single source for page width and side gutters; nest content, not containers. */
export function PageContainer<T extends ElementType = "div">({
	as,
	size = "default",
	className,
	...props
}: PageContainerProps<T>) {
	const Component: ElementType = as ?? "div";
	return (
		<Component
			className={cn("w-full mx-auto", pageGutter, pageWidth[size], className)}
			{...props}
		/>
	);
}
