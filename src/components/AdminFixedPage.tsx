import { ReactNode } from "react";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

/**
 * Page admin à en-tête fixe : seul le corps défile.
 * Verrouille le défilement du document tant que la page est montée.
 */
const AdminFixedPage = ({
  header,
  children,
  disabled = false,
  bodyClassName = "",
}: {
  header?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  bodyClassName?: string;
}) => {
  // resetScroll : au retour du mode plein écran (formulaire produit), le document
  // peut être défilé ; on repart de 0 pour éviter un décalage du header et une
  // marge fantôme en bas de la liste.
  useBodyScrollLock(!disabled, true);

  // IMPORTANT : on conserve toujours la même structure d'arbre React (mêmes clés)
  // afin que le passage en mode "disabled" (ex. formulaire produit plein écran)
  // ne démonte pas les enfants et ne réinitialise pas leur état.
  return (
    <div
      className={
        disabled
          ? "px-4 py-6 pb-12 max-w-2xl mx-auto"
          : "px-4 pt-4 max-w-2xl mx-auto admin-scroll-page"
      }
    >
      {!disabled && header && (
        <div key="head" className="admin-sticky-head mb-3">
          {header}
        </div>
      )}
      <div key="body" className={disabled ? bodyClassName : `admin-scroll-body ${bodyClassName}`}>
        {children}
      </div>
    </div>
  );

};

export default AdminFixedPage;
