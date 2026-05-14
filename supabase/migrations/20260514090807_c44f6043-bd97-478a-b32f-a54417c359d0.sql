
-- 1) Nouveau champ liste de grades
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS grades text[] NOT NULL DEFAULT '{}';

-- 2) Backfill : copie le grade unique actuel dans la liste pour chaque utilisateur
UPDATE public.app_users
SET grades = ARRAY[grade]
WHERE (grades IS NULL OR array_length(grades, 1) IS NULL)
  AND grade IS NOT NULL;

-- 3) Trigger de synchronisation : maintient le champ scalaire `grade` en cohérence
CREATE OR REPLACE FUNCTION public.sync_grade_from_grades()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Déduplication + nettoyage de la liste
  IF NEW.grades IS NULL THEN
    NEW.grades := '{}';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT g ORDER BY g), '{}')
    INTO NEW.grades
    FROM unnest(NEW.grades) AS g
    WHERE g IS NOT NULL AND g <> '';

  -- Recalcule le grade scalaire (priorité Admin > premier grade > 'membre')
  IF 'Admin' = ANY(NEW.grades) THEN
    NEW.grade := 'Admin';
  ELSIF array_length(NEW.grades, 1) > 0 THEN
    NEW.grade := NEW.grades[1];
  ELSE
    NEW.grade := 'membre';
    NEW.grades := ARRAY['membre'];
  END IF;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.sync_grade_from_grades() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_app_users_sync_grade ON public.app_users;
CREATE TRIGGER trg_app_users_sync_grade
BEFORE INSERT OR UPDATE OF grades ON public.app_users
FOR EACH ROW
EXECUTE FUNCTION public.sync_grade_from_grades();

-- 4) Met à jour la promotion automatique en "Clients" pour ajouter au tableau (sans écraser)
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
    SET grades = array_append(grades, 'Clients')
    WHERE id = NEW.user_id
      AND NOT ('Clients' = ANY(grades));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.auto_promote_to_clients() FROM PUBLIC, anon, authenticated;
