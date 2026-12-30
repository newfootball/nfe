import { avatarPhoto, initials } from "../../lib/avatar";
import { sizedImage } from "../../lib/media-contract";
import { cn } from "../../lib/utils";

export function Avatar({
	name,
	image,
	alt,
	size,
	className,
}: {
	name: string | null;
	image: string | null;
	alt: string;
	size: number;
	className?: string;
}) {
	const photo = avatarPhoto(image);
	if (photo)
		return (
			<img
				src={sizedImage(photo, 240)}
				alt={alt}
				width={size}
				height={size}
				className={cn("object-cover rounded-full", className)}
			/>
		);
	return (
		<span
			role="img"
			aria-label={alt}
			data-testid="avatar-initials"
			className={cn(
				"grid place-items-center rounded-full font-display font-normal bg-muted text-muted-foreground select-none @container",
				className,
			)}
		>
			<span aria-hidden="true" className="leading-none text-[40cqw]">
				{initials(name) || "·"}
			</span>
		</span>
	);
}
