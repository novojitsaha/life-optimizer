// Command palette (Ctrl/Cmd+K): jump to any page or merchant, start a chat,
// or switch theme without reaching for the mouse.
import { AlertTriangle, FileUp, MessageSquarePlus, Monitor, Moon, Search, Store, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { NAV } from "@/components/app-sidebar";
import { useTheme } from "@/components/theme-provider";
import { listMerchants } from "@/api";
import { merchantHref, navigate } from "@/router";
import type { MerchantSummary } from "@life-optimizer/shared/api";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function CommandMenu() {
	const [open, setOpen] = useState(false);
	const [merchants, setMerchants] = useState<MerchantSummary[]>([]);
	const { setTheme } = useTheme();
	const trigger = useRef<HTMLButtonElement>(null);
	const previousFocus = useRef<HTMLElement | null>(null);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
				e.preventDefault();
				if (!open && document.activeElement instanceof HTMLElement) previousFocus.current = document.activeElement;
				setOpen(!open);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	// Merchants are fetched when the palette opens, so they are always current.
	useEffect(() => {
		if (open) listMerchants().then(setMerchants, () => setMerchants([]));
	}, [open]);

	const run = (fn: () => void) => () => {
		setOpen(false);
		fn();
	};

	return (
		<>
			<button
				type="button"
				ref={trigger}
				aria-haspopup="dialog"
				aria-expanded={open}
				onClick={() => {
					previousFocus.current = trigger.current;
					setOpen(true);
				}}
				className="group flex h-9 items-center gap-2 rounded-[10px] border bg-card/50 px-3 text-sm text-muted-foreground transition-all hover:border-ring/50 hover:bg-background hover:text-foreground sm:w-56 lg:w-80"
				aria-label="Search and jump to"
			>
				<Search className="size-4 transition-transform group-hover:scale-110" />
				<span className="hidden sm:inline">Search or jump to…</span>
				<kbd className="ml-auto hidden rounded-md border bg-card px-1.5 font-sans text-[11px] font-medium sm:inline">{isMac ? "⌘ K" : "Ctrl K"}</kbd>
			</button>
			<CommandDialog
				open={open}
				onOpenChange={setOpen}
				title="Search"
				description="Jump to a page or a merchant, or run an action."
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					const el = previousFocus.current;
					(el?.isConnected && el !== document.body ? el : trigger.current)?.focus({ preventScroll: true });
				}}
			>
				<Command>
					<CommandInput aria-label="Search pages, merchants, actions" placeholder="Search pages, merchants, actions…" />
					<CommandList className="max-h-[min(50svh,24rem)]">
						<CommandEmpty><p aria-live="polite">Nothing found.</p></CommandEmpty>
						<CommandGroup heading="Go to">
							{NAV.map((n) => (
								<CommandItem key={n.path} value={`go ${n.title} ${n.label ?? ""}`} onSelect={run(() => navigate(n.path))}>
									<n.icon /> {n.title}
								</CommandItem>
							))}
						</CommandGroup>
						<CommandSeparator />
						<CommandGroup heading="Actions">
							<CommandItem value="new chat ask question" onSelect={run(() => navigate("/chat", { c: crypto.randomUUID() }))}>
								<MessageSquarePlus /> Ask a new question
							</CommandItem>
							<CommandItem value="upload statement pdf" onSelect={run(() => navigate("/statements"))}>
								<FileUp /> Upload a statement
							</CommandItem>
							<CommandItem value="flagged unusual charges" onSelect={run(() => navigate("/transactions", { flagged: "1" }))}>
								<AlertTriangle /> Review flagged charges
							</CommandItem>
						</CommandGroup>
						{merchants.length > 0 && (
							<>
								<CommandSeparator />
								<CommandGroup heading="Merchants">
									{merchants.map((m) => (
										<CommandItem key={m.merchant_key} value={`merchant ${m.merchant}`} onSelect={run(() => (location.hash = merchantHref(m.merchant_key).slice(1)))}>
											<Store /> {m.merchant}
											<span className="ml-auto text-xs text-muted-foreground tabular-nums">{m.count} {m.count === 1 ? "payment" : "payments"}</span>
										</CommandItem>
									))}
								</CommandGroup>
							</>
						)}
						<CommandSeparator />
						<CommandGroup heading="Theme">
							<CommandItem value="theme light" onSelect={run(() => setTheme("light"))}>
								<Sun /> Light
							</CommandItem>
							<CommandItem value="theme dark" onSelect={run(() => setTheme("dark"))}>
								<Moon /> Dark
							</CommandItem>
							<CommandItem value="theme system" onSelect={run(() => setTheme("system"))}>
								<Monitor /> System
							</CommandItem>
						</CommandGroup>
					</CommandList>
					<div aria-hidden className="mt-1 hidden items-center gap-4 border-t px-3 pt-3 pb-2 text-xs text-muted-foreground sm:flex">
						<span>↑ ↓ Navigate</span>
						<span>↵ Select</span>
						<span className="ml-auto">Esc Close</span>
					</div>
				</Command>
			</CommandDialog>
		</>
	);
}
