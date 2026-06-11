-- Execute este arquivo no SQL Editor do Supabase.
create extension if not exists "pgcrypto";

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-images', 'listing-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 41943040, array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 41943040, allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'];
update storage.buckets set public = false where id = 'chat-media';

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  verified boolean not null default false,
  blocked_until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists verified boolean not null default false;
alter table public.profiles add column if not exists blocked_until timestamptz;
alter table public.profiles drop column if exists email;

create table if not exists public.listings (
  id bigint generated always as identity primary key,
  seller_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null,
  type text not null,
  breed text not null,
  age text not null,
  sex text not null default 'Nao informado',
  color text not null,
  price numeric(12,2) not null check (price >= 0),
  sale_type text not null default 'direct' check (sale_type in ('direct', 'auction')),
  starting_bid numeric(12,2) check (starting_bid > 0),
  auction_ends_at timestamptz,
  payment_id text unique,
  city text not null,
  state text not null,
  image_url text not null,
  image_urls text[] not null default '{}',
  description text not null,
  animal_document text not null default 'Nao informado',
  health_information text not null default 'Nao informado',
  featured boolean not null default false,
  status text not null default 'pending_review' check (status in ('pending_review', 'active', 'sold', 'paused', 'rejected')),
  rejection_reason text,
  created_at timestamptz not null default now()
);

alter table public.listings add column if not exists sale_type text not null default 'direct';
alter table public.listings add column if not exists starting_bid numeric(12,2);
alter table public.listings add column if not exists auction_ends_at timestamptz;
alter table public.listings add column if not exists payment_id text unique;
alter table public.listings add column if not exists image_urls text[] not null default '{}';
alter table public.listings add column if not exists rejection_reason text;
alter table public.listings add column if not exists animal_document text not null default 'Nao informado';
alter table public.listings add column if not exists health_information text not null default 'Nao informado';
alter table public.listings drop constraint if exists listings_status_check;
update public.listings set status = 'paused' where status = 'inactive';
alter table public.listings add constraint listings_status_check check (status in ('pending_review', 'active', 'sold', 'paused', 'rejected'));
update public.listings set image_urls = array[image_url] where cardinality(image_urls) = 0;

create table if not exists public.pending_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_data jsonb not null,
  payment_preference_id text,
  payment_id text unique,
  status text not null default 'pending' check (status in ('pending', 'published', 'cancelled')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.bids (
  id bigint generated always as identity primary key,
  listing_id bigint not null references public.listings(id) on delete cascade,
  bidder_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists bids_listing_amount_idx on public.bids(listing_id, amount desc);

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  listing_id bigint not null references public.listings(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  media_url text,
  media_type text check (media_type is null or media_type in ('image', 'video')),
  media_name text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.messages alter column body set default '';
alter table public.messages alter column body drop not null;
alter table public.messages add column if not exists media_url text;
alter table public.messages add column if not exists media_type text;
alter table public.messages add column if not exists media_name text;
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_body_check check (
  char_length(body) <= 2000 and (char_length(body) > 0 or media_url is not null)
);

create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  listing_id bigint not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  listing_id bigint references public.listings(id) on delete set null,
  reason text not null check (char_length(reason) between 5 and 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pending_listing_id uuid unique references public.pending_listings(id) on delete set null,
  provider_payment_id text unique,
  amount numeric(12,2) not null default 10,
  status text not null default 'pending',
  receipt_url text,
  refund_status text not null default 'not_requested',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.verification_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  document_reference text not null,
  notes text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create unique index if not exists payments_pending_listing_unique on public.payments(pending_listing_id);

create table if not exists public.page_visits (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references public.profiles(id) on delete set null,
  path text not null default '/',
  referrer text,
  user_agent text,
  visited_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create or replace function public.enforce_user_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare recent_count integer;
begin
  if tg_table_name = 'messages' then
    select count(*) into recent_count from messages where sender_id = auth.uid() and created_at > now() - interval '1 minute';
    if recent_count >= 30 then raise exception 'Limite de 30 mensagens por minuto atingido.'; end if;
  elsif tg_table_name = 'pending_listings' then
    select count(*) into recent_count from pending_listings where user_id = auth.uid() and created_at > now() - interval '1 day';
    if recent_count >= 10 then raise exception 'Limite diário de anúncios atingido.'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists limit_messages on public.messages;
create trigger limit_messages before insert on public.messages for each row execute function public.enforce_user_limits();
drop trigger if exists limit_pending_listings on public.pending_listings;
create trigger limit_pending_listings before insert on public.pending_listings for each row execute function public.enforce_user_limits();

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.public_site_stats()
returns json language sql security definer set search_path = public as $$
  select json_build_object(
    'active_listings', (select count(*) from listings where status = 'active'),
    'registered_users', (select count(*) from profiles),
    'total_visits', (select count(*) from page_visits)
  );
$$;

create or replace function public.place_auction_bid(target_listing_id bigint, bid_amount numeric)
returns public.bids language plpgsql security definer set search_path = public as $$
declare
  target_listing public.listings;
  highest_bid numeric;
  new_bid public.bids;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para dar um lance.'; end if;

  select * into target_listing from public.listings
  where id = target_listing_id for update;

  if target_listing.id is null then raise exception 'Leilao nao encontrado.'; end if;
  if target_listing.seller_id = auth.uid() then raise exception 'O criador do anuncio nao pode dar lance no proprio leilao.'; end if;
  if target_listing.sale_type <> 'auction' then raise exception 'Este anuncio nao e um leilao.'; end if;
  if target_listing.status <> 'active' or target_listing.auction_ends_at <= now() then raise exception 'Este leilao ja foi encerrado.'; end if;

  select max(amount) into highest_bid from public.bids where listing_id = target_listing_id;
  if bid_amount <= coalesce(highest_bid, target_listing.starting_bid) then raise exception 'O lance precisa superar o valor atual.'; end if;

  insert into public.bids(listing_id, bidder_id, amount)
  values(target_listing_id, auth.uid(), bid_amount) returning * into new_bid;
  return new_bid;
end;
$$;

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.messages enable row level security;
alter table public.favorites enable row level security;
alter table public.page_visits enable row level security;
alter table public.bids enable row level security;
alter table public.pending_listings enable row level security;
alter table public.user_blocks enable row level security;
alter table public.reports enable row level security;
alter table public.payments enable row level security;
alter table public.verification_requests enable row level security;

drop policy if exists "Perfis publicos podem ser vistos" on public.profiles;
drop policy if exists "Usuario edita o proprio perfil" on public.profiles;
drop policy if exists "Anuncios ativos sao publicos" on public.listings;
drop policy if exists "Usuario cria anuncio proprio" on public.listings;
drop policy if exists "Usuario edita anuncio proprio" on public.listings;
drop policy if exists "Usuario exclui anuncio proprio" on public.listings;
drop policy if exists "Participantes veem mensagens" on public.messages;
drop policy if exists "Usuario envia mensagem propria" on public.messages;
drop policy if exists "Destinatario marca mensagem lida" on public.messages;
drop policy if exists "Usuario ve favoritos proprios" on public.favorites;
drop policy if exists "Usuario cria favoritos proprios" on public.favorites;
drop policy if exists "Usuario remove favoritos proprios" on public.favorites;
drop policy if exists "Qualquer visitante pode registrar visita" on public.page_visits;
drop policy if exists "Lances podem ser vistos" on public.bids;
drop policy if exists "Usuario ve publicacoes pendentes proprias" on public.pending_listings;
drop policy if exists "Fotos dos anuncios podem ser vistas" on storage.objects;
drop policy if exists "Usuario envia fotos dos anuncios" on storage.objects;
drop policy if exists "Usuario remove fotos dos anuncios" on storage.objects;
drop policy if exists "Midias do chat podem ser vistas" on storage.objects;
drop policy if exists "Usuario envia midias do chat" on storage.objects;
drop policy if exists "Usuario remove midias do chat" on storage.objects;
drop policy if exists "Usuario ve bloqueios proprios" on public.user_blocks;
drop policy if exists "Usuario bloqueia" on public.user_blocks;
drop policy if exists "Usuario desbloqueia" on public.user_blocks;
drop policy if exists "Usuario cria denuncia" on public.reports;
drop policy if exists "Usuario ve pagamentos proprios" on public.payments;
drop policy if exists "Usuario solicita verificacao" on public.verification_requests;
drop policy if exists "Usuario ve verificacao propria" on public.verification_requests;

create policy "Perfis publicos podem ser vistos" on public.profiles for select using (true);
create policy "Usuario edita o proprio perfil" on public.profiles for update using (auth.uid() = id);
create policy "Anuncios ativos sao publicos" on public.listings for select using (status = 'active' or seller_id = auth.uid());
create policy "Usuario edita anuncio proprio" on public.listings for update using (seller_id = auth.uid());
create policy "Usuario exclui anuncio proprio" on public.listings for delete using (seller_id = auth.uid());
create policy "Participantes veem mensagens" on public.messages for select using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy "Destinatario marca mensagem lida" on public.messages for update using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "Usuario envia mensagem propria" on public.messages for insert with check (
  sender_id = auth.uid()
  and sender_id <> recipient_id
  and (char_length(body) > 0 or media_url is not null)
  and not exists (select 1 from public.user_blocks where (blocker_id = sender_id and blocked_id = recipient_id) or (blocker_id = recipient_id and blocked_id = sender_id))
  and exists (
    select 1 from public.listings listing
    where listing.id = listing_id
    and (listing.seller_id = sender_id or listing.seller_id = recipient_id)
  )
);
create policy "Usuario ve favoritos proprios" on public.favorites for select using (user_id = auth.uid());
create policy "Usuario cria favoritos proprios" on public.favorites for insert with check (user_id = auth.uid());
create policy "Usuario remove favoritos proprios" on public.favorites for delete using (user_id = auth.uid());
create policy "Qualquer visitante pode registrar visita" on public.page_visits
for insert with check (user_id is null or user_id = auth.uid());
create policy "Lances podem ser vistos" on public.bids for select using (true);
create policy "Usuario ve publicacoes pendentes proprias" on public.pending_listings for select using (user_id = auth.uid());
create policy "Fotos dos anuncios podem ser vistas" on storage.objects for select using (bucket_id = 'listing-images');
create policy "Usuario envia fotos dos anuncios" on storage.objects for insert to authenticated
with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Usuario remove fotos dos anuncios" on storage.objects for delete to authenticated
using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Midias do chat podem ser vistas" on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and exists (
    select 1 from public.messages
    where messages.media_url = storage.objects.name
    and (messages.sender_id = auth.uid() or messages.recipient_id = auth.uid())
  )
);
create policy "Usuario envia midias do chat" on storage.objects for insert to authenticated
with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Usuario remove midias do chat" on storage.objects for delete to authenticated
using (bucket_id = 'chat-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Usuario ve bloqueios proprios" on public.user_blocks for select using (blocker_id = auth.uid());
create policy "Usuario bloqueia" on public.user_blocks for insert with check (blocker_id = auth.uid());
create policy "Usuario desbloqueia" on public.user_blocks for delete using (blocker_id = auth.uid());
create policy "Usuario cria denuncia" on public.reports for insert with check (reporter_id = auth.uid());
create policy "Usuario ve pagamentos proprios" on public.payments for select using (user_id = auth.uid());
create policy "Usuario solicita verificacao" on public.verification_requests for insert with check (user_id = auth.uid());
create policy "Usuario ve verificacao propria" on public.verification_requests for select using (user_id = auth.uid());

grant execute on function public.public_site_stats() to anon, authenticated;
grant execute on function public.place_auction_bid(bigint, numeric) to authenticated;

-- Ative a replicacao das tabelas para atualizar os leiloes em tempo real.
do $$
begin
  alter publication supabase_realtime add table public.bids;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;
