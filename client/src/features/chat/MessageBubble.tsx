import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, CheckCheck, Copy, CornerUpLeft, MoreHorizontal, Pencil, RotateCw, Trash2 } from 'lucide-react';
import { memo } from 'react';
import { toast } from 'sonner';
import { MediaGrid } from '@/features/posts/MediaGrid';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { MessageView } from '@/lib/types';
import { cn } from '@/lib/utils';
import { clockTime, EDIT_WINDOW_MS } from './format';
import { discardFailed, failureReason, sendMessage } from './send';

interface MessageBubbleProps {
  message: MessageView;
  mine: boolean;
  /** Top/bottom of a run of messages from one person within a few minutes. */
  firstInGroup: boolean;
  lastInGroup: boolean;
  /** The newest message I sent: the only one that shows Sent / Delivered / Seen. */
  showReceipt: boolean;
  partnerName: string;
  onReply: (m: MessageView) => void;
  onEdit: (m: MessageView) => void;
  onDelete: (m: MessageView) => void;
}

function Receipt({ message }: { message: MessageView }) {
  if (message.pending === 'sending') return <span>Sending…</span>;
  if (message.readAt) return <span className="inline-flex items-center gap-1 text-link"><CheckCheck className="size-3.5" />Seen</span>;
  if (message.deliveredAt) return <span className="inline-flex items-center gap-1"><CheckCheck className="size-3.5" />Delivered</span>;
  return <span className="inline-flex items-center gap-1"><Check className="size-3.5" />Sent</span>;
}

export const MessageBubble = memo(function MessageBubble({ message, mine, firstInGroup, lastInGroup, showReceipt, partnerName, onReply, onEdit, onDelete }: MessageBubbleProps) {
  const queryClient = useQueryClient();
  const failed = message.pending === 'failed';
  const sending = message.pending === 'sending';
  const settled = !message.pending;
  const canEdit = mine && settled && !message.deleted && message.content.length > 0 && Date.now() - new Date(message.createdAt).getTime() < EDIT_WINDOW_MS;

  const copy = async () => {
    try { await navigator.clipboard.writeText(message.content); toast.success('Copied'); } catch { toast.error("Couldn't copy. Select the text instead."); }
  };

  const retry = () => void sendMessage(queryClient, { conversationId: message.conversationId, content: message.content, attachments: message.attachments, replyTo: message.replyTo }, message.clientId);

  if (message.deleted) {
    return (
      <div className={cn('flex', mine ? 'justify-end' : 'justify-start', firstInGroup ? 'mt-3' : 'mt-0.5')}>
        <p className="rounded-2xl border border-dashed px-3.5 py-2 text-sm text-muted-foreground italic">{mine ? 'You deleted this message' : 'This message was deleted'}</p>
      </div>
    );
  }

  return (
    <div className={cn('group/msg flex items-end gap-1.5', mine ? 'flex-row-reverse' : 'flex-row', firstInGroup ? 'mt-3' : 'mt-0.5')}>
      <div className={cn('flex max-w-[78%] flex-col', mine ? 'items-end' : 'items-start')}>
        {message.replyTo && (
          <div className={cn('mb-[-10px] max-w-full rounded-2xl bg-muted/70 px-3 pt-2 pb-4 text-[13px] text-muted-foreground', mine ? 'rounded-br-md' : 'rounded-bl-md')}>
            <span className="font-medium">{message.replyTo.senderId === message.senderId ? (mine ? 'You' : partnerName) : mine ? partnerName : 'You'}</span>
            <p className="line-clamp-2 break-words">{message.replyTo.deleted ? 'Message deleted' : message.replyTo.content || 'Attachment'}</p>
          </div>
        )}

        {message.attachments.length > 0 && (
          <MediaGrid media={message.attachments} className={cn('relative z-[1] w-64 max-w-full overflow-hidden rounded-2xl', message.content && 'mb-0.5')} />
        )}

        {message.content && (
          <p
            className={cn(
              'relative z-[1] w-fit max-w-full rounded-[20px] px-3.5 py-2 text-[15px] leading-snug break-words whitespace-pre-wrap',
              mine ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
              mine ? (lastInGroup ? 'rounded-br-md' : '') : lastInGroup ? 'rounded-bl-md' : '',
              sending && 'opacity-70',
              failed && 'ring-2 ring-destructive/60',
            )}
          >
            {message.content}
          </p>
        )}

        {(lastInGroup || failed || showReceipt) && (
          <p className="tnum mt-1 flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
            {failed ? (
              <>
                <span className="inline-flex items-center gap-1 text-destructive"><AlertCircle className="size-3.5" />{failureReason(message.clientId) ?? 'Not sent'}</span>
                <button type="button" onClick={retry} className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline"><RotateCw className="size-3" />Retry</button>
                <button type="button" onClick={() => discardFailed(queryClient, message.conversationId, message.clientId ?? '')} className="font-medium underline-offset-2 hover:underline">Discard</button>
              </>
            ) : (
              <>
                <time dateTime={message.createdAt}>{clockTime(message.createdAt)}</time>
                {message.editedAt && <span>Edited</span>}
                {mine && showReceipt && <Receipt message={message} />}
              </>
            )}
          </p>
        )}
      </div>

      {settled && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Message actions" className="size-7 shrink-0 self-start mt-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-md:opacity-60">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={mine ? 'end' : 'start'} className="min-w-44">
            <DropdownMenuItem onSelect={() => onReply(message)}><CornerUpLeft /> Reply</DropdownMenuItem>
            {message.content && <DropdownMenuItem onSelect={() => void copy()}><Copy /> Copy text</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => onEdit(message)}><Pencil /> Edit</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onDelete(message)} className="text-destructive focus:text-destructive"><Trash2 /> Delete…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
});
