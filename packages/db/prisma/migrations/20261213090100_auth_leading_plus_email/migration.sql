-- CREATE OR REPLACE preserves the owner and the existing app_user-only EXECUTE grant.
CREATE OR REPLACE FUNCTION public.auth_find_user(login text)
RETURNS TABLE (
  id uuid, school_id uuid, role public.user_role, password_hash text,
  is_active boolean, must_change_password boolean, totp_secret_enc text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  normalized text := lower(btrim(login));
  previous_login text := current_setting('app.auth_lookup_login', true);
BEGIN
  IF normalized IS NULL OR normalized = '' THEN
    RETURN;
  END IF;
  PERFORM set_config('app.auth_lookup_login', normalized, true);
  RETURN QUERY
    SELECT u.id, u.school_id, u.role, u.password_hash,
           u.is_active, u.must_change_password, u.totp_secret_enc
    FROM public.users AS u
    WHERE CASE WHEN left(normalized, 1) = '+' AND strpos(normalized, '@') = 0 THEN u.phone_e164 = normalized
               ELSE u.email = normalized
          END;
  PERFORM set_config('app.auth_lookup_login', coalesce(previous_login, ''), true);
END;
$$;
