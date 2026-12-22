import { Brain, CalendarCheck2, CalendarRange, CalendarCheck, CalendarDays, Goal, House, ListChecks, CalendarClock, Cpu, FileText, MessageSquare, LayoutDashboard, PiggyBank, ReceiptText, Utensils } from "lucide-react";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "@/components/ui/sidebar";
import { href } from "@/router";

// `label` is the sidebar text when it differs from the page title.
export const NAV: { path: string; title: string; label?: string; icon: typeof House }[] = [
	{ path: "/", title: "Home", icon: House },
	{ path: "/chat", title: "Chat", icon: MessageSquare },
	{ path: "/memory", title: "Memory", icon: Brain },
	{ path: "/today", title: "Today", icon: CalendarCheck },
	{ path: "/calendar", title: "Calendar", icon: CalendarDays },
	{ path: "/habits", title: "Habits", icon: ListChecks },
	{ path: "/goals", title: "Goals", icon: Goal },
	{ path: "/weeks", title: "Weekly goals", icon: CalendarCheck2 },
	{ path: "/months", title: "Monthly goals", icon: CalendarRange },
	{ path: "/meals", title: "Meals", icon: Utensils },
	{ path: "/money", title: "Money", label: "Overview", icon: LayoutDashboard },
	{ path: "/transactions", title: "Transactions", icon: ReceiptText },
	{ path: "/subscriptions", title: "Subscriptions", icon: CalendarClock },
	{ path: "/budgets", title: "Budgets", icon: PiggyBank },
	{ path: "/statements", title: "Statements", icon: FileText },
	{ path: "/usage", title: "AI usage", icon: Cpu },
];

const sections = [
	{ title: "Workspace", paths: ["/", "/chat", "/memory"] },
	{ title: "Daily life", paths: ["/today", "/calendar", "/habits", "/goals", "/weeks", "/months", "/meals"] },
	{ title: "Finance", paths: ["/money", "/transactions", "/subscriptions", "/budgets", "/statements"] },
];

function NavItem({ item, path }: { item: (typeof NAV)[number]; path: string }) {
	const { setOpenMobile } = useSidebar();
	const active = path === item.path || path.startsWith(item.path + "/");
	return (
		<SidebarMenuItem>
			<SidebarMenuButton
				asChild
				tooltip={item.label ? `${item.title} ${item.label.toLowerCase()}` : item.title}
				isActive={active}
				className="nav-item h-10 gap-3 rounded-[10px] px-3 text-[14px] transition-colors group-data-[collapsible=icon]:mx-auto"
			>
				<a href={href(item.path)} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)}>
					<item.icon aria-hidden />
					<span className="group-data-[collapsible=icon]:sr-only">{item.label ?? item.title}</span>
				</a>
			</SidebarMenuButton>
		</SidebarMenuItem>
	);
}

export function AppSidebar({ path }: { path: string }) {
	const { setOpenMobile } = useSidebar();
	return (
		<Sidebar collapsible="icon">
			<SidebarHeader className="h-18 shrink-0 justify-center px-6 group-data-[collapsible=icon]:px-0">
				<a href={href("/")} onClick={() => setOpenMobile(false)} className="group/brand flex items-center gap-2.5 whitespace-nowrap group-data-[collapsible=icon]:justify-center">
					<img src="/favicon.svg" alt="" className="size-9 shrink-0 transition-transform duration-300 group-hover/brand:-rotate-6" />
					<span className="text-lg font-semibold tracking-[-0.045em] text-foreground group-data-[collapsible=icon]:sr-only">Life Optimizer</span>
				</a>
			</SidebarHeader>
			<SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
				<nav aria-label="Main navigation">
					{sections.map((section) => (
						<SidebarGroup key={section.title} className="px-3.5 py-2.5">
							<SidebarGroupLabel className="px-3 text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{section.title}</SidebarGroupLabel>
							<SidebarGroupContent>
								<SidebarMenu className="gap-0.5">
									{NAV.filter((item) => section.paths.includes(item.path)).map((item) => (
										<NavItem key={item.path} item={item} path={path} />
									))}
								</SidebarMenu>
							</SidebarGroupContent>
						</SidebarGroup>
					))}
				</nav>
			</SidebarContent>
			<SidebarFooter className="border-t p-3.5">
				<SidebarMenu>
					{NAV.filter((item) => item.path === "/usage").map((item) => <NavItem key={item.path} item={item} path={path} />)}
				</SidebarMenu>
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}
