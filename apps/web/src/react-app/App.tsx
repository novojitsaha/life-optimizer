import { lazy, Suspense, useEffect } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppSidebar, NAV } from "@/components/app-sidebar";
import { CommandMenu } from "@/components/command-menu";
import { ModeToggle } from "@/components/mode-toggle";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { Home } from "@/pages/Home";
import { useRoute, type Route } from "@/router";
import { categoryCssVars } from "@/theme";

const Budgets = lazy(() => import("@/pages/Budgets").then((page) => ({ default: page.Budgets })));
const Dashboard = lazy(() => import("@/pages/Dashboard").then((page) => ({ default: page.Dashboard })));
const Merchant = lazy(() => import("@/pages/Merchant").then((page) => ({ default: page.Merchant })));
const Statements = lazy(() => import("@/pages/Statements").then((page) => ({ default: page.Statements })));
const StatementReview = lazy(() => import("@/pages/StatementReview").then((page) => ({ default: page.StatementReview })));
const Subscriptions = lazy(() => import("@/pages/Subscriptions").then((page) => ({ default: page.Subscriptions })));
const Transactions = lazy(() => import("@/pages/Transactions").then((page) => ({ default: page.Transactions })));
const Usage = lazy(() => import("@/pages/Usage").then((page) => ({ default: page.Usage })));
const Chat = lazy(() => import("@/pages/Chat").then((page) => ({ default: page.Chat })));
const Memory = lazy(() => import("@/pages/Memory").then((page) => ({ default: page.Memory })));
const Today = lazy(() => import("@/pages/Today").then((page) => ({ default: page.Today })));
const Habits = lazy(() => import("@/pages/Habits").then((page) => ({ default: page.Habits })));
const Calendar = lazy(() => import("@/pages/Calendar").then((page) => ({ default: page.Calendar })));
const Goals = lazy(() => import("@/pages/Goals").then((page) => ({ default: page.Goals })));
const Months = lazy(() => import("@/pages/Months").then((page) => ({ default: page.Months })));
const Weeks = lazy(() => import("@/pages/Weeks").then((page) => ({ default: page.Weeks })));
const Meals = lazy(() => import("@/pages/Meals").then((page) => ({ default: page.Meals })));
const Cook = lazy(() => import("@/pages/Cook").then((page) => ({ default: page.Cook })));

function Page({ path, params }: Route) {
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
		case "/months":
			return <Months params={params} />;
		case "/weeks":
			return <Weeks params={params} />;
		case "/meals/cook":
			return <Cook params={params} />;
		case "/meals":
			return <Meals params={params} />;
		case "/money":
			return <Dashboard params={params} />;
		default:
			return <Home />;
	}
}

function Shell() {
	const route = useRoute();
	const path = route.path === "/" && route.params.has("period") ? "/money" : route.path;
	const { resolved } = useTheme();
	const title = path.startsWith("/merchant/") ? "Merchant" : path === "/meals/cook" ? "Cooking" : path === "/statements/review" ? "Review statement" : (NAV.find((n) => n.path === path)?.title ?? "Home");
	useEffect(() => {
		document.title = `${title} · Life Optimizer`;
		window.scrollTo(0, 0);
	}, [title]);

	return (
		<SidebarProvider style={categoryCssVars(resolved === "dark") as React.CSSProperties}>
			<AppSidebar path={path.startsWith("/merchant/") ? "/transactions" : path} />
			<SidebarInset className="min-w-0">
				<header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b bg-card/90 px-4 backdrop-blur-xl md:h-16 md:px-6 xl:px-8">
					<SidebarTrigger className="-ml-1 text-muted-foreground [&_svg]:size-[18px]" />
					<span aria-hidden className="h-4 w-px bg-border" />
					<span key={title} className="animate-fade truncate text-[15px] font-semibold tracking-tight">
						{title}
					</span>
					<div className="ml-auto flex items-center gap-3">
						<CommandMenu />
						<ModeToggle />
					</div>
				</header>
				<div key={path} className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6 xl:px-8 xl:py-7">
					<Suspense fallback={
						<div role="status" className="space-y-5">
							<span className="sr-only">Loading {title}</span>
							<Skeleton className="h-10 w-48" />
							<Skeleton className="h-64 rounded-xl" />
						</div>
					}>
						<Page path={path} params={route.params} />
					</Suspense>
				</div>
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
