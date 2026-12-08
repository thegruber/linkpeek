import { PeekingEyes } from "@/components/gaze";
import { Reveal } from "@/components/reveal";
import type { ShowcaseCard } from "@/lib/showcase";

// One real page from the build, drawn to scale twice: what a parser that
// loads the whole document takes in, and the part linkpeek reads before it
// cancels the download at </head>.
export function StreamDiagram({ page }: { page: ShowcaseCard }) {
	const share = page.readBytes / page.pageBytes;
	const width = `${Math.max(1.5, share * 100).toFixed(2)}%`;
	const body = page.pageBytes - page.readBytes;
	return (
		<Reveal>
			<figure className="m-0 border border-ink bg-fd-background">
				<figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-rule border-b px-5 py-4">
					<strong className="font-medium tracking-tight">
						{page.host}, fetched when this site was built
					</strong>
					<span className="font-mono text-fd-muted-foreground text-xs">
						{kb(page.pageBytes)} of HTML, drawn to scale
					</span>
				</figcaption>
				<div className="grid gap-2 px-5 pt-5 pb-6 font-mono text-xs">
					<p className="flex flex-wrap justify-between gap-x-6 gap-y-1">
						<span>A parser that loads the whole page</span>
						<span className="text-fd-muted-foreground">
							{kb(page.pageBytes)} downloaded and parsed
						</span>
					</p>
					<div className="h-8 bg-fd-muted">
						<div className="bar h-full bg-bar" aria-hidden="true" />
					</div>
					<p className="mt-6 flex min-h-8 items-end justify-end">linkpeek</p>
					<div className="relative h-8">
						<div
							aria-hidden="true"
							className="stream-body halftone absolute inset-0 text-fd-muted-foreground [--dot:1.6px] [--pitch:8px]"
						/>
						<div
							className="bar absolute inset-y-0 left-0 bg-mark"
							style={{ width }}
							aria-hidden="true"
						/>
						<div
							className="stream-cut absolute inset-y-[-8px] w-0.5 bg-fd-foreground"
							style={{ left: width }}
							aria-hidden="true"
						/>
						{/* Centred on the cut, but never past the figure's left edge. */}
						<div
							className="eyes-clip absolute bottom-full w-14 -translate-x-1/2 translate-y-[1px]"
							style={{ left: `max(${width}, 1.75rem)` }}
						>
							<PeekingEyes
								outline="var(--color-ink)"
								className="eyes-rise block w-full"
							/>
						</div>
					</div>
					<div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
						<p>
							<span className="bg-mark px-1 text-mark-ink">
								&lt;head&gt; {kb(page.readBytes)}
							</span>
							<span className="text-fd-muted-foreground">
								{" "}
								read, then the download is cancelled
							</span>
						</p>
						<p className="text-fd-muted-foreground sm:text-right">
							body {kb(body)}: never read or parsed
						</p>
					</div>
				</div>
			</figure>
		</Reveal>
	);
}

function kb(bytes: number): string {
	return bytes < 100_000
		? `${(bytes / 1000).toFixed(1)} kB`
		: `${Math.round(bytes / 1000)} kB`;
}
