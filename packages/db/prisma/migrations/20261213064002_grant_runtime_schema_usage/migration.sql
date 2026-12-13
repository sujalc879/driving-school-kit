-- Prisma reset recreates public, removing the schema grants from the role bootstrap.
GRANT USAGE ON SCHEMA public TO app_user, app_admin;
