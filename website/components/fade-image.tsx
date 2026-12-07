"use client";
import { type ComponentProps, useEffect, useRef, useState } from "react";

// A third-party image that fades in once it has loaded instead of popping.
// It renders visible on the server and without JavaScript; only an image
// still loading after hydration is held back.
export function FadeImage({
	className = "",
	...props
}: Omit<ComponentProps<"img">, "onLoad" | "onError">) {
	const ref = useRef<HTMLImageElement>(null);
	const [pending, setPending] = useState(false);
	useEffect(() => {
		if (ref.current && !ref.current.complete) setPending(true);
	}, []);
	return (
		// biome-ignore lint/performance/noImgElement: third-party Open Graph images
		// biome-ignore lint/a11y/useAltText: callers pass alt with the other props
		<img
			{...props}
			ref={ref}
			data-pending={pending || undefined}
			onLoad={() => setPending(false)}
			onError={(event) => {
				event.currentTarget.hidden = true;
			}}
			className={`fade-image ${className}`}
		/>
	);
}
