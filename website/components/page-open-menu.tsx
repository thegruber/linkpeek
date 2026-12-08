"use client";
import { buttonVariants } from "fumadocs-ui/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "fumadocs-ui/components/ui/popover";
import { ChevronDown, ExternalLink, FileText } from "lucide-react";
import { type Brand, BrandIcon } from "@/components/brand-icons";
import { httpHref } from "@/lib/shared";

// The docs page's "Open" menu. Fumadocs ships one, but it draws Anthropic's
// mark for Claude and its icons cannot be changed, so this is the same menu
// with the right marks.
export function PageOpenMenu({
	pageUrl,
	markdownUrl,
	githubUrl,
}: {
	pageUrl: string;
	markdownUrl: string;
	githubUrl: string;
}) {
	const ask = `Read ${pageUrl}, I want to ask questions about it.`;
	const items: { title: string; href: string; brand?: Brand }[] = [
		{ title: "Open in GitHub", href: githubUrl, brand: "github" },
		{ title: "View as Markdown", href: markdownUrl },
		{
			title: "Open in ChatGPT",
			href: `https://chatgpt.com/?${new URLSearchParams({ prompt: ask, hints: "search" })}`,
			brand: "chatgpt",
		},
		{
			title: "Open in Claude",
			href: `https://claude.ai/new?${new URLSearchParams({ q: ask })}`,
			brand: "claude",
		},
		{
			title: "Open in Cursor",
			href: `https://cursor.com/link/prompt?${new URLSearchParams({ text: ask })}`,
			brand: "cursor",
		},
	];
	return (
		<Popover>
			<PopoverTrigger
				className={`${buttonVariants({ variant: "secondary", size: "sm" })} gap-2 data-[state=open]:bg-fd-accent data-[state=open]:text-fd-accent-foreground`}
			>
				Open
				<ChevronDown className="size-3.5 text-fd-muted-foreground" />
			</PopoverTrigger>
			<PopoverContent className="flex flex-col">
				{items.map((item) => (
					<a
						key={item.href}
						href={httpHref(item.href)}
						rel="noreferrer noopener"
						target="_blank"
						className="inline-flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-fd-accent hover:text-fd-accent-foreground"
					>
						{item.brand ? (
							<BrandIcon brand={item.brand} className="size-4" />
						) : (
							<FileText className="size-4" />
						)}
						{item.title}
						<ExternalLink className="ms-auto size-3.5 text-fd-muted-foreground" />
					</a>
				))}
			</PopoverContent>
		</Popover>
	);
}
