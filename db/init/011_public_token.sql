-- The public (browser) token is shown on the dashboard's Install page so a store can copy its
-- snippet. It is public by design: it ships in every page of the store and can only send
-- source=browser events. Backend tokens and webhook secrets stay hashed or encrypted.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS public_token TEXT;
