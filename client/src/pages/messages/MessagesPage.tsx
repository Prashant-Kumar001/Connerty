import { MessageCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { ChatThread } from '@/features/chat/ChatThread';
import { ConversationList } from '@/features/chat/ConversationList';
import { usePageTitle } from '@/hooks/usePageTitle';
import { cn } from '@/lib/utils';

/**
 * lg+: inbox on the left, open thread on the right.
 * Phones: one pane at a time. The inbox, or the thread filling the whole screen.
 */
export default function MessagesPage() {
  const { conversationId } = useParams();
  usePageTitle('Messages');

  return (
    <div className="flex min-h-0 flex-1">
      <ConversationList className={cn('w-full lg:w-[330px] lg:shrink-0 lg:border-r', conversationId && 'max-lg:hidden')} />
      <div className={cn('min-h-0 min-w-0 flex-1 flex-col', conversationId ? 'flex' : 'max-lg:hidden lg:flex')}>
        {conversationId ? (
          <ChatThread key={conversationId} conversationId={conversationId} />
        ) : (
          <EmptyState icon={MessageCircle} title="Select a conversation" description="Pick one from the list, or start a new message." className="my-auto" />
        )}
      </div>
    </div>
  );
}
