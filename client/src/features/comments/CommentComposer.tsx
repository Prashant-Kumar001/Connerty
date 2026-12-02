import { Loader2 } from 'lucide-react';
import { forwardRef, useState } from 'react';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useAddComment } from './queries';

const MAX = 500;

interface CommentComposerProps {
  postId: string;
  parentId?: string;
  /** Starting text, e.g. "@maya " when replying to someone. */
  initialText?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
}

/** Reply box used both under a post and inline under a comment. */
export const CommentComposer = forwardRef<HTMLTextAreaElement, CommentComposerProps>(function CommentComposer(
  { postId, parentId, initialText = '', placeholder = 'Post your reply', submitLabel = 'Reply', autoFocus, disabled, onDone, onCancel },
  ref,
) {
  const user = useAuth((s) => s.user);
  const [text, setText] = useState(initialText);
  const add = useAddComment(postId);
  const remaining = MAX - text.length;
  const content = text.trim();
  const canSend = content.length > 0 && remaining >= 0 && !add.isPending && !disabled && content !== initialText.trim();

  const send = () => {
    if (!canSend) return;
    add.mutate({ content, ...(parentId ? { parentId } : {}) }, { onSuccess: () => { setText(''); onDone?.(); } });
  };

  if (!user) return null;

  return (
    <div className="flex gap-3">
      <UserAvatar name={user.name} src={user.avatar?.url} size={parentId ? 'sm' : 'md'} />
      <div className="min-w-0 flex-1">
        <Textarea
          ref={ref}
          autoFocus={autoFocus}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); }
            if (e.key === 'Escape' && onCancel) onCancel();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          rows={1}
          className="min-h-10 resize-none border-0 bg-transparent px-0 py-2 text-[15px] shadow-none [field-sizing:content] focus-visible:ring-0"
        />
        {(text.length > 0 || parentId) && (
          <div className="flex items-center justify-end gap-3 pb-1">
            {remaining <= 100 && <span className={cn('tnum text-sm', remaining < 0 ? 'font-semibold text-destructive' : 'text-muted-foreground')} aria-live="polite">{remaining} left</span>}
            {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
            <Button size="sm" onClick={send} disabled={!canSend}>
              {add.isPending && <Loader2 className="animate-spin" />} {submitLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
});
