import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { patchPost, postKeys, prependPost } from '@/features/posts/cache';
import { PostContent } from '@/features/posts/PostContent';
import { useAttachments } from '@/features/posts/useAttachments';
import { useHashtagSuggest } from '@/features/posts/useHashtagSuggest';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import type { PostVisibility, PostView } from '@/lib/types';
import { ACCEPT_MEDIA, uploadMedia } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useComposer, type ComposerMode } from '@/stores/composer';

const MAX = 1000;

const TITLES: Record<ComposerMode['kind'], string> = { new: 'New post', quote: 'Quote post', edit: 'Edit post' };
const SUBMIT: Record<ComposerMode['kind'], string> = { new: 'Post', quote: 'Post', edit: 'Save changes' };

/** Dialog shell. The form inside is remounted for every open, so no state leaks between posts. */
export function ComposerDialog() {
  const open = useComposer((s) => s.open);
  const mode = useComposer((s) => s.mode);
  const session = useComposer((s) => s.session);
  const close = () => useComposer.setState({ open: false });
  const user = useAuth((s) => s.user);
  if (!user) return null;

  return (
    <ComposerForm key={session} open={open} mode={mode} onClose={close} />
  );
}

function ComposerForm({ open, mode, onClose }: { open: boolean; mode: ComposerMode; onClose: () => void }) {
  const user = useAuth((s) => s.user)!;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const editing = mode.kind === 'edit' ? mode.post : null;
  const quoted = mode.kind === 'quote' ? mode.post : null;

  const [text, setText] = useState(editing?.content ?? '');
  const [caret, setCaret] = useState(0);
  const [visibility, setVisibility] = useState<PostVisibility>(editing?.visibility ?? 'public');
  const [commentsOff, setCommentsOff] = useState(editing?.commentsDisabled ?? false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const attachments = useAttachments();
  const listId = useId();
  const { active, suggestions } = useHashtagSuggest(text, caret);

  const remaining = MAX - text.length;
  const hasMedia = attachments.items.length > 0;
  const dirty = text.trim() !== (editing?.content ?? '') || hasMedia || (editing ? visibility !== editing.visibility || commentsOff !== editing.commentsDisabled : false);
  const canSubmit = !busy && remaining >= 0 && (editing ? dirty && (text.trim().length > 0 || editing.media.length > 0) : text.trim().length > 0 || hasMedia);
  const canAttach = mode.kind === 'new';

  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  const completeTag = (tag: string) => {
    if (!active) return;
    const next = `${text.slice(0, active.start)}#${tag} ${text.slice(caret)}`;
    const pos = active.start + tag.length + 2;
    setText(next);
    setHighlight(0);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      const content = text.trim();
      let post: PostView;

      if (editing) {
        post = (await api.patch<{ post: PostView }>(`/posts/${editing.id}`, { content, visibility, commentsDisabled: commentsOff })).data.post;
        patchPost(queryClient, post.id, () => post);
        toast.success('Changes saved');
      } else if (quoted) {
        post = (await api.post<{ post: PostView }>(`/posts/${quoted.id}/repost`, { content })).data.post;
        void queryClient.invalidateQueries({ queryKey: postKeys.all });
        toast.success('Posted', { action: { label: 'View', onClick: () => navigate(`/post/${post.id}`) } });
      } else {
        let media: Awaited<ReturnType<typeof uploadMedia>> = [];
        if (hasMedia) {
          setProgress(0);
          media = await uploadMedia(attachments.items.map((a) => a.file), 'post', setProgress);
        }
        post = (await api.post<{ post: PostView }>('/posts', { content, media, visibility, ...(commentsOff ? { commentsDisabled: true } : {}) })).data.post;
        prependPost(queryClient, post, user.username);
        void queryClient.invalidateQueries({ queryKey: postKeys.feed('trending') });
        toast.success('Posted', { action: { label: 'View', onClick: () => navigate(`/post/${post.id}`) } });
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') toast.error('Verify your email to post', { description: 'Use the banner at the top to resend the link.' });
      else if (err instanceof ApiError && err.code === 'UPLOADS_DISABLED') toast.error('Photo and video uploads are off on this server', { description: 'Remove the attachments to post text only.' });
      else toast.error(getErrorMessage(err, "Couldn't publish your post."));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void submit(); return; }
    if (suggestions.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => (h + 1) % suggestions.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const pick = suggestions[highlight] ?? suggestions[0]; if (pick) completeTag(pick.tag); }
    else if (e.key === 'Escape') { e.stopPropagation(); setCaret(0); }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!canAttach) return;
    const files = [...e.clipboardData.files];
    if (files.length) { e.preventDefault(); attachments.add(files); }
  };

  const onDrop = (e: React.DragEvent) => {
    if (!canAttach) return;
    e.preventDefault();
    setDragging(false);
    attachments.add([...e.dataTransfer.files]);
  };

  const left = remaining <= 100 ? `${remaining} left` : `${text.length} / ${MAX}`;

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => (o ? undefined : requestClose())}>
        <DialogContent aria-describedby="composer-desc" onInteractOutside={(e) => dirty && e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{TITLES[mode.kind]}</DialogTitle>
            <DialogDescription id="composer-desc" className="sr-only">Write something to share.</DialogDescription>
          </DialogHeader>

          <div
            className={cn('relative flex gap-3 rounded-xl', dragging && 'bg-primary/10 ring-2 ring-primary/60')}
            onDragOver={(e) => { if (canAttach) { e.preventDefault(); setDragging(true); } }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <UserAvatar name={user.name} src={user.avatar?.url} size="md" />
            <div className="relative min-w-0 flex-1">
              <Textarea
                ref={textarea}
                autoFocus
                value={text}
                onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); setHighlight(0); }}
                onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                placeholder={quoted ? 'Add your thoughts' : "What's happening?"}
                aria-label="Post text"
                role="combobox"
                aria-expanded={suggestions.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                className="min-h-28 border-0 px-0 text-lg shadow-none focus-visible:ring-0"
              />
              {suggestions.length > 0 && (
                <ul id={listId} role="listbox" aria-label="Hashtag suggestions" className="absolute top-full left-0 z-10 mt-1 w-64 overflow-hidden rounded-xl border bg-popover py-1 shadow-lg">
                  {suggestions.map((s, i) => (
                    <li key={s.tag} role="option" aria-selected={i === highlight}>
                      <button
                        type="button"
                        tabIndex={-1}
                        onMouseDown={(e) => { e.preventDefault(); completeTag(s.tag); }}
                        className={cn('flex w-full items-center justify-between px-3 py-2 text-left text-sm', i === highlight && 'bg-accent')}
                      >
                        <span className="font-medium">#{s.tag}</span>
                        <span className="tnum text-xs text-muted-foreground">{s.count} {s.count === 1 ? 'post' : 'posts'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {quoted && (
            <div className="rounded-xl border p-3 text-sm">
              <p className="font-semibold">{quoted.author.name} <span className="font-normal text-muted-foreground">@{quoted.author.username}</span></p>
              <PostContent text={quoted.content} className="mt-1 line-clamp-4" />
            </div>
          )}

          {attachments.items.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Attachments">
              {attachments.items.map((a) => (
                <li key={a.id} className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                  {a.kind === 'image' ? <img src={a.previewUrl} alt="" className="size-full object-cover" /> : <video src={a.previewUrl} muted className="size-full object-cover" />}
                  <button type="button" onClick={() => attachments.remove(a.id)} disabled={busy} aria-label={`Remove ${a.file.name}`} className="absolute top-1 right-1 rounded-full bg-black/65 p-1 text-white hover:bg-black/80">
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {progress !== null && (
            <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading" className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
            </div>
          )}
          {editing && editing.media.length > 0 && <p className="text-[13px] text-muted-foreground">Photos and videos can't be changed after posting.</p>}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
            {canAttach && (
              <>
                <input ref={fileInput} type="file" accept={ACCEPT_MEDIA} multiple hidden onChange={(e) => { attachments.add([...(e.target.files ?? [])]); e.target.value = ''; }} />
                <Button type="button" variant="ghost" size="icon" aria-label="Add photos or video" onClick={() => fileInput.current?.click()} disabled={busy} className="-ml-2 text-link">
                  <ImagePlus className="size-5" />
                </Button>
              </>
            )}
            {!quoted && (
              <Select aria-label="Who can see this post" value={visibility} onChange={(e) => setVisibility(e.target.value as PostVisibility)} disabled={busy} className="h-8">
                <option value="public">Everyone</option>
                <option value="followers">Followers</option>
                <option value="private">Only me</option>
              </Select>
            )}
            {!quoted && (
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Switch checked={commentsOff} onCheckedChange={setCommentsOff} disabled={busy} aria-label="Turn off comments" />
                No comments
              </label>
            )}
            <span className={cn('tnum ml-auto text-sm', remaining < 0 ? 'font-semibold text-destructive' : remaining <= 50 ? 'text-foreground' : 'text-muted-foreground')} aria-live="polite">{left}</span>
            <Button onClick={() => void submit()} disabled={!canSubmit}>
              {busy && <Loader2 className="animate-spin" />}
              {SUBMIT[mode.kind]}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Discard this post?"
        description="What you've written and attached will be lost."
        confirmLabel="Discard"
        destructive
        onConfirm={() => { setConfirmDiscard(false); onClose(); }}
      />
    </>
  );
}
