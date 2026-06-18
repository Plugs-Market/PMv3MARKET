import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-center"
      // Navbar flottante (bottom-6 ≈ 24px + ~64px hauteur) + 20px d'écart demandé
      offset={108}
      mobileOffset={108}
      duration={2500}
      // Swipe horizontal uniquement : évite les conflits avec les gestes
      // système iOS (swipe bas = fermeture PWA) qui rendaient les toasts
      // impossibles à fermer proprement.
      swipeDirections={["left", "right"]}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg min-h-0 h-auto py-2 px-4 whitespace-nowrap w-auto max-w-[90vw]",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />

  );
};

export { Toaster, toast };
