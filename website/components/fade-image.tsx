"use client";
import { type ComponentProps, useLayoutEffect, useRef, useState } from "react";

// A third-party image that fades in once it has loaded instead of popping,
// and disappears when it cannot load. It renders visible on the server and
// without JavaScript; only an image still loading after hydration is held
// back. `frame` wraps it in a span that keeps its border and placeholder
// fill while the image itself is transparent.
export function FadeImage({
	className = "",
	frame,
	...props
}: Omit<ComponentProps<"img">, "onLoad" | "onError"> & { frame?: string }) {
	const ref = useRef<HTMLImageElement>(null);
	const [state, setState] = useState<"shown" | "pending" | "failed">("shown");
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-check when the source changes
	useLayoutEffect(() => {
		const image = ref.current;
		if (!image) return;
		// An image that failed before hydration is complete with no size.
		if (!image.complete) setState("pending");
		else setState(image.naturalWidth === 0 ? "failed" : "shown");
	}, [props.src]);
	if (state === "failed") return null;
	const image = (
		// biome-ignore lint/performance/noImgElement: third-party Open Graph images
		// biome-ignore lint/a11y/useAltText: callers pass alt with the other props
		<img
			{...props}
			ref={ref}
			data-pending={state === "pending" || undefined}
			onLoad={() => setState("shown")}
			onError={() => setState("failed")}
			className={`fade-image ${className}`}
		/>
	);
	return frame ? <span className={frame}>{image}</span> : image;
}
