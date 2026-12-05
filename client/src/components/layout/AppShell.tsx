import { Outlet, ScrollRestoration, useLocation } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { VerifyEmailBanner, ConnectionBanner } from "./Banners";
import { BottomNav } from "./BottomNav";
import { ComposerDialog } from "./ComposerDialog";
import { LeftNav } from "./LeftNav";
import { RealtimeProvider } from "./RealtimeProvider";
import { RightRail } from "./RightRail";

/**
 * The signed-in frame.
 *
 *   lg+  : [ nav ][ centre column (max 600px) ][ search + suggestions ]
 *   below: centre column full width + bottom bar
 *
 * The side rails are sticky and the page scrolls as a whole, so the browser's
 * own scrollbar, pull-to-refresh and scroll restoration all keep working.
 */
export function AppShell() {
  const { pathname } = useLocation();
  // Chat and the admin panel need more room than a feed column, so the right rail steps aside.
  const wide =
    pathname.startsWith("/messages") || pathname.startsWith("/admin");
  // Inside a chat thread the composer sits at the bottom of the screen, so the tab bar gets out of the way.
  const inThread = /^\/messages\/[^/]+/.test(pathname);
  // Chat fills the screen exactly (banners included) so only the message list scrolls, never the page.
  const chat = pathname.startsWith("/messages");
  // Reels fill the screen above the tab bar; only the reels scroll, never the page.
  const reels = pathname === "/reels";

  return (
    <TooltipProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-background"
      >
        Skip to content
      </a>
      <RealtimeProvider />
      <div className="mx-auto flex min-h-dvh w-full max-w-7xl justify-center">
        <LeftNav />
        <main
          id="main"
          className={cn(
            "min-h-dvh w-full min-w-0 flex-1 lg:pb-0 min-[601px]:border-x",
            reels &&
              "flex h-dvh min-h-0 flex-col overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:sticky lg:top-0",
            wide ? "max-w-250" : "max-w-150",
            inThread ? "pb-0" : "pb-[calc(4.5rem+env(safe-area-inset-bottom))]",
            chat &&
              "flex flex-col lg:sticky lg:top-0 lg:h-dvh lg:min-h-0 lg:overflow-hidden",
            inThread && "h-dvh min-h-0 overflow-hidden",
          )}
        >
          <ConnectionBanner />
          <VerifyEmailBanner />
          {chat ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <Outlet />
            </div>
          ) : (
            <Outlet />
          )}
        </main>
        {!wide && <RightRail />}
      </div>
      {!inThread && <BottomNav />}
      <ComposerDialog />
      <ScrollRestoration />
    </TooltipProvider>
  );
}
