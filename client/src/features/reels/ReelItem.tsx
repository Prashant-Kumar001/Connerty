import { Heart, MessageCircle, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { UserAvatar } from "@/components/common/UserAvatar";
import { VerifiedBadge } from "@/components/common/VerifiedBadge";
import { useToggleLike } from "@/features/posts/mutations";
import { PostContent } from "@/features/posts/PostContent";
import type { PostView } from "@/lib/types";
import { cn, formatCount } from "@/lib/utils";

/** First frame of a Cloudinary video as a picture, so the screen is never black while the video loads. */
function posterOf(url: string): string | undefined {
  if (!url.includes("/video/upload/")) return undefined;
  return url
    .replace("/video/upload/", "/video/upload/so_0,f_jpg,q_auto,w_720/")
    .replace(/\.[a-z0-9]+$/i, ".jpg");
}

interface ReelItemProps {
  post: PostView;
  /** True for the one reel that is on screen: only that one plays. */
  active: boolean;
  muted: boolean;
}

/** One full-screen reel: the video, a tap to pause, a double-tap to like, and the author + caption on top. */
export function ReelItem({ post, active, muted }: ReelItemProps) {
  const media = post.media[0]!;
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tapTimer = useRef<number | undefined>(undefined);
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [burst, setBurst] = useState(0);
  const like = useToggleLike();

  // A reel you scrolled away from starts fresh next time.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setPaused(false);
  }

  const playing = active && !paused;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted;
    if (playing)
      void el.play().catch(() => undefined); // the browser may block sound before the first tap
    else {
      el.pause();
      if (!active) el.currentTime = 0;
    }
  }, [playing, active, muted]);

  useEffect(() => () => window.clearTimeout(tapTimer.current), []);

  const onTap = () => {
    if (tapTimer.current !== undefined) {
      // Second tap inside 250ms: like it.
      window.clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      if (!post.viewer.liked) like.mutate(post);
      setBurst((n) => n + 1);
      return;
    }
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = undefined;
      setPaused((p) => !p);
    }, 250);
  };

  const fillScreen = (media.height ?? 0) >= (media.width ?? 0); // portrait videos fill; wide ones keep their shape

  return (
    <section
      data-reel-id={post.id}
      aria-label={`Reel by ${post.author.name}`}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black"
    >
      <video
        ref={videoRef}
        src={media.url}
        poster={posterOf(media.url)}
        loop
        muted
        playsInline
        preload={active ? "auto" : "metadata"}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (barRef.current && el.duration)
            barRef.current.style.width = `${(el.currentTime / el.duration) * 100}%`;
        }}
        className={cn(
          "absolute inset-0 size-full",
          fillScreen ? "object-cover" : "object-contain",
        )}
      />

      <button
        onClick={onTap}
        aria-label={playing ? "Pause reel" : "Play reel"}
        className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
      />

      {active && paused && (
        <span className="pointer-events-none absolute top-1/2 left-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white">
          <Play className="size-8 fill-white" />
        </span>
      )}
      {burst > 0 && (
        <Heart
          key={burst}
          aria-hidden
          className="reel-burst pointer-events-none absolute top-1/2 left-1/2 size-24 -translate-x-1/2 -translate-y-1/2 fill-white text-white drop-shadow-lg"
        />
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-black/75 to-transparent" />

      <div className="absolute right-3 bottom-8 flex flex-col items-center gap-5 text-white">
        <button
          onClick={() => like.mutate(post)}
          aria-pressed={post.viewer.liked}
          aria-label={post.viewer.liked ? "Unlike" : "Like"}
          className="flex flex-col items-center gap-1 drop-shadow"
        >
          <Heart
            className={cn(
              "size-8 transition-transform active:scale-90",
              post.viewer.liked && "fill-red-500 text-red-500",
            )}
          />
          <span className="text-xs font-medium">
            {formatCount(post.likesCount)}
          </span>
        </button>
        <Link
          to={`/post/${post.id}`}
          aria-label="Open comments"
          className="flex flex-col items-center gap-1 drop-shadow"
        >
          <MessageCircle className="size-8" />
          <span className="text-xs font-medium">
            {formatCount(post.commentsCount)}
          </span>
        </Link>
      </div>

      <div className="absolute right-20 bottom-8 left-4 grid gap-2 text-white">
        <Link
          to={`/${post.author.username}`}
          className="flex w-fit max-w-full items-center gap-2.5"
        >
          <UserAvatar
            name={post.author.name}
            src={post.author.avatarUrl}
            size="sm"
          />
          <span className="truncate text-[15px] font-semibold drop-shadow">
            @{post.author.username}
          </span>
          {post.author.isVerified && <VerifiedBadge />}
        </Link>
        {post.content && (
          <div className="text-sm leading-snug drop-shadow">
            <PostContent
              text={post.content}
              className={cn(
                "text-sm [&_a]:text-white [&_a]:underline",
                !expanded && "line-clamp-2",
              )}
            />
            {post.content.length > 90 && (
              <button
                onClick={() => setExpanded((v) => !v)}
                className="mt-0.5 text-xs font-semibold text-white/80"
              >
                {expanded ? "less" : "more"}
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className="absolute inset-x-0 bottom-0 h-0.75 bg-white/25"
        aria-hidden
      >
        <div ref={barRef} className="h-full w-0 bg-white" />
      </div>
    </section>
  );
}
