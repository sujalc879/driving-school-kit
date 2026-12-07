-- Creates the three database roles and the dev/test databases.
-- Runs automatically on the first `docker compose up` (empty volume).
-- Production: run the same statements once as the RDS master user, with strong passwords from Secrets Manager.
-- To re-run locally: docker compose down -v && docker compose up -d

CREATE ROLE app_owner LOGIN PASSWORD 'app_owner';            -- owns tables; used only by migrations
CREATE ROLE app_user  LOGIN PASSWORD 'app_user'  NOBYPASSRLS; -- API + worker per-school work
CREATE ROLE app_admin LOGIN PASSWORD 'app_admin' NOBYPASSRLS; -- admin routes + schedulers (platform_access policy)

CREATE DATABASE driving_school      OWNER app_owner;
CREATE DATABASE driving_school_test OWNER app_owner;
CREATE DATABASE driving_school_shadow OWNER app_owner;  -- Prisma shadow DB (dev only)

\connect driving_school
GRANT USAGE ON SCHEMA public TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO app_user, app_admin;

\connect driving_school_test
GRANT USAGE ON SCHEMA public TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user, app_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO app_user, app_admin;
