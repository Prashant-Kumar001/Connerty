import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { isVideo, validateMediaFile } from '@/lib/upload';

export interface Attachment {
  id: string;
  file: File;
  previewUrl: string;
  kind: 'image' | 'video';
}

const MAX_IMAGES = 10;

/** Files chosen for a post: up to 10 images or a single video. Previews are revoked when removed or unmounted. */
export function useAttachments() {
  const [items, setItems] = useState<Attachment[]>([]);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const live = urls.current;
    return () => { for (const url of live) URL.revokeObjectURL(url); live.clear(); };
  }, []);

  // Selection logic runs outside a state updater: updaters re-run in StrictMode, which would double the toasts and leak preview URLs.
  const latest = useRef<Attachment[]>([]);
  const commit = (next: Attachment[]) => { latest.current = next; setItems(next); };

  const add = useCallback((files: File[]) => {
    let next = [...latest.current];
    for (const file of files) {
      const problem = validateMediaFile(file);
      if (problem) { toast.error(problem); continue; }
      const kind = isVideo(file) ? 'video' : 'image';
      if (kind === 'video' && next.length > 0) { toast.error('A post can have one video, or up to 10 images, not both.'); continue; }
      if (kind === 'image' && next.some((a) => a.kind === 'video')) { toast.error('Remove the video first to add images.'); continue; }
      if (next.length >= MAX_IMAGES) { toast.error('You can attach up to 10 images.'); break; }
      const previewUrl = URL.createObjectURL(file);
      urls.current.add(previewUrl);
      next = [...next, { id: crypto.randomUUID(), file, previewUrl, kind }];
    }
    commit(next);
  }, []);

  const remove = useCallback((id: string) => {
    const gone = latest.current.find((a) => a.id === id);
    if (gone) { URL.revokeObjectURL(gone.previewUrl); urls.current.delete(gone.previewUrl); }
    commit(latest.current.filter((a) => a.id !== id));
  }, []);

  const clear = useCallback(() => {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
    commit([]);
  }, []);

  return { items, add, remove, clear };
}
