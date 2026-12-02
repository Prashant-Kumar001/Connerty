import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[70dvh] items-center justify-center">
      <EmptyState
        icon={Compass}
        title="This page doesn't exist"
        description="The link may be broken, or the page may have been removed."
        action={<Button asChild variant="ink"><Link to="/">Back to home</Link></Button>}
      />
    </div>
  );
}
