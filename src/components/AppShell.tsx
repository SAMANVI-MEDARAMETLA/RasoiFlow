import React, { useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  ChefHat,
  LayoutDashboard,
  Menu,
  PhoneCall,
  RotateCcw,
  Search,
  Settings,
  Store,
  User,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useAppStore } from "../store/appStore";
import { AppModule } from "../types";
import { getInventoryAlerts } from "../services/inventoryService";
import { formatINR, formatTimeAgo } from "../utils/calculations";
import { ConfirmDialog } from "./ConfirmDialog";
import { CustomerFeedbackModal } from "./CustomerFeedbackModal";
import { SettingsModal } from "./SettingsModal";
import { RasoiChatbot } from "./RasoiChatbot";

const NAV_ITEMS: {
  id: AppModule;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "rasoi-voice", label: "Rasoi Voice", icon: PhoneCall },
  { id: "rasoi-kitchen", label: "Rasoi Kitchen", icon: ChefHat },
  { id: "rasoi-menu", label: "Rasoi Menu", icon: UtensilsCrossed },
  { id: "rasoi-intelligence", label: "Rasoi Intelligence", icon: BarChart3 },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const {
    state,
    activeModule,
    setActiveModule,
    feedbackModalOrder,
    closeFeedbackModal,
    markNotificationRead,
    markAllNotificationsRead,
    resetDemoData,
  } = useAppStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const activeKitchenCount = useMemo(
    () =>
      state.orders.filter(
        (o) =>
          o.status === "pending" ||
          o.status === "preparing" ||
          o.status === "ready"
      ).length,
    [state.orders]
  );

  const lowStockCount = useMemo(
    () => getInventoryAlerts(state.menuItems, state.inventory).length,
    [state.menuItems, state.inventory]
  );

  const interruptedCount = useMemo(
    () =>
      state.voiceInteractions.filter((v) => v.status === "interrupted").length,
    [state.voiceInteractions]
  );

  const unreadNotifs = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { dishes: [], orders: [] };
    const dishes = state.menuItems
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q)
      )
      .slice(0, 4);
    const orders = state.orders
      .filter(
        (o) =>
          String(o.orderNumber).includes(q) ||
          o.customerName.toLowerCase().includes(q)
      )
      .slice(0, 4);
    return { dishes, orders };
  }, [searchQuery, state.menuItems, state.orders]);

  const currentDateFormatted = useMemo(() => {
    return new Date().toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }, []);

  const handleNavClick = (mod: AppModule) => {
    setActiveModule(mod);
    setMobileMenuOpen(false);
  };

  const getModuleCount = (id: AppModule): number | null => {
    if (id === "rasoi-kitchen" && activeKitchenCount > 0)
      return activeKitchenCount;
    if (id === "rasoi-menu" && lowStockCount > 0) return lowStockCount;
    if (id === "rasoi-voice" && interruptedCount > 0) return interruptedCount;
    return null;
  };

  return (
    <div className="flex min-h-screen bg-[#0F172A] text-[#F8FAFC]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Persistent Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r border-slate-800/90 bg-[#111827] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316] font-display text-sm font-bold text-white">
                R
              </div>
              <span className="font-display text-xl font-bold tracking-tight text-[#F8FAFC]">
                RasoiFlow
              </span>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[#94A3B8]">
              One Voice. One Kitchen. Complete Control.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Main Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            const count = getModuleCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-[#F97316]/15 text-[#F97316]"
                    : "text-[#94A3B8] hover:bg-slate-800/60 hover:text-[#F8FAFC]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-[#F97316]" : "text-slate-400"
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {count !== null && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? "text-[#F97316]" : "text-slate-400"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Bottom Profile & Controls */}
        <div className="border-t border-slate-800/80 p-4 space-y-3">
          <div className="rounded-lg border border-slate-800 bg-[#0F172A]/80 p-3">
            <div className="flex items-center gap-2.5">
              <Store className="h-4 w-4 shrink-0 text-[#F97316]" />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-[#F8FAFC]">
                  {state.restaurant.name}
                </div>
                <div className="truncate text-[11px] text-[#94A3B8]">
                  {state.restaurant.outletLocation}
                </div>
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px]">
              <span className="font-medium text-amber-400">DEMO MODE</span>
              <span className="text-[#94A3B8]">LocalStorage Synced</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Data
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0F172A]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[#F8FAFC]">
                {state.restaurant.name}
              </div>
              <div className="hidden text-xs text-[#94A3B8] sm:block">
                {NAV_ITEMS.find((n) => n.id === activeModule)?.label} ·{" "}
                {currentDateFormatted}
              </div>
            </div>
          </div>

          {/* Global Search */}
          <div
            ref={searchBoxRef}
            className="relative hidden w-full max-w-sm md:block"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes or order #..."
              className="w-full rounded-lg border border-slate-800 bg-[#111827] py-1.5 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F97316] focus:outline-none"
            />
            {searchFocused && searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-11 z-40 rounded-xl border border-slate-700 bg-[#1E293B] p-2 shadow-2xl">
                {searchResults.dishes.length === 0 &&
                searchResults.orders.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-[#94A3B8]">
                    No matching dishes or orders found.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {searchResults.dishes.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[11px] font-semibold text-[#94A3B8]">
                          Menu Items
                        </div>
                        {searchResults.dishes.map((dish) => (
                          <button
                            key={dish.id}
                            type="button"
                            onMouseDown={() => {
                              setActiveModule("rasoi-menu");
                              setSearchQuery("");
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-slate-800"
                          >
                            <span className="font-medium text-[#F8FAFC]">
                              {dish.name}
                            </span>
                            <span className="font-mono text-[#94A3B8] tabular-nums">
                              {formatINR(dish.sellingPrice)} ·{" "}
                              {state.inventory[dish.id]?.availableStock ?? 0}{" "}
                              {dish.unitType}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.orders.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[11px] font-semibold text-[#94A3B8]">
                          Orders
                        </div>
                        {searchResults.orders.map((ord) => (
                          <button
                            key={ord.id}
                            type="button"
                            onMouseDown={() => {
                              setActiveModule("rasoi-kitchen");
                              setSearchQuery("");
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-slate-800"
                          >
                            <span className="font-medium text-[#F8FAFC]">
                              #{ord.orderNumber} · {ord.customerName}
                            </span>
                            <span className="font-mono text-[#94A3B8] tabular-nums">
                              {ord.status} · {formatINR(ord.totalAmount)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Demo Indicator, Notifications, User Profile */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden text-xs font-medium text-amber-400 sm:inline whitespace-nowrap">
              Demo Environment
            </span>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative rounded-lg border border-slate-800 bg-[#111827] p-2 text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
                aria-label="Open notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F97316] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                    {unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-11 z-40 w-80 rounded-xl border border-slate-700 bg-[#1E293B] shadow-2xl">
                  <div className="flex items-center justify-between border-b border-slate-700/80 px-4 py-3">
                    <span className="text-xs font-semibold text-[#F8FAFC]">
                      Operations Alerts ({unreadNotifs} unread)
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs text-[#F97316] hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-800 overflow-y-auto">
                    {state.notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-[#94A3B8]">
                        No notifications yet.
                      </div>
                    ) : (
                      state.notifications.slice(0, 10).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(n.id);
                            setActiveModule(n.module);
                            setNotifOpen(false);
                          }}
                          className={`block w-full px-4 py-3 text-left transition-colors hover:bg-slate-800/60 ${
                            n.read ? "opacity-65" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F8FAFC]">
                              {n.title}
                            </span>
                            <span className="text-[11px] text-[#94A3B8] tabular-nums">
                              {formatTimeAgo(n.timestamp)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-snug text-[#94A3B8]">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile */}
            <div className="hidden items-center gap-2.5 border-l border-slate-800 pl-3 sm:flex">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                <User className="h-4 w-4" />
              </div>
              <div className="text-left leading-tight">
                <div className="text-xs font-semibold text-[#F8FAFC] whitespace-nowrap">
                  {state.restaurant.ownerName}
                </div>
                <div className="text-[11px] text-[#94A3B8] whitespace-nowrap">
                  {state.restaurant.ownerRole}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset Demo Data?"
        description="This will restore the original Madras Spice Kitchen demo menu, 10 sellable-unit stock counts, 6 customer profiles, sample orders, and clear your local session changes."
        confirmLabel="Reset Demo Data"
        confirmTone="danger"
        onConfirm={() => {
          resetDemoData();
          setResetConfirmOpen(false);
        }}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <CustomerFeedbackModal
        open={Boolean(feedbackModalOrder)}
        order={feedbackModalOrder}
        onClose={closeFeedbackModal}
      />

      <RasoiChatbot />
    </div>
  );
};
