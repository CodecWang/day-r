\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS vector;
\getenv app_password DAYR_DB_PASSWORD
CREATE ROLE dayr LOGIN PASSWORD :'app_password';
GRANT USAGE, CREATE ON SCHEMA public TO dayr;
SET ROLE dayr;
\ir schema.inc
