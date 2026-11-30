import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { useLogout, useGetSettings } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  BookOpen,
  Users,
  GraduationCap,
  CalendarCheck,
  CreditCard,
  Receipt,
  FileBarChart,
  Award,
  Settings,
  LogOut,
  Menu,
  Moon,
  Sun,
  Bell,
  AlertCircle,
  UserCog,
  CalendarDays,
  ClipboardList,
  UsersRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";

const ALL_NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, module: "dashboard" },
  { href: "/kurslar", label: "Kurslar", icon: BookOpen, module: "kurslar" },
  { href: "/oqituvchilar", label: "O'qituvchilar", icon: Users, module: "oqituvchilar" },
  { href: "/oquvchilar", label: "O'quvchilar", icon: GraduationCap, module: "oquvchilar" },
  { href: "/guruhlar", label: "Guruhlar", icon: UsersRound, module: "guruhlar" },
  { href: "/davomad", label: "Davomad", icon: CalendarCheck, module: "davomad" },
  { href: "/jadval", label: "Dars Jadvali", icon: CalendarDays, module: "jadval" },
  { href: "/tolovlar", label: "To'lovlar", icon: CreditCard, module: "tolovlar" },
  { href: "/xarajatlar", label: "Xarajatlar", icon: Receipt, module: "xarajatlar" },
  { href: "/imtihonlar", label: "Imtihonlar", icon: ClipboardList, module: "imtihonlar" },
  { href: "/hisobotlar", label: "Hisobotlar", icon: FileBarChart, module: "hisobotlar" },
  { href: "/sertifikatlar", label: "Sertifikatlar", icon: Award, module: "sertifikatlar" },
  { href: "/foydalanuvchilar", label: "Foydalanuvchilar", icon: UserCog, module: "foydalanuvchilar" },
  { href: "/sozlanmalar", label: "Sozlanmalar", icon: Settings, module: "sozlanmalar" },
];

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const res = await fetch("/api/reports/notifications", { credentials: "include" });
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });

  const notifications: any[] = data?.notifications || [];
  const count = notifications.length;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const severityColor: Record<string, string> = {
    error: "border-l-red-500 bg-red-50 dark:bg-red-950/30",
    warning: "border-l-yellow-500 bg-yellow-50 dark:bg-yellow-950/30",
    info: "border-l-blue-500 bg-blue-50 dark:bg-blue-950/30",
  };
  const severityIcon: Record<string, string> = { error: "text-red-500", warning: "text-yellow-500", info: "text-blue-500" };

  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="icon" className="relative" onClick={() => setOpen(v => !v)}>
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </Button>

      {open && (
        <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-lg border bg-background shadow-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <span className="font-semibold text-sm">Bildirishnomalar</span>
            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setOpen(false)}>
              <X className="h-3 w-3" />
            </Button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                <Bell className="h-8 w-8 mb-2 opacity-30" />
                <p className="text-sm">Hamma narsa yaxshi!</p>
              </div>
            ) : (
              notifications.map((n: any, i: number) => (
                <div key={i} className={`border-l-4 p-3 ${severityColor[n.severity] || ""}`}>
                  <div className="flex items-start gap-2">
                    <AlertCircle className={`h-4 w-4 mt-0.5 flex-shrink-0 ${severityIcon[n.severity] || ""}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium leading-tight">{n.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{n.message}</p>
                      {n.data?.length > 0 && (
                        <div className="mt-1.5 space-y-0.5">
                          {n.data.map((d: any, j: number) => (
                            <p key={j} className="text-xs text-muted-foreground truncate">
                              • {d.fullName}{d.debt ? ` — ${Number(d.debt).toLocaleString("uz-UZ")} so'm` : ""}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          {notifications.length > 0 && (
            <div className="border-t px-4 py-2">
              <Link href="/hisobotlar">
                <span className="text-xs text-primary hover:underline cursor-pointer" onClick={() => setOpen(false)}>
                  Batafsil ko'rish →
                </span>
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, can, isAdmin } = useAuth();
  const logout = useLogout();
  const { data: settings } = useGetSettings();

  const NAV_ITEMS = ALL_NAV_ITEMS.filter(item => {
    if (item.module === "foydalanuvchilar") return isAdmin;
    return can(item.module, "view");
  });

  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const isDarkStored = localStorage.getItem("theme") === "dark";
    setIsDark(isDarkStored);
    if (isDarkStored) document.documentElement.classList.add("dark");
  }, []);

  const toggleTheme = () => {
    const newDark = !isDark;
    setIsDark(newDark);
    localStorage.setItem("theme", newDark ? "dark" : "light");
    if (newDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  useEffect(() => {
    if (settings?.appName) {
      document.title = settings.appName;
    }
  }, [settings?.appName]);

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        localStorage.removeItem("token");
        window.location.href = "/login";
      },
    });
  };

  const sidebarStyle: React.CSSProperties = {
    ...(settings?.sidebarBgColor ? { backgroundColor: settings.sidebarBgColor } : {}),
    ...(settings?.sidebarBorderColor ? { borderColor: settings.sidebarBorderColor } : {}),
  };

  const NavLinks = ({ mobile = false }: { mobile?: boolean }) => (
    <>
      {NAV_ITEMS.map((item) => {
        const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
        const activeStyle: React.CSSProperties = isActive && settings?.sidebarActiveBgColor ? {
          backgroundColor: settings.sidebarActiveBgColor,
          color: settings.sidebarActiveTextColor || undefined,
        } : !isActive && settings?.sidebarTextColor ? {
          color: settings.sidebarTextColor,
        } : {};

        return (
          <Link key={item.href} href={item.href}>
            <div
              style={activeStyle}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all ${
                isActive
                  ? (settings?.sidebarActiveBgColor ? "" : "bg-primary text-primary-foreground")
                  : (settings?.sidebarTextColor ? "" : "text-muted-foreground hover:bg-muted hover:text-foreground")
              }`}
              onMouseEnter={(e) => {
                if (!isActive && settings?.sidebarHoverBgColor) {
                  (e.currentTarget as HTMLElement).style.backgroundColor = settings.sidebarHoverBgColor;
                  if (settings.sidebarHoverTextColor) {
                    (e.currentTarget as HTMLElement).style.color = settings.sidebarHoverTextColor;
                  }
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "";
                  (e.currentTarget as HTMLElement).style.color = settings?.sidebarTextColor || "";
                }
              }}
            >
              <item.icon
                className="h-4 w-4"
                style={settings?.sidebarIconColor ? { color: isActive ? (settings.sidebarActiveTextColor || settings.sidebarIconColor) : settings.sidebarIconColor } : {}}
              />
              {item.label}
            </div>
          </Link>
        );
      })}
    </>
  );

  return (
    <div className="flex min-h-screen w-full bg-muted/40">
      {/* Sidebar - Desktop */}
      <aside
        className="hidden w-64 flex-col border-r bg-background sm:flex"
        style={sidebarStyle}
      >
        <div
          className="flex h-14 items-center border-b px-4 lg:h-[60px] lg:px-6"
          style={settings?.sidebarBorderColor ? { borderColor: settings.sidebarBorderColor } : {}}
        >
          <Link href="/">
            <div
              className="flex items-center gap-2 font-semibold text-primary cursor-pointer"
              style={settings?.sidebarTextColor ? { color: settings.sidebarTextColor } : {}}
            >
              {settings?.logoUrl ? (
                <img src={settings.logoUrl} alt="Logo" className="h-7 w-auto object-contain" />
              ) : (
                <GraduationCap className="h-6 w-6" style={settings?.sidebarIconColor ? { color: settings.sidebarIconColor } : {}} />
              )}
              <span className="text-lg">{settings?.appName || "Kompyuter Markazi"}</span>
            </div>
          </Link>
        </div>
        <div className="flex-1 overflow-auto py-2">
          <nav className="grid items-start px-2 text-sm font-medium lg:px-4 gap-1">
            <NavLinks />
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-col flex-1">
        {/* Header */}
        <header className="flex h-14 items-center gap-4 border-b bg-background px-4 lg:h-[60px] lg:px-6 justify-between">
          <div className="flex items-center gap-4 flex-1">
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="shrink-0 sm:hidden">
                  <Menu className="h-5 w-5" />
                  <span className="sr-only">Menyuni ochish</span>
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="flex flex-col" style={sidebarStyle}>
                <nav className="grid gap-2 text-lg font-medium">
                  <Link href="/">
                    <div
                      className="flex items-center gap-2 text-lg font-semibold mb-4"
                      style={settings?.sidebarTextColor ? { color: settings.sidebarTextColor } : {}}
                    >
                      {settings?.logoUrl ? (
                        <img src={settings.logoUrl} alt="Logo" className="h-7 w-auto object-contain" />
                      ) : (
                        <GraduationCap className="h-6 w-6 text-primary" style={settings?.sidebarIconColor ? { color: settings.sidebarIconColor } : {}} />
                      )}
                      <span>{settings?.appName || "Kompyuter Markazi"}</span>
                    </div>
                  </Link>
                  <NavLinks mobile />
                </nav>
              </SheetContent>
            </Sheet>
          </div>

          <div className="flex items-center gap-1">
            <NotificationBell />
            <Button variant="ghost" size="icon" onClick={toggleTheme}>
              {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" className="gap-2 ml-1">
                  <span className="hidden sm:inline">{user?.fullName || "Foydalanuvchi"}</span>
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold uppercase">
                    {user?.fullName?.charAt(0) || "U"}
                  </div>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleLogout} className="text-destructive cursor-pointer">
                  <LogOut className="mr-2 h-4 w-4" />
                  Chiqish
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 p-4 lg:p-6 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
