import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { queryClient } from '@/lib/queryClient';
import { router } from '@/router';
import { useAuth } from '@/stores/auth';

export function App() {
  useEffect(() => {
    void useAuth.getState().bootstrap();
  }, []);

  // Everything cached belongs to the signed-in person: drop it when the session ends.
  useEffect(
    () =>
      useAuth.subscribe((state, prev) => {
        if (prev.status === 'authenticated' && state.status === 'anonymous') queryClient.clear();
      }),
    [],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}
