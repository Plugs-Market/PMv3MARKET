import { useCallback, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface ConfirmOptions {
  /** true = l'action va désarchiver */
  unarchive?: boolean;
  title?: string;
  description?: string;
  confirmLabel?: string;
}

/**
 * Popup de confirmation réutilisable pour toutes les actions d'archivage
 * (commandes, tickets, ventes/achats revendeur…).
 *
 * const { confirmArchive, archiveDialog } = useArchiveConfirm();
 * <button onClick={() => confirmArchive(() => doArchive(), { unarchive: archivedView })} />
 * ... {archiveDialog}
 */
export const useArchiveConfirm = () => {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<ConfirmOptions>({});
  const actionRef = useRef<null | (() => void | Promise<void>)>(null);

  const confirmArchive = useCallback(
    (action: () => void | Promise<void>, options: ConfirmOptions = {}) => {
      actionRef.current = action;
      setOpts(options);
      setOpen(true);
    },
    [],
  );

  const unarchive = !!opts.unarchive;
  const title = opts.title ?? (unarchive ? "Désarchiver ?" : "Archiver ?");
  const description =
    opts.description ??
    (unarchive
      ? "Cet élément sera de nouveau visible dans la liste active."
      : "Cet élément sera déplacé dans les archives. Vous pourrez le restaurer à tout moment.");
  const confirmLabel = opts.confirmLabel ?? (unarchive ? "Désarchiver" : "Archiver");

  const archiveDialog = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent className="max-w-[340px] rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display text-base">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-xs">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row justify-end gap-2">
          <AlertDialogCancel className="mt-0 h-9 text-xs">Annuler</AlertDialogCancel>
          <AlertDialogAction
            className="h-9 text-xs"
            onClick={() => {
              const fn = actionRef.current;
              actionRef.current = null;
              void fn?.();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmArchive, archiveDialog };
};

export default useArchiveConfirm;
