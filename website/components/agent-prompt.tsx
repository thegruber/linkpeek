"use client";
import { Check, Copy } from "lucide-react";
import { useRef, useState } from "react";
import { BrandIcon } from "@/components/brand-icons";

const OPEN_IN = [
	["Claude", "https://claude.ai/new?q=", "claude"],
	["ChatGPT", "https://chatgpt.com/?q=", "chatgpt"],
] as const;

// The ready-made task for coding agents: readable here, one click to copy,
// or opened straight in an assistant with the prompt filled in.
export function AgentPrompt({
	prompt,
	promptUrl,
	className = "",
}: {
	prompt: string;
	promptUrl: string;
	className?: string;
}) {
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const ask = `Read ${promptUrl} and help me add link previews to my app with linkpeek.`;
	return (
		<div className={`not-prose grid border border-ink ${className}`}>
			<div className="flex flex-wrap items-stretch justify-between border-ink border-b">
				<p className="flex items-center px-4 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.06em]">
					Prompt for your coding agent
				</p>
				<div className="flex w-full border-ink border-t xl:w-auto xl:border-t-0">
					{OPEN_IN.map(([name, base, mark], index) => (
						<a
							key={name}
							href={`${base}${encodeURIComponent(ask)}`}
							target="_blank"
							rel="noopener noreferrer"
							className={`cell flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap border-ink px-4 font-mono text-[0.72rem] uppercase tracking-[0.06em] xl:flex-none xl:border-l ${index ? "border-l" : ""}`}
						>
							<BrandIcon brand={mark} className="size-3.5 shrink-0" />
							<span>
								<span className="hidden sm:inline">Open in&nbsp;</span>
								{name}
							</span>
						</a>
					))}
					<button
						type="button"
						onClick={async () => {
							try {
								await navigator.clipboard.writeText(prompt);
								setCopied(true);
								clearTimeout(timer.current);
								timer.current = setTimeout(() => setCopied(false), 1600);
							} catch {
								setCopied(false);
							}
						}}
						aria-label={copied ? "Prompt copied" : "Copy prompt"}
						className="press grid min-h-11 min-w-[7.5rem] flex-1 place-items-center bg-ink px-4 xl:flex-none font-mono text-[0.72rem] text-white uppercase tracking-[0.06em] transition-[background-color,color,transform] hover:bg-mark hover:text-ink"
					>
						<span
							aria-hidden="true"
							className={`col-start-1 row-start-1 inline-flex items-center gap-2 whitespace-nowrap transition-[opacity,filter,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${copied ? "opacity-0 blur-[2px]" : "opacity-100"}`}
						>
							<Copy className="size-3.5" strokeWidth={1.75} />
							<span>
								Copy<span className="hidden sm:inline">&nbsp;prompt</span>
							</span>
						</span>
						<span
							aria-hidden="true"
							className={`col-start-1 row-start-1 inline-flex items-center gap-2 whitespace-nowrap transition-[opacity,filter,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${copied ? "opacity-100" : "opacity-0 blur-[2px]"}`}
						>
							<Check className="size-3.5" strokeWidth={1.75} />
							Copied
						</span>
					</button>
				</div>
			</div>
			<pre className="m-0 max-h-[22rem] overflow-auto whitespace-pre-wrap bg-fd-card p-4 pb-10 font-mono text-[0.78rem] leading-relaxed [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)] [overflow-wrap:anywhere]">
				{prompt}
			</pre>
		</div>
	);
}
