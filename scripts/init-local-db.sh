#!/bin/sh
set -eu
psql -X --set=ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" --set=marker="$IHSAN_LOCAL_MARKER" <<'SQL'
CREATE SCHEMA local_identity;
CREATE TABLE local_identity.local_demo_identity (singleton boolean PRIMARY KEY CHECK (singleton), marker text NOT NULL);
INSERT INTO local_identity.local_demo_identity VALUES (true, :'marker');
SQL
