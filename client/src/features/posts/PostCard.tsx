import {
  Bookmark,
  Heart,
  MessageCircle,
  Pin,
  Quote,
  Repeat2,
  Share,
  Lock,
  Users,
} from "lucide-react";
import { memo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/UserAvatar";
import { VerifiedBadge } from "@/components/common/VerifiedBadge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PostView } from "@/lib/types";
import { cn, formatCount, timeAgo } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useComposer } from "@/stores/composer";
import { MediaGrid } from "./MediaGrid";
import { useToggleBookmark, useToggleLike, useToggleRepost } from "./mutations";
import { PostContent } from "./PostContent";
import { PostMenu } from "./PostMenu";

function Meta({ post, className }: { post: PostView; className?: string }) {
  return (
    <div
      className={cn("flex min-w-0 items-center gap-1.5 text-[15px]", className)}
    >
      <Link
        to={`/${post.author.username}`}
        className="flex min-w-0 items-center gap-1 font-semibold hover:underline"
      >
        <span className="truncate">{post.author.name}</span>
        {post.author.isVerified && <VerifiedBadge />}
      </Link>
      <Link
        to={`/${post.author.username}`}
        className="truncate text-muted-foreground"
      >
        @{post.author.username}
      </Link>
      <span className="text-muted-foreground" aria-hidden>
        ·
      </span>
      <Link
        to={`/post/${post.id}`}
        className="tnum shrink-0 text-muted-foreground hover:underline"
        title={new Date(post.createdAt).toLocaleString()}
      >
        {timeAgo(post.createdAt)}
      </Link>
      {post.visibility !== "public" && (
        <span
          className="shrink-0 text-muted-foreground"
          title={
            post.visibility === "followers" ? "Followers only" : "Only you"
          }
        >
          {post.visibility === "followers" ? (
            <Users className="size-3.5" />
          ) : (
            <Lock className="size-3.5" />
          )}
          <span className="sr-only">
            {post.visibility === "followers" ? "Followers only" : "Only you"}
          </span>
        </span>
      )}
      {post.isEdited && (
        <span className="shrink-0 text-[13px] text-muted-foreground">
          (edited)
        </span>
      )}
    </div>
  );
}

/** A quoted post, embedded inside another post. */
function QuotedPost({ post }: { post: PostView }) {
  return (
    <Link
      to={`/post/${post.id}`}
      onClick={(e) => e.stopPropagation()}
      className="mt-3 block rounded-2xl border p-3 transition-colors hover:bg-accent/40"
    >
      <div className="flex items-center gap-2">
        <UserAvatar
          name={post.author.name}
          src={post.author.avatarUrl}
          size="xs"
        />
        <Meta post={post} />
      </div>
      <PostContent text={post.content} className="mt-1.5 line-clamp-6" />
      {post.media.length > 0 && (
        <MediaGrid media={post.media} className="mt-2" />
      )}
    </Link>
  );
}

interface ActionProps {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active?: boolean;
  tone: "like" | "repost" | "neutral";
  onClick?: () => void;
  pressed?: boolean;
}

function Action({
  icon,
  label,
  count,
  active,
  tone,
  onClick,
  pressed,
}: ActionProps) {
  const tones = {
    like: active ? "text-like" : "hover:text-like hover:bg-like/10",
    repost: active ? "text-online" : "hover:text-online hover:bg-online/10",
    neutral: active ? "text-link" : "hover:text-foreground hover:bg-accent",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "group -ml-2 flex h-9 items-center gap-1.5 rounded-full px-2 text-[13px] text-muted-foreground transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
        tones,
      )}
    >
      {icon}
      {count !== undefined && count > 0 && (
        <span className="tnum">{formatCount(count)}</span>
      )}
    </button>
  );
}

function PostActions({ post }: { post: PostView }) {
  const navigate = useNavigate();
  const signedIn = useAuth((s) => s.status === "authenticated");
  const openQuote = useComposer((s) => s.openQuote);
  const like = useToggleLike();
  const bookmark = useToggleBookmark();
  const repost = useToggleRepost();
  const canRepost = post.visibility === "public" && !post.viewer.isAuthor;
  const needSignIn = () =>
    navigate("/login", { state: { from: `/post/${post.id}` } });

  const share = async () => {
    const url = `${window.location.origin}/post/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch {
      /* the share sheet was dismissed */
    }
  };

  return (
    <div
      className="mt-2 flex items-center justify-between pr-2"
      role="group"
      aria-label="Post actions"
    >
      <Action
        tone="neutral"
        label={`Comments: ${post.commentsCount}`}
        count={post.commentsCount}
        icon={<MessageCircle className="size-4.5" />}
        onClick={() =>
          navigate(`/post/${post.id}`, { state: { focusReply: true } })
        }
      />

      {canRepost ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Repost options. ${post.repostsCount} reposts`}
              className={cn(
                "-ml-2 flex h-9 items-center gap-1.5 rounded-full px-2 text-[13px] transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
                post.viewer.reposted
                  ? "text-online"
                  : "text-muted-foreground hover:bg-online/10 hover:text-online",
              )}
            >
              <Repeat2 className="size-5" />
              {post.repostsCount > 0 && (
                <span className="tnum">{formatCount(post.repostsCount)}</span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            <DropdownMenuItem
              onSelect={() => (signedIn ? repost.mutate(post) : needSignIn())}
            >
              <Repeat2 /> {post.viewer.reposted ? "Undo repost" : "Repost"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => (signedIn ? openQuote(post) : needSignIn())}
            >
              <Quote /> Quote post
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Action
          tone="repost"
          label={`Reposts: ${post.repostsCount}`}
          count={post.repostsCount}
          icon={<Repeat2 className="size-5" />}
        />
      )}

      <Action
        tone="like"
        active={post.viewer.liked}
        pressed={post.viewer.liked}
        label={post.viewer.liked ? "Unlike" : "Like"}
        count={post.likesCount}
        icon={
          <Heart
            className={cn(
              "size-4.5 transition-transform",
              post.viewer.liked && "scale-110 fill-current",
            )}
          />
        }
        onClick={() => (signedIn ? like.mutate(post) : needSignIn())}
      />

      <Action
        tone="neutral"
        active={post.viewer.bookmarked}
        pressed={post.viewer.bookmarked}
        label={post.viewer.bookmarked ? "Remove bookmark" : "Bookmark"}
        icon={
          <Bookmark
            className={cn(
              "size-4.5",
              post.viewer.bookmarked && "fill-current",
            )}
          />
        }
        onClick={() => (signedIn ? bookmark.mutate(post) : needSignIn())}
      />

      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label="Share"
        onClick={() => void share()}
      >
        <Share className="size-4.5" />
      </Button>
    </div>
  );
}

interface PostCardProps {
  post: PostView;
  /** On the post's own page: bigger text, no click-through, no top divider padding differences. */
  detail?: boolean;
  onDeleted?: () => void;
}

function PostCardImpl({ post, detail, onDeleted }: PostCardProps) {
  const navigate = useNavigate();
  const isPlainRepost = post.repostOf !== null && post.content === "";
  // A plain repost shows the original post, with a "reposted by" line above it.
  const shown = isPlainRepost ? post.repostOf! : post;
  const quoted = !isPlainRepost ? post.repostOf : null;

  const open = (e: React.MouseEvent) => {
    if (detail || window.getSelection()?.toString()) return;
    if (
      (e.target as HTMLElement).closest(
        "a,button,video,[role=menuitem],[role=dialog]",
      )
    )
      return;
    navigate(`/post/${shown.id}`);
  };

  return (
    <article
      onClick={open}
      aria-label={`Post by ${shown.author.name}`}
      className={cn(
        "border-b px-4 pt-3 pb-2 transition-colors",
        !detail && "cursor-pointer hover:bg-accent/30",
      )}
    >
      {post.isPinned && !isPlainRepost && (
        <p className="mb-1 ml-13 flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
          <Pin className="size-3.5" /> Pinned
        </p>
      )}
      {isPlainRepost && (
        <p className="mb-1 ml-13 flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
          <Repeat2 className="size-3.5" />
          <Link to={`/${post.author.username}`} className="hover:underline">
            {post.viewer.isAuthor ? "You" : post.author.name} reposted
          </Link>
        </p>
      )}

      <div className="flex gap-3">
        <Link
          to={`/${shown.author.username}`}
          className="shrink-0 self-start"
          aria-label={`${shown.author.name}'s profile`}
        >
          <UserAvatar
            name={shown.author.name}
            src={shown.author.avatarUrl}
            size="md"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <Meta post={shown} className="h-6 pt-0.5" />
            <PostMenu
              post={isPlainRepost && !post.viewer.isAuthor ? shown : post}
              {...(onDeleted ? { onDeleted } : {})}
            />
          </div>
          <PostContent
            text={shown.content}
            className={detail ? "text-[17px]" : undefined}
          />
          {shown.media.length > 0 && (
            <MediaGrid
              media={shown.media}
              {...(detail ? { detail: true } : {})}
            />
          )}
          {quoted && <QuotedPost post={quoted} />}
          <PostActions post={shown} />
        </div>
      </div>
    </article>
  );
}

export const PostCard = memo(PostCardImpl);
