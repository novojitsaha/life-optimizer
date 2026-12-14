import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppSidebar, NAV } from "@/components/app-sidebar";
import { CommandMenu } from "@/components/command-menu";
import { ModeToggle } from "@/components/mode-toggle";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { Budgets } from "@/pages/Budgets";
import { Dashboard } from "@/pages/Dashboard";
import { Home } from "@/pages/Home";
import { Merchant } from "@/pages/Merchant";
import { Statements } from "@/pages/Statements";
import { StatementReview } from "@/pages/StatementReview";
import { Subscriptions } from "@/pages/Subscriptions";
import { Transactions } from "@/pages/Transactions";
import { Usage } from "@/pages/Usage";
import { Chat } from "@/pages/Chat";
import { Memory } from "@/pages/Memory";
import { Today } from "@/pages/Today";
import { Habits } from "@/pages/Habits";
import { Calendar } from "@/pages/Calendar";
import { Goals } from "@/pages/Goals";
import { Meals } from "@/pages/Meals";
import { Cook } from "@/pages/Cook";
import { useRoute } from "@/router";
import { categoryCssVars } from "@/theme";

function Page() {
	const { path, params } = useRoute();
	if (path.startsWith("/merchant/")) return <Merchant merchantKey={decodeURIComponent(path.slice("/merchant/".length))} tab={params.get("tab")} />;
	switch (path) {
		case "/transactions":
			return <Transactions params={params} />;
		case "/subscriptions":
			return <Subscriptions />;
		case "/budgets":
			return <Budgets params={params} />;
		case "/statements":
			return <Statements />;
		case "/statements/review":
			return <StatementReview id={params.get("id")} />;
		case "/chat":
			return <Chat params={params} />;
		case "/memory":
			return <Memory />;
		case "/usage":
			return <Usage />;
		case "/today":
			return <Today params={params} />;
		case "/habits":
			return <Habits />;
		case "/calendar":
			return <Calendar params={params} />;
		case "/goals":
			return <Goals params={params} />;
		case "/meals/cook":
			return <Cook params={params} />;
		case "/meals":
			return <Meals params={params} />;
		case "/money":
			return <Dashboard params={params} />;
		default:
			// Old finance links were "#/?period=..."; they now live under /money.
			return params.has("period") ? <Dashboard params={params} /> : <Home />;
	}
}

function Shell() {
	const { path } = useRoute();
	const { resolved } = useTheme();
	const title = path.startsWith("/merchant/") ? "Merchant" : path === "/meals/cook" ? "Cooking" : path === "/statements/review" ? "Review statement" : (NAV.find((n) => n.path === path)?.title ?? "Home");
	return (
		<SidebarProvider style={categoryCssVars(resolved === "dark") as React.CSSProperties}>
			<AppSidebar path={path} />
			<SidebarInset className="app-backdrop min-w-0">
				<header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-background/70 px-4 backdrop-blur-xl">
					<SidebarTrigger className="-ml-1" />
					<Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
					<span key={title} className="animate-fade font-medium">
						{title}
					</span>
					<div className="ml-auto flex items-center gap-1.5">
						<CommandMenu />
						<ModeToggle />
					</div>
				</header>
				<main key={path} className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
					<Page />
				</main>
			</SidebarInset>
		</SidebarProvider>
	);
}

function App() {
	return (
		<ThemeProvider>
			<TooltipProvider>
				<Shell />
				<Toaster richColors />
			</TooltipProvider>
		</ThemeProvider>
	);
}

export default App;
