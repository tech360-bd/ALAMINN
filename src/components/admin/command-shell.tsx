"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import {
  Bell,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  X,
  ScrollText,
  UserCog,
  CheckCheck,
  ArrowUpRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { adminFetch, fmtDate } from "@/components/admin/lib";
import { AutomationSwitch } from "@/components/social/automation-switch";
import {
  DashboardAiAgentBannerAndDrawer,
  triggerOpenDashboardAgent,
} from "@/components/admin/dashboard-ai-agent";
import {
  PLATFORM_SECTIONS,
  QUICK_ACTIONS,
  WORKSPACES,
  findActiveLink,
  findPlatformSection,
  findWorkspace,
  type NavSection,
  type Workspace,
} from "@/components/admin/workspaces";
import { ROLE_LABELS, type UserRole } from "@/lib/rbac";

type SessionUser = { id: string; email: string; name: string; role: UserRole };

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  link: string | null;
  createdAt: string;
};

// ── Sidebar collapse: persisted, hydration-safe ─────────────────────────────
const COLLAPSE_KEY = "alaminn.command-center.sidebar-collapsed";
let collapseMemory: string | null = null;
const collapseListeners = new Set<() => void>();

function readCollapsed(): boolean {
  try {
    return (window.localStorage.getItem(COLLAPSE_KEY) ?? collapseMemory) === "1";
  } catch {
    return collapseMemory === "1";
  }
}

function writeCollapsed(value: boolean): void {
  collapseMemory = value ? "1" : "0";
  try {
    window.localStorage.setItem(COLLAPSE_KEY, collapseMemory);
  } catch {
    // Storage unavailable: the in-memory value still applies for this session.
  }
  collapseListeners.forEach((listener) => listener());
}

function subscribeCollapsed(listener: () => void): () => void {
  collapseListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    collapseListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// ── Mount flag: lets theme-dependent controls render after hydration ─────────
const noopSubscribe = () => () => {};
const getMounted = () => true;
const getNotMounted = () => false;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-1 focus-visible:ring-offset-card";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noopSubscribe, getMounted, getNotMounted);
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);

  const [session, setSession] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  // The drawer is bound to the pathname it was opened on, so any navigation
  // closes it without an effect.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Explicit expand/collapse choices; a workspace the user has not touched
  // follows the active route.
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsState, setNotificationsState] = useState<"loading" | "ready" | "error">("loading");
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const mobileOpen = drawerPath === pathname;
  const activeLink = useMemo(() => findActiveLink(pathname), [pathname]);
  const activeWorkspace = useMemo(() => findWorkspace(pathname), [pathname]);
  const activeSection = useMemo(() => findPlatformSection(pathname), [pathname]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v1/auth/session", { credentials: "include" });
        const env = res.ok ? await res.json() : null;
        if (!env?.data?.user) throw new Error("no session");
        if (!cancelled) setSession(env.data.user as SessionUser);
      } catch {
        if (!cancelled) router.replace("/admin/login");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadNotifications = useCallback(async () => {
    try {
      const env = await adminFetch<NotificationItem[]>(
        "/api/v1/admin/notifications?unread=1&pageSize=8"
      );
      setNotifications(env.data);
      setNotificationsState("ready");
    } catch {
      setNotificationsState("error");
    }
  }, []);

  // First load and window focus: state is only written after the request settles.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const env = await adminFetch<NotificationItem[]>(
          "/api/v1/admin/notifications?unread=1&pageSize=8"
        );
        if (cancelled) return;
        setNotifications(env.data);
        setNotificationsState("ready");
      } catch {
        if (!cancelled) setNotificationsState("error");
      }
    };
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function logout() {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // The local session is cleared by the redirect either way.
    }
    router.replace("/admin/login");
  }

  async function markAllRead() {
    try {
      await adminFetch("/api/v1/admin/notifications", {
        method: "POST",
        body: JSON.stringify({ action: "markAllRead" }),
      });
      setNotifications([]);
    } catch {
      await loadNotifications();
    }
  }

  async function openNotification(item: NotificationItem) {
    setNotificationsOpen(false);
    if (!item.read) {
      setNotifications((current) => current.filter((n) => n.id !== item.id));
      try {
        await adminFetch(`/api/v1/admin/notifications/${item.id}`, {
          method: "PUT",
          body: JSON.stringify({ read: true }),
        });
      } catch {
        await loadNotifications();
      }
    }
    if (item.link && item.link.startsWith("/admin")) router.push(item.link);
  }

  // Opening the menu re-reads the list, so an item created since the last
  // load is shown without waiting for the next window focus.
  function handleNotificationsOpen(open: boolean) {
    setNotificationsOpen(open);
    if (open) void loadNotifications();
  }

  function toggleGroup(id: string, currentlyOpen: boolean) {
    setOpenOverrides((current) => ({ ...current, [id]: !currentlyOpen }));
  }

  function isGroupOpen(id: string, active: boolean): boolean {
    return openOverrides[id] ?? active;
  }

  const navigate = useCallback(
    (href: string) => {
      setPaletteOpen(false);
      setDrawerPath(null);
      router.push(href);
    },
    [router]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-muted/30 p-6" aria-busy="true" aria-label="Loading Command Center">
        <Skeleton className="h-10 w-48 mb-4" />
        <Skeleton className="h-8 w-full mb-2" />
        <Skeleton className="h-8 w-full mb-2" />
        <Skeleton className="h-8 w-full mb-2" />
      </div>
    );
  }

  const unreadCount = notifications.length;

  return (
    <div className="min-h-screen bg-muted/30 flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to content
      </a>

      {/* Sidebar (desktop) */}
      <aside
        className={cn(
          "hidden lg:flex flex-col border-r bg-card fixed inset-y-0 z-40 transition-[width] duration-200",
          collapsed ? "w-[4.5rem]" : "w-64"
        )}
      >
        <SidebarContent
          pathname={pathname}
          session={session}
          collapsed={collapsed}
          onToggleCollapse={() => writeCollapsed(!collapsed)}
          onLogout={logout}
          isGroupOpen={isGroupOpen}
          onToggleGroup={toggleGroup}
          onNavigate={navigate}
        />
      </aside>

      {/* Sidebar (mobile) */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setDrawerPath(null)}
          />
          <aside
            id="cc-mobile-drawer"
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-card border-r flex flex-col shadow-2xl"
          >
            <button
              className={cn(
                "absolute top-3 right-3 p-1.5 rounded-md hover:bg-muted transition-colors",
                FOCUS_RING
              )}
              onClick={() => setDrawerPath(null)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent
              pathname={pathname}
              session={session}
              collapsed={false}
              onLogout={logout}
              isGroupOpen={isGroupOpen}
              onToggleGroup={toggleGroup}
              onNavigate={navigate}
            />
          </aside>
        </div>
      )}

      {/* Main column */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 min-h-screen transition-[padding] duration-200",
          collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64"
        )}
      >
        <header className="sticky top-0 z-30 bg-background/95 backdrop-blur border-b h-14 flex items-center gap-2 px-3 sm:px-4">
          <Button
            variant="ghost"
            size="icon"
            className={cn("lg:hidden", FOCUS_RING)}
            onClick={() => setDrawerPath(pathname)}
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            aria-controls="cc-mobile-drawer"
          >
            <Menu className="h-5 w-5" />
          </Button>

          <div className="hidden md:block">
            <WorkspaceSwitcher
              active={activeWorkspace}
              activeLabel={activeLink?.label ?? null}
              onNavigate={navigate}
            />
          </div>

          <Breadcrumbs
            pathname={pathname}
            workspace={activeWorkspace}
            section={activeSection}
            activeLabel={activeLink?.label ?? null}
            activeHref={activeLink?.href ?? null}
          />

          <Button
            variant="outline"
            size="sm"
            onClick={() => setPaletteOpen(true)}
            className={cn("h-8 gap-2 text-xs text-muted-foreground", FOCUS_RING)}
            aria-label="Search workspaces and pages"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden 2xl:inline">Search…</span>
            <kbd className="hidden 2xl:inline rounded bg-muted px-1 py-0.5 text-[10px] font-mono">
              ⌘K
            </kbd>
          </Button>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <div className="hidden xl:flex items-center">
              <AutomationSwitch compact />
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => triggerOpenDashboardAgent()}
              className={cn(
                "hidden sm:inline-flex h-8 gap-1.5 text-xs border-orange-300/60 dark:border-orange-900/60",
                FOCUS_RING
              )}
            >
              <Sparkles className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
              <span className="hidden 2xl:inline">Ask Agent</span>
              <kbd className="hidden 2xl:inline rounded bg-muted px-1 py-0.5 text-[10px] font-mono">
                ⌘J
              </kbd>
            </Button>

            {/* Quick actions */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className={cn("h-8 w-8", FOCUS_RING)} aria-label="Quick actions">
                  <Plus className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Quick actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {QUICK_ACTIONS.map((action) => (
                  <DropdownMenuItem key={action.href} asChild>
                    <Link href={action.href}>{action.label}</Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/" target="_blank" rel="noreferrer">
                    View public site
                    <ArrowUpRight className="ml-auto h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Notifications */}
            <DropdownMenu open={notificationsOpen} onOpenChange={handleNotificationsOpen}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn("relative h-8 w-8", FOCUS_RING)}
                  aria-label={
                    unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
                  }
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-orange-600 px-1 text-[10px] font-semibold leading-4 text-white">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-0">
                <div className="flex items-center justify-between px-3 py-2 border-b">
                  <span className="text-sm font-medium">Notifications</span>
                  <button
                    type="button"
                    onClick={() => void markAllRead()}
                    disabled={unreadCount === 0}
                    className={cn(
                      "inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40",
                      FOCUS_RING
                    )}
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark all read
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {notificationsState === "loading" && (
                    <p className="px-3 py-6 text-center text-sm text-muted-foreground">Loading…</p>
                  )}
                  {notificationsState === "error" && (
                    <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                      <p>Notifications could not be loaded.</p>
                      <button
                        type="button"
                        onClick={() => void loadNotifications()}
                        className={cn("mt-2 underline", FOCUS_RING)}
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {notificationsState === "ready" && unreadCount === 0 && (
                    <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                      No unread notifications.
                    </p>
                  )}
                  {notificationsState === "ready" &&
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void openNotification(item)}
                        className={cn(
                          "block w-full border-b px-3 py-2 text-left last:border-b-0 hover:bg-muted/60",
                          FOCUS_RING
                        )}
                      >
                        <span className="block text-sm font-medium">{item.title}</span>
                        <span className="block text-xs text-muted-foreground line-clamp-2">
                          {item.message}
                        </span>
                        <span className="mt-1 block text-[11px] text-muted-foreground">
                          {fmtDate(item.createdAt)}
                        </span>
                      </button>
                    ))}
                </div>
                <div className="border-t p-1">
                  <DropdownMenuItem asChild>
                    <Link href="/admin/notifications" className="justify-center text-xs">
                      View all notifications
                    </Link>
                  </DropdownMenuItem>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Theme */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className={cn("h-8 w-8", FOCUS_RING)} aria-label="Theme">
                  {mounted && theme === "dark" ? (
                    <Moon className="h-4 w-4" />
                  ) : mounted && theme === "light" ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Monitor className="h-4 w-4" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuLabel>Theme</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  value={mounted ? (theme ?? "system") : ""}
                  onValueChange={(value) => setTheme(value)}
                >
                  <DropdownMenuRadioItem value="light">
                    <Sun className="h-4 w-4" /> Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <Moon className="h-4 w-4" /> Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <Monitor className="h-4 w-4" /> System
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* User and security */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn("h-8 gap-2 px-2", FOCUS_RING)}
                  aria-label="Account and security menu"
                >
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
                    aria-hidden="true"
                  >
                    {(session?.name || session?.email || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden 2xl:inline text-xs text-muted-foreground">
                    {session ? ROLE_LABELS[session.role] ?? session.role : ""}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <span className="block text-sm font-medium">{session?.name}</span>
                  <span className="block text-xs text-muted-foreground">{session?.email}</span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {session ? ROLE_LABELS[session.role] ?? session.role : ""}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/admin/users">
                    <Users className="h-4 w-4" /> Users
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/roles">
                    <UserCog className="h-4 w-4" /> Roles &amp; permissions
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/audit-logs">
                    <ScrollText className="h-4 w-4" /> Audit logs
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/admin/settings">
                    <Settings className="h-4 w-4" /> Settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void logout()}>
                  <LogOut className="h-4 w-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <DashboardAiAgentBannerAndDrawer />
          {children}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNavigate={navigate}
        onTheme={(value) => setTheme(value)}
      />
    </div>
  );
}

function WorkspaceSwitcher({
  active,
  activeLabel,
  onNavigate,
}: {
  active: Workspace | null;
  activeLabel: string | null;
  onNavigate: (href: string) => void;
}) {
  const current = active ?? WORKSPACES[0];
  const Icon = current.icon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("h-8 gap-1.5 px-2 text-sm", FOCUS_RING)} aria-label="Switch workspace">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="max-w-[11rem] truncate font-medium">
            {active ? active.label : activeLabel ?? current.label}
          </span>
          <ChevronRight className="h-3.5 w-3.5 rotate-90 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {WORKSPACES.map((workspace) => {
          const ItemIcon = workspace.icon;
          return (
            <DropdownMenuItem
              key={workspace.id}
              onSelect={() => onNavigate(workspace.href)}
              className="items-start gap-2 py-2"
            >
              <ItemIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-sm">
                  {workspace.letter} · {workspace.label}
                </span>
                <span className="block text-xs text-muted-foreground line-clamp-1">
                  {workspace.summary}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Breadcrumbs({
  pathname,
  workspace,
  section,
  activeLabel,
  activeHref,
}: {
  pathname: string;
  workspace: Workspace | null;
  section: NavSection | null;
  activeLabel: string | null;
  activeHref: string | null;
}) {
  const crumbs: { href: string; label: string }[] = [];
  if (pathname !== "/admin") {
    if (workspace && workspace.id !== "overview") {
      crumbs.push({ href: workspace.href, label: workspace.label });
      if (activeHref && activeHref !== workspace.href && activeLabel) {
        crumbs.push({ href: activeHref, label: activeLabel });
      }
    } else if (section) {
      crumbs.push({ href: section.links[0].href, label: section.label });
      if (activeHref && activeLabel) crumbs.push({ href: activeHref, label: activeLabel });
    } else if (activeHref && activeLabel) {
      crumbs.push({ href: activeHref, label: activeLabel });
    }
  }

  return (
    <nav className="hidden lg:flex flex-1 items-center text-sm text-muted-foreground gap-1 min-w-0" aria-label="Breadcrumb">
      <Link href="/admin" className="hover:text-foreground transition-colors shrink-0">
        Command Center
      </Link>
      {crumbs.map((crumb, i) => {
        const last = i === crumbs.length - 1;
        return (
          <span key={crumb.href} className="flex items-center gap-1 min-w-0">
            <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
            {last ? (
              <span className="text-foreground truncate" aria-current="page">
                {crumb.label}
              </span>
            ) : (
              <Link href={crumb.href} className="hover:text-foreground transition-colors truncate">
                {crumb.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function SidebarContent({
  pathname,
  session,
  collapsed,
  onToggleCollapse,
  onLogout,
  isGroupOpen,
  onToggleGroup,
  onNavigate,
}: {
  pathname: string;
  session: SessionUser | null;
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onLogout: () => void;
  isGroupOpen: (id: string, active: boolean) => boolean;
  onToggleGroup: (id: string, currentlyOpen: boolean) => void;
  onNavigate: (href: string) => void;
}) {
  const active = findActiveLink(pathname);
  const activeWorkspace = findWorkspace(pathname);

  return (
    <div className="flex flex-col h-full">
      <div className="flex h-14 items-center justify-between gap-2 border-b px-3">
        <Link
          href="/admin"
          onClick={() => onNavigate("/admin")}
          className={cn("flex min-w-0 items-center gap-2 rounded-md p-1 -m-1 hover:bg-muted", FOCUS_RING)}
        >
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground"
            aria-hidden="true"
          >
            A
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight">Alaminn.info</span>
              <span className="block truncate text-[11px] text-muted-foreground">Command Center</span>
            </span>
          )}
        </Link>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className={cn("rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS_RING)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      <nav
        className="flex-1 overflow-y-auto p-2 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar-track]:bg-transparent"
        aria-label="Workspaces"
      >
        {WORKSPACES.map((workspace) => {
          const Icon = workspace.icon;
          const isActive = activeWorkspace?.id === workspace.id;
          const onHub = active?.href === workspace.href;
          const open = isGroupOpen(workspace.id, isActive);
          return (
            <div key={workspace.id} className="mb-0.5">
              <div className="flex items-center">
                <Link
                  href={workspace.href}
                  onClick={() => onNavigate(workspace.href)}
                  aria-current={onHub ? "page" : undefined}
                  title={collapsed ? `${workspace.letter} · ${workspace.label}` : undefined}
                  className={cn(
                    "group/item relative flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                    onHub
                      ? "bg-primary text-primary-foreground"
                      : isActive
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    FOCUS_RING
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {collapsed ? (
                    <span className="sr-only">{workspace.label}</span>
                  ) : (
                    <>
                      <span className="truncate">{workspace.label}</span>
                      <span className="ml-auto text-[10px] font-mono opacity-60" aria-hidden="true">
                        {workspace.letter}
                      </span>
                    </>
                  )}
                </Link>
                {!collapsed && workspace.links.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onToggleGroup(workspace.id, open)}
                    aria-expanded={open}
                    aria-controls={`ws-${workspace.id}`}
                    aria-label={`${open ? "Collapse" : "Expand"} ${workspace.label}`}
                    className={cn("ml-0.5 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS_RING)}
                  >
                    <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
                  </button>
                )}
              </div>
              {!collapsed && open && workspace.links.length > 0 && (
                <ul id={`ws-${workspace.id}`} className="ml-4 mt-0.5 border-l pl-2">
                  {workspace.links.map((link) => {
                    const linkActive = active?.href === link.href;
                    return (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          onClick={() => onNavigate(link.href)}
                          aria-current={linkActive ? "page" : undefined}
                          className={cn(
                            "block truncate rounded-md px-2 py-1.5 text-[13px] transition-colors",
                            linkActive
                              ? "bg-primary/10 font-medium text-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            FOCUS_RING
                          )}
                        >
                          {link.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}

        <div className="mt-4">
          {!collapsed && (
            <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Platforms
            </div>
          )}
          {PLATFORM_SECTIONS.map((section) => {
            const Icon = section.icon;
            const isActive = section.links.some((l) => l.href === active?.href);
            const open = isGroupOpen(`platform:${section.label}`, isActive);
            if (collapsed) {
              return (
                <Link
                  key={section.label}
                  href={section.links[0].href}
                  onClick={() => onNavigate(section.links[0].href)}
                  title={section.label}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                    isActive && "bg-muted text-foreground",
                    FOCUS_RING
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{section.label}</span>
                </Link>
              );
            }
            return (
              <div key={section.label} className="mb-0.5">
                <button
                  type="button"
                  onClick={() => onToggleGroup(`platform:${section.label}`, open)}
                  aria-expanded={open}
                  aria-controls={`platform-${section.label.replace(/\s+/g, "-").toLowerCase()}`}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                    isActive && "text-foreground",
                    FOCUS_RING
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{section.label}</span>
                  <ChevronRight className={cn("ml-auto h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
                </button>
                {open && (
                  <ul
                    id={`platform-${section.label.replace(/\s+/g, "-").toLowerCase()}`}
                    className="ml-4 mt-0.5 border-l pl-2"
                  >
                    {section.links.map((link) => {
                      const linkActive = active?.href === link.href;
                      return (
                        <li key={link.href}>
                          <Link
                            href={link.href}
                            onClick={() => onNavigate(link.href)}
                            aria-current={linkActive ? "page" : undefined}
                            className={cn(
                              "block truncate rounded-md px-2 py-1.5 text-[13px] transition-colors",
                              linkActive
                                ? "bg-primary/10 font-medium text-foreground"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                              FOCUS_RING
                            )}
                          >
                            {link.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </nav>

      <div className="border-t p-3">
        {!collapsed && (
          <div className="mb-2 px-1 text-xs text-muted-foreground truncate">
            {session?.name} · {session ? ROLE_LABELS[session.role] ?? session.role : ""}
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          className={cn("w-full", FOCUS_RING)}
          onClick={onLogout}
          aria-label={collapsed ? "Sign out" : undefined}
        >
          <LogOut className={cn("h-4 w-4", !collapsed && "mr-2")} aria-hidden="true" />
          {!collapsed && "Sign out"}
        </Button>
      </div>
    </div>
  );
}

function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onTheme,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (href: string) => void;
  onTheme: (value: string) => void;
}) {
  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command Center navigation"
      loop
      overlayClassName="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
      contentClassName="fixed left-1/2 top-[10vh] z-50 w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
    >
      <div className="flex items-center border-b px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Command.Input
          placeholder="Search workspaces, pages and actions…"
          className="h-11 w-full bg-transparent px-2 text-sm placeholder:text-muted-foreground"
          // The dialog itself is the focus context; an inline style is needed
          // because the global *:focus-visible outline is unlayered.
          style={{ outline: "none" }}
        />
        <kbd className="hidden sm:inline rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
          Esc
        </kbd>
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-6 text-center text-sm text-muted-foreground">
          No matching workspace, page or action.
        </Command.Empty>

        <Command.Group
          heading="Workspaces"
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          {WORKSPACES.map((workspace) => {
            const Icon = workspace.icon;
            return (
              <Command.Item
                key={workspace.id}
                value={`${workspace.label} ${workspace.summary}`}
                onSelect={() => onNavigate(workspace.href)}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{workspace.label}</span>
              </Command.Item>
            );
          })}
        </Command.Group>

        <Command.Group
          heading="Quick actions"
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          {QUICK_ACTIONS.map((action) => (
            <Command.Item
              key={action.href}
              value={`${action.label} action`}
              onSelect={() => onNavigate(action.href)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted"
            >
              <Plus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{action.label}</span>
            </Command.Item>
          ))}
        </Command.Group>

        <Command.Group
          heading="Pages"
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          {WORKSPACES.flatMap((workspace) =>
            workspace.links.map((link) => (
              <Command.Item
                key={link.href}
                value={`${link.label} ${workspace.label}`}
                keywords={[workspace.label]}
                onSelect={() => onNavigate(link.href)}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted"
              >
                <span className="truncate">{link.label}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{workspace.label}</span>
              </Command.Item>
            ))
          )}
          {PLATFORM_SECTIONS.flatMap((section) =>
            section.links.map((link) => (
              <Command.Item
                key={link.href}
                value={`${link.label} ${section.label}`}
                keywords={[section.label]}
                onSelect={() => onNavigate(link.href)}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted"
              >
                <span className="truncate">{link.label}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{section.label}</span>
              </Command.Item>
            ))
          )}
        </Command.Group>

        <Command.Group
          heading="Theme"
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          {[
            { value: "light", label: "Light theme", icon: Sun },
            { value: "dark", label: "Dark theme", icon: Moon },
            { value: "system", label: "System theme", icon: Monitor },
          ].map((option) => {
            const Icon = option.icon;
            return (
              <Command.Item
                key={option.value}
                value={option.label}
                onSelect={() => {
                  onTheme(option.value);
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-muted"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{option.label}</span>
              </Command.Item>
            );
          })}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
