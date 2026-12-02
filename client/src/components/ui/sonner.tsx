import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useTheme } from '@/stores/theme';

/** Toasts follow the app theme (not only the OS setting) and sit above the mobile bottom bar. */
function Toaster(props: ToasterProps) {
  const theme = useTheme((s) => s.theme);
  return (
    <Sonner
      theme={theme}
      position="bottom-center"
      offset={{ bottom: 16 }}
      mobileOffset={{ bottom: 76 }}
      toastOptions={{
        classNames: {
          toast: '!rounded-xl !border-border !bg-popover !text-popover-foreground !shadow-lg !font-sans',
          description: '!text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
