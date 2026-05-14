
-- Promotion automatique du grade "Clients" lorsqu'une commande passe en statut payee ou livree
CREATE OR REPLACE FUNCTION public.auto_promote_to_clients()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('payee', 'livree')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
  THEN
    UPDATE public.app_users
    SET grade = 'Clients'
    WHERE id = NEW.user_id
      AND grade = 'membre';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_auto_promote_clients ON public.orders;
CREATE TRIGGER trg_orders_auto_promote_clients
AFTER INSERT OR UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.auto_promote_to_clients();
