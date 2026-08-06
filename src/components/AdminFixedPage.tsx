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
  useBodyScrollLock(!disabled);

  if (disabled)
    return <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">{children}</div>;

  return (
    <div className="px-4 pt-4 max-w-2xl mx-auto admin-scroll-page">
      {header && <div className="admin-sticky-head mb-3">{header}</div>}
      <div className={`admin-scroll-body ${bodyClassName}`}>{children}</div>
    </div>
  );
};

export default AdminFixedPage;
