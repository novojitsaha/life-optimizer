// Appearance menu: light/dark/system, plus the accent colour theme.
// Every option is a menu item, so arrow keys move through modes then colours
// and Enter picks; the current mode and colour are marked as checked.
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useTheme } from "@/components/theme-provider";
import { ACCENTS } from "@/accents";
import { cn } from "@/lib/utils";

export function ModeToggle() {
	const { theme, setTheme, accent, setAccent } = useTheme();
	const button = useRef<HTMLButtonElement>(null);
	const origin = () => {
		const r = button.current?.getBoundingClientRect();
		return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
	};
	const items = [
		{ value: "light", label: "Light", icon: Sun },
		{ value: "dark", label: "Dark", icon: Moon },
		{ value: "system", label: "System", icon: Monitor },
	] as const;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button ref={button} variant="ghost" size="icon" className="relative rounded-full">
					<Sun className="size-[1.15rem] scale-100 rotate-0 transition-all duration-500 ease-[var(--ease-spring)] dark:scale-0 dark:-rotate-90" />
					<Moon className="absolute size-[1.15rem] scale-0 rotate-90 transition-all duration-500 ease-[var(--ease-spring)] dark:scale-100 dark:rotate-0" />
					<span className="sr-only">Theme and colors</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				<DropdownMenuLabel className="text-xs text-muted-foreground">Mode</DropdownMenuLabel>
				{items.map((i) => (
					<DropdownMenuItem key={i.value} role="menuitemradio" aria-checked={theme === i.value} onClick={() => setTheme(i.value, origin())} className={theme === i.value ? "font-medium text-primary" : undefined}>
						<i.icon /> {i.label}
						{theme === i.value && <Check className="ml-auto" />}
					</DropdownMenuItem>
				))}
				<DropdownMenuSeparator />
				<DropdownMenuLabel className="text-xs text-muted-foreground">Color</DropdownMenuLabel>
				<div className="grid grid-cols-3 gap-1 p-1" role="group" aria-label="Color theme">
					{ACCENTS.map((a) => (
						<DropdownMenuItem
							key={a.id}
							role="menuitemradio"
							aria-checked={accent === a.id}
							aria-label={a.label}
							title={a.label}
							onClick={() => setAccent(a.id, origin())}
							className={cn("justify-center rounded-lg p-1.5", accent === a.id && "bg-accent")}
						>
							<span className={cn("flex size-6 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-popover", accent === a.id && "ring-2 ring-foreground/40")} style={{ background: a.swatch }}>
								{accent === a.id && <Check className="size-3.5 text-white" />}
							</span>
						</DropdownMenuItem>
					))}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
