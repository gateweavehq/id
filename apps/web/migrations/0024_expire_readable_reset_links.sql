-- Reset rows stored as `reset-password:` and a hash could be used by whoever read them: Better Auth
-- also looks a token up under its plain identifier, and that is exactly such a row. They are now
-- stored under `reset-password-sha256:`, which no token reaches. Ending the old ones is safe because
-- whoever holds one asks for another.
DELETE FROM verification WHERE identifier LIKE 'reset-password:%';
