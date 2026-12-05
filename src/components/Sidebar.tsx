import { BarChart3, BookOpen, Calculator, MessageSquare, PanelLeftClose, PanelLeftOpen, RotateCcw, Settings, Map as MapIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useStore, type View } from "@/lib/store";
import { dueConcepts } from "@/lib/learning";
import { cx } from "@/lib/util";
import { Logo } from "./Logo";
import { Bot } from "./Bot";

function NavItem({ icon, label, active, onClick, badge, collapsed, tour }: { icon: ReactNode; label: string; active?: boolean; onClick: () => void; badge?: ReactNode; collapsed: boolean; tour?: string }) {
  return (
    <button
      onClick={onClick}
      data-tour={tour}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={cx(
        "group relative flex h-12 w-full items-center gap-3.5 rounded-2xl border-2 px-3 text-[15px] font-bold tracking-wide transition-colors",
        active ? "border-accent/60 bg-accent/12 text-ink" : "border-transparent text-dim hover:bg-hover hover:text-ink",
        collapsed && "justify-center px-0",
      )}
    >
      <span className={cx("flex h-7 w-7 shrink-0 items-center justify-center", active ? "text-accent-2" : "")}>{icon}</span>
      {!collapsed && <span className="min-w-0 flex-1 truncate text-left uppercase">{label}</span>}
      {badge != null && (
        <span className={cx("flex h-5 min-w-5 items-center justify-center rounded-full bg-bad px-1.5 text-[11px] font-bold text-white", collapsed && "absolute right-1 top-1")}>{badge}</span>
      )}
    </button>
  );
}

export function Sidebar() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const collapsed = useStore((s) => s.sidebarCollapsed);
  const set = useStore((s) => s.set);
  const calcOpen = useStore((s) => s.calcOpen);
  const companion = useStore((s) => s.data.settings.settings.companion);
  const due = useStore((s) => dueConcepts(s.data.model).length);

  const items: { id: View; label: string; icon: ReactNode; badge?: ReactNode }[] = [
    { id: "learn", label: "Learn", icon: <MapIcon size={22} /> },
    { id: "review", label: "Review", icon: <RotateCcw size={22} />, badge: due ? (due > 99 ? "99+" : due) : undefined },
    { id: "chat", label: "Chat", icon: <MessageSquare size={22} /> },
    { id: "knowledge", label: "Knowledge", icon: <BookOpen size={22} /> },
    { id: "progress", label: "Progress", icon: <BarChart3 size={22} /> },
    { id: "bot", label: "My bot", icon: <Bot companion={companion} size={26} float={false} /> },
  ];

  return (
    <aside className={cx("flex h-full shrink-0 flex-col border-r border-line-soft bg-side transition-[width] duration-200", collapsed ? "w-[76px]" : "w-60")}>
      <div className="drag flex h-[max(56px,var(--titlebar-h))] shrink-0 items-center gap-2.5 pl-[max(20px,var(--titlebar-left))] pr-5">
        <Logo size={26} />
        {!collapsed && <span className="text-[19px] font-extrabold tracking-tight">teach me</span>}
      </div>
      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
        {items.map((it) => (
          <NavItem key={it.id} {...it} tour={it.id} active={view === it.id} collapsed={collapsed} onClick={() => setView(it.id)} />
        ))}
      </nav>
      <div className="flex flex-col gap-1 border-t border-line-soft px-3 py-3">
        <NavItem collapsed={collapsed} icon={<Calculator size={20} />} label="Calculator" active={calcOpen} onClick={() => set({ calcOpen: !calcOpen })} />
        <NavItem collapsed={collapsed} tour="settings" icon={<Settings size={20} />} label="Settings" active={view === "settings"} onClick={() => setView("settings")} />
        <NavItem
          collapsed={collapsed}
          icon={collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          label={collapsed ? "Expand" : "Collapse"}
          onClick={() => set({ sidebarCollapsed: !collapsed })}
        />
      </div>
    </aside>
  );
}
