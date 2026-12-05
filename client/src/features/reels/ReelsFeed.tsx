import {
  Clapperboard,
  Loader2,
  Plus,
  TriangleAlert,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useReels } from "@/features/posts/queries";
import { getErrorMessage } from "@/lib/api";
import { useComposer } from "@/stores/composer";
import { ReelItem } from "./ReelItem";

/**
 * The scrolling screen. Each reel is exactly as tall as the screen and snaps into place;
 * the reel that is more than 70% visible is the "active" one and the only one that plays.
 */
export function ReelsFeed() {
  const {
    data,
    isPending,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useReels();
  const openComposer = useComposer((s) => s.setOpen);
  const scroller = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Browsers only allow autoplay with the sound off, so reels start muted until you tap the speaker.
  const [muted, setMuted] = useState(true);

  const reels = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((p) => p.items) ?? []).filter(
      (p) => p.media[0]?.type === "video" && !seen.has(p.id) && seen.add(p.id),
    );
  }, [data]);

  // Which reel is on screen?
  useEffect(() => {
    const root = scroller.current;
    if (!root || reels.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting)
            setActiveId(
              (entry.target as HTMLElement).dataset["reelId"] ?? null,
            );
        }
      },
      { root, threshold: 0.7 },
    );
    root
      .querySelectorAll("[data-reel-id]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [reels]);

  const current =
    activeId && reels.some((r) => r.id === activeId)
      ? activeId
      : (reels[0]?.id ?? null);

  // Load the next page while you are still 3 reels away from the end.
  const index = reels.findIndex((r) => r.id === current);
  useEffect(() => {
    if (
      index >= 0 &&
      index >= reels.length - 3 &&
      hasNextPage &&
      !isFetchingNextPage
    )
      void fetchNextPage();
  }, [index, reels.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const step = useCallback((direction: 1 | -1) => {
    const root = scroller.current;
    if (root)
      root.scrollBy({ top: direction * root.clientHeight, behavior: "smooth" });
  }, []);

  // Desktop: arrow keys and "m".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.closest("input,textarea,select,[contenteditable],[role=dialog]")
      )
        return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "m" || e.key === "M") setMuted((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const create = (
    <Button onClick={() => openComposer(true)}>
      <Plus className="size-4" /> Create a reel
    </Button>
  );

  if (isPending) {
    return (
      <div
        className="flex min-h-0 flex-1 items-center justify-center bg-black"
        role="status"
        aria-label="Loading reels"
      >
        <Skeleton className="h-full w-full rounded-none opacity-20" />
      </div>
    );
  }
  if (isError) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Couldn't load reels"
        description={getErrorMessage(
          error,
          "Something went wrong. Check your connection and try again.",
        )}
        action={
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        }
      />
    );
  }
  if (reels.length === 0) {
    return (
      <EmptyState
        icon={Clapperboard}
        title="No reels yet"
        description="Short videos from everyone show up here. Share the first one: choose a video when you write a post."
        action={create}
      />
    );
  }

  return (
    <div className="relative min-h-0 flex-1 bg-black">
      {/* `container-type: size` lets each reel be exactly as tall as this box (100cqh), whatever the phone or window. */}
      <div
        ref={scroller}
        tabIndex={-1}
        className="absolute inset-0 snap-y snap-mandatory overflow-y-scroll overscroll-contain @container-size scrollbar-none [&::-webkit-scrollbar]:hidden"
      >
        {reels.map((post) => (
          <div key={post.id} className="h-[100cqh] shrink-0">
            <ReelItem post={post} active={post.id === current} muted={muted} />
          </div>
        ))}
        {isFetchingNextPage && (
          <div
            className="flex h-16 items-center justify-center text-white/70"
            role="status"
            aria-label="Loading more reels"
          >
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3 text-white">
        <h1 className="pt-safe text-lg font-semibold drop-shadow">Reels</h1>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            onClick={() => setMuted((v) => !v)}
            aria-pressed={!muted}
            aria-label={muted ? "Turn sound on" : "Turn sound off"}
            className="flex size-10 items-center justify-center rounded-full bg-black/40 backdrop-blur-sm"
          >
            {muted ? (
              <VolumeX className="size-5" />
            ) : (
              <Volume2 className="size-5" />
            )}
          </button>
          <button
            onClick={() => openComposer(true)}
            aria-label="Create a reel"
            className="flex size-10 items-center justify-center rounded-full bg-black/40 backdrop-blur-sm"
          >
            <Plus className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
