import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { UserMenu } from './UserMenu';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  /** Shows a back arrow (profile and post pages). */
  back?: boolean;
  /** On phones, show the logo instead of the title (home). */
  brandOnMobile?: boolean;
  className?: string;
}

/** Sticky top bar for the centre column. On phones it also carries the account menu. */
export function PageHeader({ title, subtitle, actions, back, brandOnMobile, className }: PageHeaderProps) {
  const navigate = useNavigate();

  return (
    <div className={cn('pt-safe sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md', className)}>
      <div className="flex h-14 items-center gap-3 px-4">
        {back ? (
          <Button variant="ghost" size="icon" aria-label="Go back" onClick={() => navigate(-1)} className="-ml-2">
            <ArrowLeft className="size-5" />
          </Button>
        ) : (
          <UserMenu variant="avatar" side="bottom" className="lg:hidden" />
        )}

        {brandOnMobile && <Logo className="lg:hidden" markClassName="h-6" />}
        <div className={cn('min-w-0 flex-1 leading-tight', brandOnMobile && 'max-lg:hidden')}>
          <h1 className="truncate text-xl font-semibold">{title}</h1>
          {subtitle && <p className="truncate text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>
        {brandOnMobile && <div className="flex-1 lg:hidden" />}

        <div className="flex items-center gap-1">
          {actions}
          <ThemeToggle className="lg:hidden" />
        </div>
      </div>
    </div>
  );
}
