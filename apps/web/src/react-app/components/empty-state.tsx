import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon, title, description, children, className }: { icon: LucideIcon; title: string; description?: React.ReactNode; children?: React.ReactNode; className?: string }) {
	return (
		<div className={cn("animate-rise flex flex-col items-center justify-center gap-3 rounded-xl border bg-card px-6 py-12 text-center", className)}>
			<div className="relative grid h-24 w-40 place-items-center text-primary" aria-hidden>
				<svg className="absolute inset-0 size-full" viewBox="0 0 160 96" fill="none">
					<ellipse cx="80" cy="48" rx="72" ry="25" stroke="currentColor" strokeOpacity=".25" strokeDasharray="4 4" transform="rotate(-14 80 48)" />
					<circle cx="132" cy="16" r="5" fill="#efb962" />
					<circle cx="29" cy="79" r="4" fill="currentColor" opacity=".6" />
					<path d="M22 20v12m-6-6h12m108 38v8m-4-4h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".45" />
				</svg>
				<span className="animate-float relative grid size-16 place-items-center rounded-2xl border border-primary/15 bg-card shadow-lg shadow-primary/10">
					<Icon className="size-8 stroke-[1.65]" />
				</span>
			</div>
			<div>
				<p className="text-lg font-semibold tracking-tight">{title}</p>
				{description && <p className="mx-auto mt-1 max-w-sm text-sm text-pretty text-muted-foreground">{description}</p>}
			</div>
			{children}
		</div>
	);
}
