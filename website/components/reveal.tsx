"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";

// Marks its child chart or diagram visible once it scrolls into view, so the
// bars grow when the reader reaches the data. Without JavaScript the bars are drawn.
export function Reveal({
	children,
	className,
	hidden,
}: {
	children: ReactNode;
	className?: string;
	/** Decorative content: hidden from assistive technology. */
	hidden?: boolean;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState<"unset" | "false" | "true">("unset");
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		// Already on screen when the page hydrates (a reload restored the
		// scroll position): it is drawn, so leave it instead of replaying it.
		const box = element.getBoundingClientRect();
		if (box.top < innerHeight && box.bottom > 0) return;
		setVisible("false");
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setVisible("true");
					observer.disconnect();
				}
			},
			{ threshold: 0.35 },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div
			ref={ref}
			className={`bars ${className ?? ""}`}
			data-visible={visible === "unset" ? undefined : visible}
			aria-hidden={hidden || undefined}
		>
			{children}
		</div>
	);
}
