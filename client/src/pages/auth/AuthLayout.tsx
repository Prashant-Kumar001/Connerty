import { Outlet } from 'react-router-dom';
import { ConnectionGraph } from '@/components/common/ConnectionGraph';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';

/**
 * Sign-in shell. The dark panel on the left is the app's one loud moment; the
 * form side stays quiet. On phones the panel collapses to a slim brand bar.
 */
export function AuthLayout() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-panel text-panel-foreground lg:flex lg:flex-col lg:justify-between lg:p-12">
        <ConnectionGraph className="pointer-events-none absolute inset-0 size-full" />
        {/* Soft fade so the headline stays readable over the graph. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-panel via-panel/85 to-transparent" />
        <Logo className="relative text-panel-foreground" />
        <div className="relative max-w-md pb-6">
          <h1 className="text-[3.5rem] leading-[0.98] font-semibold tracking-[-0.035em]">Conversations, live.</h1>
          <p className="mt-5 max-w-sm text-lg leading-relaxed text-panel-muted">
            Follow people you like, post what's on your mind, and chat the moment they reply.
          </p>
        </div>
      </aside>

      <main className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between px-5 pt-5 sm:px-8 lg:justify-end">
          <Logo className="lg:hidden" markClassName="h-6" />
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-[400px]">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  );
}
