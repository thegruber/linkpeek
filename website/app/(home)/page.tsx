import type { Metadata } from "next";
import Link from "next/link";
import type React from "react";
import { AgentPromptBlock } from "@/components/agent-prompt-block";
import { BenchmarkChart } from "@/components/benchmarks";
import { Dither } from "@/components/dither";
import { Downloads } from "@/components/downloads";
import { HeroDemo } from "@/components/hero-demo";
import { InstallCommand } from "@/components/install-command";
import { Logo } from "@/components/logo";
import { RollingFigure } from "@/components/motion-text";
import { Reveal } from "@/components/reveal";
import { StreamDiagram } from "@/components/stream-diagram";
import { chart, SELF, smallRange, tiles } from "@/lib/benchmarks";
import {
	appName,
	author,
	home,
	npmUrl,
	ogImagePath,
	openGraphDefaults,
	repository,
	siteUrl,
} from "@/lib/shared";
import { capturedLabel, showcase } from "@/lib/showcase";
import { packageVersion } from "@/lib/version";

const image = {
	url: `${siteUrl}${ogImagePath([]).slice(1)}`,
	width: 1200,
	height: 630,
	alt: "linkpeek: fast, safe link previews for TypeScript",
};

export const metadata: Metadata = {
	robots: { "max-image-preview": "large" },
	alternates: {
		canonical: siteUrl,
		types: { "text/markdown": `${siteUrl}index.md` },
	},
	openGraph: {
		...openGraphDefaults,
		type: "website",
		url: siteUrl,
		title: `${home.title} · ${appName}`,
		description: home.description,
		images: [image],
	},
	twitter: {
		card: "summary_large_image",
		title: `${home.title} · ${appName}`,
		description: home.description,
		images: [image],
	},
};

const safety = [
	"Every redirect is checked before linkpeek follows it.",
	"URLs that point at private, loopback or cloud-metadata IPs, like 169.254.169.254, are refused by default.",
	"On Node.js, linkpeek connects only to the DNS answer it checked, so a hostname can't switch to a private address in between.",
	"It stops after 30 kB, or 1 MB if the title comes late, so a huge response can't exhaust memory.",
	"Credential headers are refused, and custom headers are dropped on cross-origin redirects.",
];

const runtimes = [
	["Node.js", "/integrations/node-express/"],
	["Next.js", "/integrations/nextjs/"],
	["Cloudflare Workers", "/integrations/cloudflare-workers/"],
	["Bun and Deno", "/quick-start/#install"],
	["React card", "/integrations/react/"],
	["AI agents and link checks", "/integrations/ai-agents/"],
];

// How a preview is read, in the order it happens.
const reading = [
	"It requests the page and parses the response while it streams in.",
	"It collects the title, description, image and favicon tags.",
	"At the end of the head, or after 30 kB with a title, it cancels the download.",
];

// What checkLinks() answers for each link. The ones marked `fails` make
// `npx linkpeek check` exit with 1.
const verdicts: { status: string; text: string; fails?: boolean }[] = [
	{ status: "cited", text: "It is in your sources. No request is made." },
	{
		status: "reachable",
		text: "Fetched, and nothing says the page is missing.",
	},
	{
		status: "soft-404",
		text: "Answers 200, but the title says not found or it redirects to the homepage.",
		fails: true,
	},
	{
		status: "dead",
		text: "404, 410, or the host does not exist.",
		fails: true,
	},
	{
		status: "blocked",
		text: "Refused: a private address, an invalid URL, or a URL shaped like a leaked secret.",
		fails: true,
	},
	{
		status: "unverifiable",
		text: "403, 429, 5xx, a timeout or an app shell. Not called dead.",
	},
];

const checkExample = `import { checkLinks, rewriteLinks } from "linkpeek/links";

const { links } = await checkLinks(answer, {
  sources: retrievedUrls, // cited: no request
});

for (const link of links) {
  console.log(link.status, link.url);
}

// Bad links become plain text
const safe = rewriteLinks(answer, links, {
  statuses: ["dead", "soft-404", "blocked"],
});`;

const comparisons = [
	["linkpeek vs link-preview-js", "/guides/link-preview-js-alternative/"],
	["linkpeek vs open-graph-scraper", "/guides/open-graph-scraper-alternative/"],
	["linkpeek vs unfurl.js", "/guides/unfurl-js-alternative/"],
	["Open Graph parser", "/guides/open-graph-parser/"],
	["Get the image from a URL", "/guides/get-og-image-from-url/"],
	[
		"All preview libraries compared",
		"/guides/link-preview-library-comparison/",
	],
];

export default async function HomePage() {
	const cards = await showcase();
	const largest = cards.reduce<(typeof cards)[number] | undefined>(
		(best, card) =>
			!card.truncated && (!best || card.pageBytes > best.pageBytes)
				? card
				: best,
		undefined,
	);
	// Said next to the large-page chart: who leads on small pages.
	const [smallLeader, ...smallRest] = chart("small").rows;
	const smallSelf = smallRest.find((row) => row.name === SELF);
	return (
		<main className="w-full">
			<script
				type="application/ld+json"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: escaped JSON-LD
				dangerouslySetInnerHTML={{
					__html: JSON.stringify(softwareSchema()).replaceAll("<", "\\u003c"),
				}}
			/>

			{/* First screen: the statement, the product, the art, the pitch, the install. */}
			<section className="grid border-ink border-b lg:min-h-[calc(100svh-3.5rem)] lg:grid-cols-4 lg:grid-rows-[1fr_auto_auto] xl:grid-rows-[minmax(0,1.55fr)_minmax(0,1fr)]">
				<div className="flex flex-col justify-between gap-10 border-ink border-b px-5 pt-10 pb-8 sm:px-8 lg:col-span-2 lg:border-r">
					<p className="font-mono text-[0.72rem] uppercase tracking-[0.06em]">
						TypeScript link previews · link checks for LLM output
					</p>
					<div className="grid gap-6">
						<h1 className="isolate max-w-[12ch] text-balance font-normal text-[clamp(3rem,6.2vw,6.25rem)] leading-[0.92] tracking-[-0.05em]">
							Turn any URL into{" "}
							<span className="whitespace-nowrap">
								a <span className="highlight">link preview</span>.
							</span>
						</h1>
						<p className="max-w-[46ch] text-[1.05rem] text-fd-muted-foreground leading-snug">
							linkpeek reads the title, description, image and favicon from a
							page's Open Graph, Twitter Card and JSON-LD tags. It refuses
							private IPs by default, and it also checks the links in AI output
							and Markdown.
						</p>
					</div>
				</div>
				<HeroDemo
					examples={cards}
					capturedLabel={capturedLabel}
					className="border-ink border-b lg:col-span-2"
					codeClassName="border-ink border-b lg:col-span-2 lg:row-span-2 lg:border-r lg:border-b-0 xl:row-span-1"
				/>
				<div className="flex flex-col justify-between gap-8 bg-ink px-5 py-7 text-white sm:px-8 lg:col-span-2 xl:col-span-1 xl:border-ink xl:border-r">
					<p className="text-[1.35rem] leading-[1.2] tracking-[-0.02em]">
						No dependencies and no headless browser. Runs on Node.js, Bun, Deno
						and the edge, or from a terminal:{" "}
						<code>npx linkpeek &lt;url&gt;</code>.
					</p>
					<Link
						href="/quick-start/"
						className="group flex items-center justify-between font-mono text-[0.72rem] uppercase tracking-[0.06em] transition-colors hover:text-mark"
					>
						Read the quick start
						<ArrowIcon />
					</Link>
				</div>
				<div className="flex flex-col justify-between gap-8 bg-block px-5 py-7 sm:px-8 lg:col-span-2 xl:col-span-1">
					<div className="grid min-w-0 grid-cols-1 gap-3">
						<p className="text-[1.35rem] leading-[1.2] tracking-[-0.02em]">
							Install
						</p>
						<InstallCommand tone="block" />
					</div>
					<p className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.72rem]">
						<span>v{packageVersion}</span>
						<span>Node 22.12+</span>
						<span>MIT</span>
						<span>types included</span>
						<span className="xl:hidden">
							<Downloads />
						</span>
					</p>
				</div>
			</section>

			{/* Measured figures as tiles, each with its comparison drawn to scale:
			    orange is linkpeek, grey what it is measured against. */}
			<section
				aria-label="Measured results"
				className="grid grid-cols-2 border-ink border-b lg:grid-cols-4"
			>
				{tiles().map((tile, index) => {
					const max = Math.max(...tile.bars.map((bar) => bar.value));
					return (
						<Link
							key={tile.label}
							href={tile.href}
							className={`cell group flex min-h-48 flex-col justify-between gap-6 border-ink px-5 py-6 sm:min-h-60 sm:px-8 ${index % 2 === 0 ? "border-r" : "lg:border-r"} ${index === 3 ? "lg:border-r-0" : ""} ${index < 2 ? "border-b lg:border-b-0" : ""}`}
						>
							<span className="grid gap-3">
								<RollingFigure
									value={tile.figure}
									decimals={tile.decimals}
									suffix={tile.suffix}
									className="figures block font-normal text-[clamp(3rem,5vw,5rem)] leading-none tracking-[-0.05em]"
								/>
								<span className="text-sm leading-snug">{tile.label}</span>
							</span>
							<Reveal className="grid gap-2" hidden>
								{tile.bars.map((bar, row) => (
									<span key={bar.name} className="grid gap-1">
										<span className="flex justify-between gap-3 font-mono text-[0.68rem] text-fd-muted-foreground">
											<span className="truncate">{bar.name}</span>
											<span className="figures shrink-0">{bar.label}</span>
										</span>
										<span className="block h-1.5 bg-fd-muted">
											<span
												className={`bar block h-full ${row === 0 ? "bg-mark" : "bg-shape"}`}
												style={
													{
														"--i": row,
														width: `${Math.max(1.5, (bar.value / max) * 100)}%`,
													} as React.CSSProperties
												}
											/>
										</span>
									</span>
								))}
							</Reveal>
						</Link>
					);
				})}
			</section>

			{/* Why it is fast. */}
			<section className="grid border-ink border-b lg:grid-cols-4">
				<div className="flex flex-col justify-between gap-6 bg-ink px-5 py-10 text-white sm:px-8 lg:col-span-1 lg:py-12">
					<h2 className="font-normal text-[clamp(2.25rem,3.6vw,3.5rem)] uppercase leading-[0.92] tracking-[-0.04em]">
						Reads the head. Skips the rest.
					</h2>
					<div className="grid gap-5">
						<p className="text-sm text-white/75 leading-relaxed">
							Most pages keep their preview tags in the{" "}
							<code>&lt;head&gt;</code>, so that is all linkpeek needs.
						</p>
						<ol className="grid text-sm leading-snug">
							{reading.map((step, index) => (
								<li
									key={step}
									className="grid grid-cols-[2rem_1fr] gap-2 border-white/25 border-t py-3"
								>
									<span className="font-mono text-[0.72rem] text-mark leading-[1.6]">
										0{index + 1}
									</span>
									{step}
								</li>
							))}
						</ol>
					</div>
				</div>
				<div className="grid min-w-0 gap-6 px-5 py-10 sm:px-8 lg:col-span-3 lg:py-12">
					{largest && <StreamDiagram page={largest} />}
					<div className="grid gap-3 [&_.bars]:my-0">
						<BenchmarkChart kind="large" />
						<p className="font-mono text-fd-muted-foreground text-xs leading-relaxed">
							{smallSelf &&
								`On small pages (${smallRange}) ${smallLeader.name} is faster (${smallLeader.label} against ${smallSelf.label}). `}
							<Link href="/benchmarks/" className="u-line text-fd-foreground">
								All results and the method
							</Link>
						</p>
					</div>
				</div>
			</section>

			{/* The second job: checking links a model wrote, or the ones in docs. */}
			<section className="grid border-ink border-b lg:grid-cols-4">
				<div className="flex flex-col gap-6 bg-block px-5 py-10 sm:px-8 lg:col-span-1 lg:border-ink lg:border-r lg:py-12">
					<p className="font-mono text-[0.72rem] uppercase tracking-[0.06em]">
						For AI products and docs
					</p>
					<h2 className="font-normal text-[clamp(2.25rem,3.6vw,3.5rem)] uppercase leading-[0.92] tracking-[-0.04em]">
						Check the links your model writes.
					</h2>
					<p className="text-sm leading-relaxed">
						Models invent URLs on real domains, and a prompt injection can hide
						a secret in a query string. <code>linkpeek/links</code> says which
						links came from your sources, which really exist and which it
						refused to fetch. It works on a finished answer or a live token
						stream. Two opt-in lookups help spot invented pages and domains
						registered in the last 90 days.
					</p>
					<Link
						href="/integrations/ai-agents/#verify-links"
						className="group mt-auto flex items-center justify-between font-mono text-[0.72rem] uppercase tracking-[0.06em]"
					>
						<span className="u-line">Link checks for AI output</span>
						<ArrowIcon />
					</Link>
				</div>
				<div className="grid min-w-0 lg:col-span-3 lg:grid-cols-2">
					<div className="grid min-w-0 grid-rows-[auto_1fr] border-ink border-b lg:border-r">
						<p className="border-ink border-b px-5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.06em] sm:px-8">
							answer.ts
						</p>
						<pre className="m-0 overflow-x-auto bg-fd-card px-5 py-6 font-mono text-[0.74rem] leading-[1.7] sm:px-8 sm:text-[0.8rem]">
							<code>{tint(checkExample)}</code>
						</pre>
					</div>
					<div className="grid min-w-0 grid-rows-[auto_1fr] border-ink border-b">
						<p className="flex justify-between gap-4 border-ink border-b px-5 py-2.5 font-mono text-[0.72rem] uppercase tracking-[0.06em] sm:px-8">
							<span>One verdict per link</span>
							<span className="flex items-center gap-2 text-fd-muted-foreground normal-case tracking-normal">
								<span aria-hidden="true" className="size-2 bg-mark" />
								fails <code>linkpeek check</code>
							</span>
						</p>
						<dl className="grid lg:auto-rows-fr">
							{verdicts.map((verdict) => (
								<div
									key={verdict.status}
									className="grid grid-cols-[7.5rem_1fr] items-center gap-4 border-rule border-b px-5 py-3 last:border-b-0 sm:px-8"
								>
									<dt className="font-mono text-[0.78rem]">
										<span
											className={
												verdict.fails ? "bg-mark px-1 text-mark-ink" : ""
											}
										>
											{verdict.status}
										</span>
									</dt>
									<dd className="text-fd-muted-foreground text-sm leading-snug">
										{verdict.text}
									</dd>
								</div>
							))}
						</dl>
					</div>
					<div className="grid min-w-0 gap-3 px-5 py-6 sm:px-8 lg:col-span-2 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-8">
						<p className="max-w-[40ch] text-sm leading-snug">
							The same check from a terminal or CI, for the links in your README
							and docs.
						</p>
						<InstallCommand
							command="npx linkpeek check README.md docs/*.md"
							tone="block"
							label="Copy link check command"
						/>
					</div>
				</div>
			</section>

			{/* For coding agents: the whole integration as one task. */}
			<section className="grid border-ink border-b lg:grid-cols-4">
				<div className="flex flex-col justify-between gap-6 px-5 pt-10 pb-6 sm:px-8 lg:border-ink lg:border-r lg:py-12">
					<h2 className="font-normal text-[clamp(2.25rem,3.6vw,3.5rem)] uppercase leading-[0.92] tracking-[-0.04em]">
						Let your agent add it.
					</h2>
					<p className="max-w-[34ch] text-fd-muted-foreground text-sm leading-relaxed">
						Paste one task into Claude Code, Cursor, Codex or Copilot and it
						installs linkpeek, adds a server endpoint and a card component, and
						sets up caching and the safety rules. Or install the skill, so your
						agent knows linkpeek in every project. Agents can also read{" "}
						<a href="prompt.md" className="u-line">
							prompt.md
						</a>
						,{" "}
						<a href="llms.txt" className="u-line">
							llms.txt
						</a>{" "}
						and{" "}
						<a
							href={`${repository}/blob/main/skills/linkpeek/SKILL.md`}
							className="u-line"
						>
							SKILL.md
						</a>
						.
					</p>
				</div>
				<div className="grid min-w-0 gap-4 px-5 pb-10 sm:px-8 lg:col-span-3 lg:py-12">
					<AgentPromptBlock />
					<InstallCommand
						command="npx skills add thegruber/linkpeek --skill linkpeek"
						tone="block"
						label="Copy skill install command"
					/>
				</div>
			</section>

			{/* Short lists. */}
			<section className="grid border-ink border-b lg:grid-cols-3">
				<div className="border-ink border-b px-5 py-10 sm:px-8 lg:border-r lg:border-b-0">
					<h2 className="font-mono text-[0.72rem] uppercase tracking-[0.06em]">
						Safe by default
					</h2>
					<ul className="mt-5 grid gap-3 text-[0.95rem] leading-snug">
						{safety.map((line) => (
							<li key={line} className="border-ink border-t pt-3">
								{line}
							</li>
						))}
					</ul>
					<Link
						href="/security/"
						className="group mt-6 flex items-center justify-between border-ink border-t pt-3 text-[0.95rem]"
					>
						<span className="u-line">Security model and limits</span>
						<ArrowIcon />
					</Link>
				</div>
				<div className="border-ink border-b px-5 py-10 sm:px-8 lg:border-r lg:border-b-0">
					<h2 className="font-mono text-[0.72rem] uppercase tracking-[0.06em]">
						Runtimes and integrations
					</h2>
					<ul className="-mx-3 mt-5 grid">
						{runtimes.map(([name, href]) => (
							<li key={name} className="border-ink border-t">
								<Link
									href={href}
									className="cell group flex min-h-11 items-center justify-between px-3 text-[0.95rem]"
								>
									{name}
									<ArrowIcon />
								</Link>
							</li>
						))}
					</ul>
				</div>
				<div className="px-5 py-10 sm:px-8">
					<h2 className="font-mono text-[0.72rem] uppercase tracking-[0.06em]">
						Comparisons and guides
					</h2>
					<ul className="-mx-3 mt-5 grid">
						{comparisons.map(([label, href]) => (
							<li key={label} className="border-ink border-t">
								<Link
									href={href}
									className="cell group flex min-h-11 items-center justify-between px-3 text-[0.95rem]"
								>
									{label}
									<ArrowIcon />
								</Link>
							</li>
						))}
					</ul>
				</div>
			</section>

			{/* Close: the dither band with the next step on top. */}
			<section className="relative grid min-h-[26rem] border-ink border-b lg:grid-cols-4">
				<div className="relative min-h-56 lg:col-span-2">
					<Dither
						className="absolute inset-0"
						place={{ x: 0.62, width: 0.5 }}
						tone={-0.05}
					/>
				</div>
				<div className="flex flex-col justify-between gap-8 bg-ink px-5 py-10 text-white sm:px-8 lg:col-span-2 lg:py-12">
					<h2 className="font-normal text-[clamp(2.25rem,4vw,4rem)] uppercase leading-[0.92] tracking-[-0.045em]">
						Add link previews to your app.
					</h2>
					<div className="grid gap-3">
						<InstallCommand tone="dark" />
						<Link
							href="/quick-start/"
							className="press group flex min-h-12 items-center justify-between bg-white px-4 font-mono text-[0.72rem] text-ink uppercase tracking-[0.06em] transition-[background-color,transform] hover:bg-mark"
						>
							Read the quick start
							<ArrowIcon />
						</Link>
					</div>
				</div>
			</section>

			<footer className="grid text-sm lg:grid-cols-4">
				<div className="flex items-start gap-3 border-ink border-b px-5 py-6 sm:px-8 lg:border-r lg:border-b-0">
					<Logo />
				</div>
				<nav
					aria-label="Documentation"
					className="grid content-start border-ink border-b px-5 py-6 sm:px-8 lg:border-r lg:border-b-0"
				>
					<Link
						href="/quick-start/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Quick start
					</Link>
					<Link href="/api/" className="u-line w-fit py-1.5 [--line-y:3px]">
						API reference
					</Link>
					<Link
						href="/integrations/ai-agents/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						AI agents and link checks
					</Link>
					<Link
						href="/benchmarks/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Benchmarks
					</Link>
					<Link
						href="/guides/troubleshooting/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Troubleshooting
					</Link>
					<Link
						href="/guides/link-preview-library-comparison/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Compare libraries
					</Link>
					<Link
						href="/security/"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Security
					</Link>
				</nav>
				<nav
					aria-label="Resources"
					className="grid content-start border-ink border-b px-5 py-6 sm:px-8 lg:border-r lg:border-b-0"
				>
					<a href={npmUrl} className="u-line w-fit py-1.5 [--line-y:3px]">
						npm
					</a>
					<a href={repository} className="u-line w-fit py-1.5 [--line-y:3px]">
						GitHub
					</a>
					<a
						href={`${repository}/releases`}
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						Releases
					</a>
					<a
						href="https://jsr.io/@thegruber/linkpeek"
						className="u-line w-fit py-1.5 [--line-y:3px]"
					>
						JSR
					</a>
					<a href="llms.txt" className="u-line w-fit py-1.5 [--line-y:3px]">
						llms.txt
					</a>
					<a href="prompt.md" className="u-line w-fit py-1.5 [--line-y:3px]">
						prompt.md
					</a>
				</nav>
				<div className="grid content-start gap-2 px-5 py-6 font-mono text-fd-muted-foreground text-xs sm:px-8">
					<span>v{packageVersion} · MIT</span>
					<span>{author}</span>
				</div>
			</footer>
		</main>
	);
}

// Mutes keywords and comments, like the hero's code cell.
function tint(code: string) {
	return code
		.split(/(\/\/.*|\b(?:import|from|const|await|for|of)\b)/)
		.map((part, index) =>
			index % 2 ? (
				// biome-ignore lint/suspicious/noArrayIndexKey: static split of a constant
				<span key={index} className="text-fd-muted-foreground">
					{part}
				</span>
			) : (
				part
			),
		);
}

function ArrowIcon() {
	return (
		<svg
			viewBox="0 0 16 16"
			aria-hidden="true"
			className="cell-arrow size-4 shrink-0"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
		>
			<path d="M3 8h10M9 4l4 4-4 4" />
		</svg>
	);
}

function softwareSchema() {
	return {
		"@context": "https://schema.org",
		"@graph": [
			{
				"@type": "WebSite",
				"@id": `${siteUrl}#website`,
				url: siteUrl,
				name: appName,
				description: home.description,
				publisher: { "@type": "Person", name: author },
			},
			softwareNode(),
		],
	};
}

function softwareNode() {
	return {
		"@type": "SoftwareSourceCode",
		"@id": `${siteUrl}#software`,
		name: appName,
		description: home.description,
		url: siteUrl,
		version: packageVersion,
		author: { "@type": "Person", name: author },
		codeRepository: repository,
		codeSampleType: "full",
		license: "https://opensource.org/license/mit",
		programmingLanguage: "TypeScript",
		runtimePlatform: ["Node.js", "Bun", "Deno", "Edge runtimes"],
		sameAs: [npmUrl, repository],
	};
}
