import { Bell, Clapperboard, Compass, House, MessageCircle, Plus } from "lucide-react";
import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useComposer } from "@/stores/composer";
import { useRealtime } from "@/stores/realtime";
import { CountBadge } from "./CountBadge";

/** Phone navigation: five thumb-reach targets, with Post in the middle. Hidden from lg up. */
export function BottomNav() {
  const openComposer = useComposer((s) => s.setOpen);
  const unreadNotifications = useRealtime((s) => s.unreadNotifications);
  const unreadMessages = useRealtime((s) => s.unreadMessages);

  const tab = (
    to: string,
    label: string,
    Icon: typeof House,
    count = 0,
    end = false,
  ) => (
    <NavLink
      to={to}
      end={end}
      aria-label={count > 0 ? `${label}, ${count} unread` : label}
      className={({ isActive }) =>
        cn(
          "relative flex h-14 flex-1 items-center justify-center transition-colors",
          isActive ? "text-foreground" : "text-muted-foreground",
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span className="absolute top-0 h-0.75 w-8 rounded-b-full bg-primary" />
          )}
          <span className="relative">
            <Icon className="size-6.5" strokeWidth={isActive ? 2.6 : 1.9} />
            {count > 0 && (
              <CountBadge
                count={count}
                className="absolute -top-1.5 -right-2.5"
              />
            )}
          </span>
        </>
      )}
    </NavLink>
  );

  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-background/92 backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-center">
        {tab("/", "Home", House, 0, true)}
        {tab("/explore", "Explore", Compass)}
        {tab("/reels", "Reels", Clapperboard)}
        <button
          onClick={() => openComposer(true)}
          aria-label="New post"
          className="mx-1 flex h-11 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform active:scale-95"
        >
          <Plus className="size-6" strokeWidth={2.8} />
        </button>
        {tab("/notifications", "Notifications", Bell, unreadNotifications)}
        {tab("/messages", "Messages", MessageCircle, unreadMessages)}
      </div>
    </nav>
  );
}
