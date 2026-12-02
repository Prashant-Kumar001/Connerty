import { useEffect } from 'react';

/** Sets the browser tab title while a page is mounted, then restores the previous one. */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = title.endsWith('Connectly') ? title : `${title} · Connectly`;
    return () => { document.title = previous; };
  }, [title]);
}
