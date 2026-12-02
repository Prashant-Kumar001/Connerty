import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Loader2, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { MessageView } from '@/lib/types';
import { ACCEPT_MEDIA, isVideo, uploadMedia, validateMediaFile } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { patchConversation, patchMessages } from './cache';
import { sendMessage } from './send';

const MAX_LENGTH = 2000;
const MAX_FILES = 4;
const TYPING_IDLE_MS = 3000;
const TYPING_REFRESH_MS = 2500;

interface Pending { id: string; file: File; previewUrl: string }

interface MessageComposerProps {
  conversationId: string;
  partnerName: string;
  replyingTo: MessageView | null;
  editing: MessageView | null;
  onClearContext: () => void;
}

export function MessageComposer({ conversationId, partnerName, replyingTo, editing, onClearContext }: MessageComposerProps) {
  const queryClient = useQueryClient();
  const meId = useAuth((s) => s.user?.id);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());
  const typingState = useRef<{ active: boolean; lastSent: number; timer?: ReturnType<typeof setTimeout> }>({ active: false, lastSent: 0 });

  const stopTyping = () => {
    const s = typingState.current;
    clearTimeout(s.timer);
    if (s.active) {
      s.active = false;
      const socket = getSocket();
      if (socket.connected) socket.emit('typing:stop', { conversationId });
    }
  };

  const notifyTyping = () => {
    const s = typingState.current;
    const socket = getSocket();
    if (!socket.connected) return;
    const now = Date.now();
    if (!s.active || now - s.lastSent > TYPING_REFRESH_MS) {
      s.active = true;
      s.lastSent = now;
      socket.emit('typing:start', { conversationId });
    }
    clearTimeout(s.timer);
    s.timer = setTimeout(stopTyping, TYPING_IDLE_MS);
  };

  // The thread remounts per conversation (keyed), so this cleanup runs when you leave one.
  useEffect(() => {
    const live = urls.current;
    return () => {
      stopTyping();
      for (const url of live) URL.revokeObjectURL(url);
      live.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Entering edit mode loads the message into the box; reply mode just focuses it.
  useEffect(() => {
    if (editing) setText(editing.content);
    if (editing || replyingTo) input.current?.focus();
  }, [editing, replyingTo]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const addFiles = (list: FileList | File[]) => {
    const next = [...files];
    for (const file of Array.from(list)) {
      const problem = validateMediaFile(file);
      if (problem) { toast.error(problem); continue; }
      if (next.length >= MAX_FILES) { toast.error(`You can attach up to ${MAX_FILES} files.`); break; }
      const previewUrl = URL.createObjectURL(file);
      urls.current.add(previewUrl);
      next.push({ id: crypto.randomUUID(), file, previewUrl });
    }
    setFiles(next);
  };

  const removeFile = (id: string) => {
    const gone = files.find((f) => f.id === id);
    if (gone) { URL.revokeObjectURL(gone.previewUrl); urls.current.delete(gone.previewUrl); }
    setFiles((cur) => cur.filter((f) => f.id !== id));
  };

  const trimmed = text.trim();
  const canSend = !busy && (editing ? trimmed.length > 0 && trimmed !== editing.content : trimmed.length > 0 || files.length > 0) && text.length <= MAX_LENGTH;

  const reset = () => {
    setText('');
    for (const f of files) { URL.revokeObjectURL(f.previewUrl); urls.current.delete(f.previewUrl); }
    setFiles([]);
    onClearContext();
  };

  const submit = async () => {
    if (!canSend) return;
    stopTyping();

    if (editing) {
      setBusy(true);
      try {
        const { data } = await api.patch<{ message: MessageView }>(`/chat/messages/${editing.id}`, { content: trimmed });
        patchMessages(queryClient, conversationId, (m) => (m.id === editing.id ? { ...m, ...data.message } : m));
        patchConversation(queryClient, conversationId, (c) => (c.lastMessage?.id === editing.id ? { ...c, lastMessage: { ...c.lastMessage, ...data.message } } : c));
        reset();
      } catch (err) {
        toast.error(getErrorMessage(err, "Couldn't edit that message."));
      } finally {
        setBusy(false);
      }
      return;
    }

    let attachments: { url: string; publicId: string; type: 'image' | 'video' }[] = [];
    if (files.length > 0) {
      setBusy(true);
      try {
        attachments = (await uploadMedia(files.map((f) => f.file), 'message')).map(({ url, publicId, type }) => ({ url, publicId, type }));
      } catch (err) {
        toast.error(getErrorMessage(err, "Couldn't upload your files."));
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    const content = trimmed;
    const replyTo = replyingTo ? { id: replyingTo.id, senderId: replyingTo.senderId, content: replyingTo.content, deleted: replyingTo.deleted } : null;
    reset();
    input.current?.focus();
    void sendMessage(queryClient, { conversationId, content, attachments, replyTo });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && (editing || replyingTo)) { e.preventDefault(); reset(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length > 0 && !editing) { e.preventDefault(); addFiles(pasted); }
  };

  const context = editing ? { label: 'Editing message', body: editing.content } : replyingTo ? { label: replyingTo.senderId === meId ? 'Replying to yourself' : `Replying to ${partnerName}`, body: replyingTo.content || 'Attachment' } : null;
  const remaining = MAX_LENGTH - text.length;

  return (
    <div className="border-t bg-background pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {context && (
        <div className="flex items-center gap-3 border-b bg-muted/50 px-4 py-2 text-sm">
          <div className="min-w-0 flex-1 border-l-2 border-primary pl-3 leading-tight">
            <p className="font-medium">{context.label}</p>
            <p className="truncate text-muted-foreground">{context.body}</p>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Cancel" onClick={reset}><X /></Button>
        </div>
      )}

      {files.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-4 pt-3" aria-label="Attachments">
          {files.map((f) => (
            <li key={f.id} className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-muted">
              {isVideo(f.file) ? <video src={f.previewUrl} muted className="size-full object-cover" /> : <img src={f.previewUrl} alt="" className="size-full object-cover" />}
              <button type="button" onClick={() => removeFile(f.id)} aria-label={`Remove ${f.file.name}`} className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white outline-none hover:bg-black focus-visible:ring-2 focus-visible:ring-ring">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-end gap-2 px-3 pt-3">
        <input ref={picker} type="file" hidden multiple accept={ACCEPT_MEDIA} onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
        {!editing && (
          <Button variant="ghost" size="icon" aria-label="Attach photos or video" onClick={() => picker.current?.click()} disabled={busy || files.length >= MAX_FILES} className="mb-0.5">
            <ImagePlus className="size-5" />
          </Button>
        )}
        <div className="relative min-w-0 flex-1">
          <textarea
            ref={input}
            value={text}
            rows={1}
            onChange={(e) => { setText(e.target.value); if (!editing && e.target.value) notifyTyping(); else if (!e.target.value) stopTyping(); }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={stopTyping}
            placeholder={editing ? 'Edit your message' : `Message ${partnerName}`}
            aria-label="Message"
            className="block max-h-40 min-h-11 w-full resize-none rounded-[22px] border border-input bg-transparent px-4 py-[11px] text-[15px] leading-snug transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
          />
          {remaining < 200 && (
            <span className={cn('tnum absolute right-4 bottom-1 text-[11px]', remaining < 0 ? 'font-semibold text-destructive' : 'text-muted-foreground')} aria-live="polite">{remaining}</span>
          )}
        </div>
        <Button size="icon" aria-label={editing ? 'Save edit' : 'Send message'} disabled={!canSend} onClick={() => void submit()} className="mb-0.5 size-10">
          {busy ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
    </div>
  );
}
