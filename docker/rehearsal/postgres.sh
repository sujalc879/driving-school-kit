#!/bin/sh
# Start PostgreSQL the way RDS offers it: only encrypted connections, and a first user who may
# create roles and databases but is not a superuser.
set -eu
# The folder that takes the place of S3 belongs to the programs.
chown 1000:1000 /files
install -o postgres -g postgres -m 600 /certificates/server.key /tmp/server.key
cat > /docker-entrypoint-initdb.d/rds.sh <<'INIT'
set -eu
psql -v ON_ERROR_STOP=1 -v password="$MASTER_PASSWORD" -U postgres <<'SQL'
CREATE ROLE ds_master LOGIN CREATEDB CREATEROLE PASSWORD :'password';
SQL
printf '%s\n' 'local all all trust' 'hostssl all all all scram-sha-256' > "$PGDATA/pg_hba.conf"
INIT
exec docker-entrypoint.sh postgres -c ssl=on \
  -c ssl_cert_file=/certificates/server.crt -c ssl_key_file=/tmp/server.key
