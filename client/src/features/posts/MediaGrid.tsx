import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { MediaItem } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Cloudinary-style URLs can be resized by inserting a transform; anything else is used as is. */
const sized = (url: string, width: number) =>
  url.includes("/upload/") && !url.includes("/upload/w_")
    ? url.replace("/upload/", `/upload/w_${width},c_limit,q_auto,f_auto/`)
    : url;

function Tile({
  item,
  index,
  onOpen,
  className,
}: {
  item: MediaItem;
  index: number;
  onOpen: (i: number) => void;
  className?: string;
}) {
  if (item.type === "video") {
    return (
      <video
        src={item.url}
        controls
        preload="metadata"
        playsInline
        className={cn("size-full bg-black object-contain", className)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(index);
      }}
      className={cn(
        "block size-full overflow-hidden bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60",
        className,
      )}
      aria-label={`Open image ${index + 1}`}
    >
      <img
        src={sized(item.url, 900)}
        alt=""
        loading="lazy"
        decoding="async"
        width={item.width}
        height={item.height}
        className="size-full object-cover transition-transform duration-300 hover:scale-[1.02]"
      />
    </button>
  );
}

/** Feed cards crop a single photo to a shape between 4:5 (tall) and 1.91:1 (wide); the post page shows it whole. */
const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** Up to 10 images in a tidy grid, or one video. Clicking an image opens a viewer with arrow keys. `detail` is the single-post page. */
export function MediaGrid({
  media,
  className,
  detail,
}: {
  media: MediaItem[];
  className?: string;
  detail?: boolean;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const images = media.filter((m) => m.type === "image");

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight")
        setOpen((i) => (i === null ? i : Math.min(images.length - 1, i + 1)));
      if (e.key === "ArrowLeft")
        setOpen((i) => (i === null ? i : Math.max(0, i - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, images.length]);

  if (media.length === 0) return null;
  const shown = media.slice(0, 4);
  const extra = media.length - shown.length;

  const single = media.length === 1 ? media[0]! : null;
  const singlePhoto = single?.type === "image" ? single : null;

  const layout =
    media.length === 1
      ? "grid-cols-1"
      : media.length === 2
        ? "grid-cols-2 aspect-[16/10]"
        : "grid-cols-2 grid-rows-2 aspect-[16/10]";
  // One photo keeps its own shape (within limits) instead of being squeezed into a fixed box.
  const ratio =
    single?.width && single.height
      ? clamp(single.width / single.height, 0.8, 1.91)
      : 16 / 10;

  const viewer = (
    <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
      <DialogContent
        className="top-0 bottom-auto left-0 grid h-dvh max-h-none max-w-none translate-x-0 translate-y-0 place-items-center overflow-hidden rounded-none border-0 bg-black/95 p-0 sm:top-0 sm:left-0 sm:h-dvh sm:max-h-none sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Image viewer</DialogTitle>
        {open !== null && images[open] && (
          <img
            src={sized(images[open].url, 1600)}
            alt=""
            className="max-h-dvh max-w-full object-contain"
          />
        )}
        {open !== null && open > 0 && (
          <button
            onClick={() => setOpen(open - 1)}
            aria-label="Previous image"
            className="absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <ChevronLeft className="size-6" />
          </button>
        )}
        {open !== null && open < images.length - 1 && (
          <button
            onClick={() => setOpen(open + 1)}
            aria-label="Next image"
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <ChevronRight className="size-6" />
          </button>
        )}
      </DialogContent>
    </Dialog>
  );

  // On the post page a single photo is shown whole, never cropped.
  if (detail && singlePhoto) {
    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(0);
          }}
          aria-label="Open image"
          className={cn(
            "mt-3 block w-full overflow-hidden rounded-2xl border bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60",
            className,
          )}
        >
          <img
            src={sized(singlePhoto.url, 1200)}
            alt=""
            decoding="async"
            width={singlePhoto.width}
            height={singlePhoto.height}
            className="mx-auto block h-auto max-h-[80dvh] w-auto max-w-full object-contain"
          />
        </button>
        {viewer}
      </>
    );
  }

  return (
    <>
      <div
        className={cn(
          "mt-3 grid gap-0.5 overflow-hidden rounded-2xl border",
          layout,
          className,
        )}
        style={media.length === 1 ? { aspectRatio: ratio } : undefined}
      >
        {shown.map((item, i) => (
          <div
            key={item.publicId + i}
            className={cn(
              "relative min-h-0",
              media.length === 3 && i === 0 && "row-span-2",
            )}
          >
            <Tile item={item} index={images.indexOf(item)} onOpen={setOpen} />
            {extra > 0 && i === shown.length - 1 && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 text-2xl font-semibold text-white">
                +{extra}
              </span>
            )}
          </div>
        ))}
      </div>

      {viewer}
    </>
  );
}
