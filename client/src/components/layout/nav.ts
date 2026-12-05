import {
  Bell,
  Bookmark,
  Clapperboard,
  Compass,
  House,
  MessageCircle,
  Settings,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/types";

export interface NavEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Which live counter shows on this item. */
  badge?: "notifications" | "messages";
  /** Only these roles see the item. */
  roles?: Role[];
  /** Match only the exact path (needed for "/"). */
  end?: boolean;
}

/** `profilePath` is the signed-in user's own page. */
export function buildNav(profilePath: string): NavEntry[] {
  return [
    { to: "/", label: "Home", icon: House, end: true },
    { to: "/explore", label: "Explore", icon: Compass },
    { to: "/reels", label: "Reels", icon: Clapperboard },
    {
      to: "/notifications",
      label: "Notifications",
      icon: Bell,
      badge: "notifications",
    },
    {
      to: "/messages",
      label: "Messages",
      icon: MessageCircle,
      badge: "messages",
    },
    { to: "/bookmarks", label: "Bookmarks", icon: Bookmark },
    { to: profilePath, label: "Profile", icon: UserRound },
    { to: "/settings", label: "Settings", icon: Settings },
    {
      to: "/admin",
      label: "Admin",
      icon: ShieldCheck,
      roles: ["admin", "moderator"],
    },
  ];
}
