-- Similar people are now worked out in the app from what two people share
-- (industry, topics and past jobs), with the reasons shown. The background
-- embeddings and the table of precomputed matches are no longer used. Both
-- held only derived data.

drop function if exists public.refresh_user_similarity(uuid, integer, real);
drop function if exists public.refresh_contact_similarity(uuid, integer, real);
drop table if exists public.contact_similarity;

alter table public.contacts
  drop column if exists background_embedding,
  drop column if exists background_model,
  drop column if exists background_hash;
