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
  role text not null default 'user' check (role in ('user', 'admin')),
  verified boolean not null default false,
  blocked_until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists verified boolean not null default false;
alter table public.profiles add column if not exists blocked_until timestamptz;
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('user', 'admin'));
alter table public.profiles drop constraint if exists profiles_name_check;
alter table public.profiles add constraint profiles_name_check check (char_length(name) between 2 and 120);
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
  status text not null default 'active' check (status in ('active', 'sold', 'paused', 'rejected')),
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
update public.listings set status = 'active' where status = 'pending_review';
alter table public.listings alter column status set default 'active';
alter table public.listings add constraint listings_status_check check (status in ('active', 'sold', 'paused', 'rejected'));
alter table public.listings drop constraint if exists listings_content_length_check;
alter table public.listings add constraint listings_content_length_check check (
  char_length(name) between 1 and 120
  and char_length(type) between 1 and 40
  and char_length(breed) between 1 and 100
  and char_length(age) between 1 and 40
  and char_length(color) between 1 and 80
  and char_length(city) between 1 and 100
  and char_length(state) between 1 and 80
  and char_length(description) between 1 and 5000
  and char_length(animal_document) between 1 and 500
  and char_length(health_information) between 1 and 3000
);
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
create index if not exists pending_listings_user_created_idx on public.pending_listings(user_id, created_at desc);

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
create index if not exists messages_sender_created_idx on public.messages(sender_id, created_at desc);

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
alter table public.reports add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.reports add column if not exists reviewed_at timestamptz;
alter table public.reports add column if not exists resolution_notes text;
update public.reports set resolution_notes = left(resolution_notes, 1000) where char_length(resolution_notes) > 1000;
alter table public.reports drop constraint if exists reports_resolution_notes_check;
alter table public.reports add constraint reports_resolution_notes_check check (resolution_notes is null or char_length(resolution_notes) <= 1000);
create index if not exists reports_status_created_idx on public.reports(status, created_at desc);
create index if not exists reports_reporter_created_idx on public.reports(reporter_id, created_at desc);

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pending_listing_id uuid unique references public.pending_listings(id) on delete set null,
  provider_preference_id text,
  provider_payment_id text unique,
  amount numeric(12,2) not null default 10,
  currency text not null default 'BRL',
  status text not null default 'pending',
  status_detail text,
  receipt_url text,
  refund_status text not null default 'not_requested',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.payments add column if not exists currency text not null default 'BRL';
alter table public.payments add column if not exists status_detail text;
alter table public.payments add column if not exists approved_at timestamptz;
alter table public.payments add column if not exists provider_preference_id text;

create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  pending_listing_id uuid references public.pending_listings(id) on delete set null,
  provider_payment_id text,
  status text not null,
  status_detail text,
  amount numeric(12,2),
  currency text,
  created_at timestamptz not null default now()
);

-- Mantém cobranças anonimizadas após exclusão da conta por obrigação contábil.
alter table public.payments alter column user_id drop not null;
alter table public.payments drop constraint if exists payments_user_id_fkey;
alter table public.payments add constraint payments_user_id_fkey foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.payment_events alter column user_id drop not null;
alter table public.payment_events drop constraint if exists payment_events_user_id_fkey;
alter table public.payment_events add constraint payment_events_user_id_fkey foreign key (user_id) references public.profiles(id) on delete set null;
alter table public.reports alter column reporter_id drop not null;
alter table public.reports drop constraint if exists reports_reporter_id_fkey;
alter table public.reports add constraint reports_reporter_id_fkey foreign key (reporter_id) references public.profiles(id) on delete set null;

create table if not exists public.verification_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  document_reference text not null,
  notes text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
alter table public.verification_requests add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;
alter table public.verification_requests add column if not exists reviewed_at timestamptz;
alter table public.verification_requests add column if not exists review_notes text;
update public.verification_requests set
  document_reference = left(document_reference, 500),
  notes = left(notes, 2000),
  review_notes = left(review_notes, 1000)
where char_length(document_reference) > 500 or char_length(notes) > 2000 or char_length(review_notes) > 1000;
alter table public.verification_requests drop constraint if exists verification_content_check;
alter table public.verification_requests add constraint verification_content_check check (
  char_length(document_reference) between 1 and 500
  and (notes is null or char_length(notes) <= 2000)
  and (review_notes is null or char_length(review_notes) <= 1000)
);
create index if not exists verification_status_created_idx on public.verification_requests(status, created_at desc);
create index if not exists verification_user_created_idx on public.verification_requests(user_id, created_at desc);

create table if not exists public.admin_audit_logs (
  id bigint generated always as identity primary key,
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(action) between 2 and 100),
  target_type text not null check (char_length(target_type) between 2 and 50),
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on public.admin_audit_logs(created_at desc);

create table if not exists public.notification_deliveries (
  id bigint generated always as identity primary key,
  event_key text not null unique check (char_length(event_key) between 5 and 250),
  user_id uuid references public.profiles(id) on delete set null,
  channel text not null default 'email' check (channel in ('email')),
  template text not null check (char_length(template) between 2 and 100),
  status text not null default 'processing' check (status in ('processing', 'sent', 'failed', 'skipped')),
  provider_id text,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notification_status_created_idx on public.notification_deliveries(status, created_at desc);

create table if not exists public.operational_logs (
  id bigint generated always as identity primary key,
  level text not null check (level in ('info', 'warning', 'error', 'critical')),
  source text not null check (char_length(source) between 2 and 120),
  message text not null check (char_length(message) between 1 and 1000),
  user_id uuid references public.profiles(id) on delete set null,
  context jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists operational_level_created_idx on public.operational_logs(level, created_at desc);
create index if not exists operational_unresolved_idx on public.operational_logs(created_at desc) where resolved_at is null;
create unique index if not exists payments_pending_listing_unique on public.payments(pending_listing_id);

create table if not exists public.support_requests (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete cascade,
  payment_id bigint references public.payments(id) on delete set null,
  type text not null check (type in ('technical','account','privacy','refund')),
  subject text not null check (char_length(subject) between 3 and 160),
  message text not null check (char_length(message) between 10 and 3000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','rejected')),
  resolution_notes text check (resolution_notes is null or char_length(resolution_notes) <= 1000),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.support_requests drop constraint if exists support_requests_user_id_fkey;
alter table public.support_requests add constraint support_requests_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;
create index if not exists support_status_created_idx on public.support_requests(status, created_at desc);
create index if not exists support_user_created_idx on public.support_requests(user_id, created_at desc);
create unique index if not exists support_open_refund_unique on public.support_requests(payment_id)
where type = 'refund' and status in ('open','reviewing');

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
declare
  recent_count integer;
  actor_id uuid;
begin
  if tg_table_name = 'messages' then
    actor_id := new.sender_id;
    perform pg_advisory_xact_lock(hashtext(actor_id::text), hashtext(tg_table_name));
    select count(*) into recent_count from messages where sender_id = actor_id and created_at > now() - interval '1 minute';
    if recent_count >= 30 then raise exception 'Limite de 30 mensagens por minuto atingido.'; end if;
  elsif tg_table_name = 'pending_listings' then
    actor_id := new.user_id;
    perform pg_advisory_xact_lock(hashtext(actor_id::text), hashtext(tg_table_name));
    select count(*) into recent_count from pending_listings where user_id = actor_id and created_at > now() - interval '1 day';
    if recent_count >= 10 then raise exception 'Limite diário de anúncios atingido.'; end if;
  elsif tg_table_name = 'reports' then
    actor_id := new.reporter_id;
    perform pg_advisory_xact_lock(hashtext(actor_id::text), hashtext(tg_table_name));
    select count(*) into recent_count from reports where reporter_id = actor_id and created_at > now() - interval '1 day';
    if recent_count >= 20 then raise exception 'Limite diário de denúncias atingido.'; end if;
  elsif tg_table_name = 'verification_requests' then
    actor_id := new.user_id;
    perform pg_advisory_xact_lock(hashtext(actor_id::text), hashtext(tg_table_name));
    select count(*) into recent_count from verification_requests where user_id = actor_id and created_at > now() - interval '1 day';
    if recent_count >= 3 then raise exception 'Limite diário de solicitações de verificação atingido.'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists limit_messages on public.messages;
create trigger limit_messages before insert on public.messages for each row execute function public.enforce_user_limits();
drop trigger if exists limit_pending_listings on public.pending_listings;
create trigger limit_pending_listings before insert on public.pending_listings for each row execute function public.enforce_user_limits();
drop trigger if exists limit_reports on public.reports;
create trigger limit_reports before insert on public.reports for each row execute function public.enforce_user_limits();
drop trigger if exists limit_verification_requests on public.verification_requests;
create trigger limit_verification_requests before insert on public.verification_requests for each row execute function public.enforce_user_limits();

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

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_account_active()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select blocked_until is null or blocked_until <= now()
    from profiles where id = auth.uid()
  ), false);
$$;

create or replace function public.current_user_access()
returns json language sql stable security definer set search_path = public as $$
  select coalesce((
    select json_build_object(
      'role', role,
      'verified', verified,
      'blocked_until', blocked_until
    )
    from profiles where id = auth.uid()
  ), '{}'::json);
$$;

create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
      or new.verified is distinct from old.verified
      or new.blocked_until is distinct from old.blocked_until then
      raise exception 'Somente administradores podem alterar permissoes da conta.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges_trigger on public.profiles;
create trigger protect_profile_privileges_trigger
before update on public.profiles for each row execute function public.protect_profile_privileges();

create or replace function public.protect_listing_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.seller_id is distinct from old.seller_id
      or new.payment_id is distinct from old.payment_id
      or new.featured is distinct from old.featured
      or new.created_at is distinct from old.created_at
      or new.rejection_reason is distinct from old.rejection_reason
      or new.sale_type is distinct from old.sale_type
      or new.starting_bid is distinct from old.starting_bid
      or new.auction_ends_at is distinct from old.auction_ends_at
      or new.image_url is distinct from old.image_url
      or new.image_urls is distinct from old.image_urls
      or new.animal_document is distinct from old.animal_document
      or new.health_information is distinct from old.health_information
      or new.status not in ('active', 'paused', 'sold') then
      raise exception 'Alteracao nao permitida neste anuncio.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_listing_fields_trigger on public.listings;
create trigger protect_listing_fields_trigger
before update on public.listings for each row execute function public.protect_listing_fields();

create or replace function public.protect_message_content()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.id is distinct from old.id
    or new.listing_id is distinct from old.listing_id
    or new.sender_id is distinct from old.sender_id
    or new.recipient_id is distinct from old.recipient_id
    or new.body is distinct from old.body
    or new.media_url is distinct from old.media_url
    or new.media_type is distinct from old.media_type
    or new.media_name is distinct from old.media_name
    or new.created_at is distinct from old.created_at then
    raise exception 'Somente a leitura da mensagem pode ser atualizada.';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_message_content_trigger on public.messages;
create trigger protect_message_content_trigger
before update on public.messages for each row execute function public.protect_message_content();

create or replace function public.process_listing_payment(
  target_pending_id uuid,
  provider_id text,
  paid_amount numeric,
  paid_currency text,
  provider_status text,
  provider_status_detail text default null,
  provider_receipt_url text default null,
  provider_approved_at timestamptz default now()
)
returns json language plpgsql security definer set search_path = public as $$
declare
  pending public.pending_listings;
  item jsonb;
  result_listing_id bigint;
  image_list text[];
begin
  if provider_status <> 'approved' or paid_amount <> 10 or paid_currency <> 'BRL' then
    raise exception 'Pagamento invalido para publicacao.';
  end if;

  select * into pending from public.pending_listings where id = target_pending_id for update;
  if pending.id is null then raise exception 'Publicacao pendente nao encontrada.'; end if;
  if pending.status = 'cancelled' then raise exception 'Publicacao pendente cancelada.'; end if;

  select id into result_listing_id from public.listings where payment_id = provider_id;
  if result_listing_id is not null then
    return json_build_object('status', 'published', 'listing_id', result_listing_id);
  end if;

  if pending.payment_id is not null and pending.payment_id <> provider_id then
    raise exception 'Publicacao ja vinculada a outro pagamento.';
  end if;
  if pending.status = 'published' then
    return json_build_object('status', 'already_processed');
  end if;

  item := pending.listing_data;
  select coalesce(array_agg(url), array[item->>'image'])
  into image_list
  from jsonb_array_elements_text(coalesce(item->'images', jsonb_build_array(item->>'image'))) as images(url);

  insert into public.listings (
    seller_id, name, type, breed, price, sale_type, starting_bid, auction_ends_at,
    age, sex, color, city, state, image_url, image_urls, description,
    animal_document, health_information, payment_id, status
  ) values (
    pending.user_id, item->>'name', item->>'type', item->>'breed', (item->>'price')::numeric,
    item->>'saleType',
    case when item->>'saleType' = 'auction' then coalesce((item->>'startingBid')::numeric, (item->>'price')::numeric) else null end,
    case when item->>'saleType' = 'auction' then (item->>'auctionEndsAt')::timestamptz else null end,
    item->>'age', coalesce(item->>'sex', 'Nao informado'), item->>'color', item->>'city', item->>'state',
    item->>'image', image_list, item->>'description', item->>'animalDocument', item->>'healthInformation',
    provider_id, 'active'
  )
  returning id into result_listing_id;

  update public.pending_listings
  set status = 'published', payment_id = provider_id, paid_at = provider_approved_at
  where id = pending.id;

  insert into public.payments (
    user_id, pending_listing_id, provider_payment_id, amount, currency, status,
    status_detail, receipt_url, approved_at, updated_at
  ) values (
    pending.user_id, pending.id, provider_id, paid_amount, paid_currency, provider_status,
    provider_status_detail, provider_receipt_url, provider_approved_at, now()
  )
  on conflict (pending_listing_id) do update set
    provider_payment_id = excluded.provider_payment_id,
    amount = excluded.amount,
    currency = excluded.currency,
    status = excluded.status,
    status_detail = excluded.status_detail,
    receipt_url = excluded.receipt_url,
    approved_at = excluded.approved_at,
    updated_at = now();

  insert into public.payment_events (
    user_id, pending_listing_id, provider_payment_id, status, status_detail, amount, currency
  ) values (
    pending.user_id, pending.id, provider_id, provider_status, provider_status_detail, paid_amount, paid_currency
  );

  return json_build_object('status', 'published', 'listing_id', result_listing_id);
end;
$$;

revoke all on function public.process_listing_payment(uuid, text, numeric, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.process_listing_payment(uuid, text, numeric, text, text, text, text, timestamptz) to service_role;

create or replace function public.place_auction_bid(target_listing_id bigint, bid_amount numeric)
returns public.bids language plpgsql security definer set search_path = public as $$
declare
  target_listing public.listings;
  highest_bid numeric;
  new_bid public.bids;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para dar um lance.'; end if;
  if not public.is_account_active() then raise exception 'Sua conta esta temporariamente bloqueada.'; end if;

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
alter table public.payment_events enable row level security;
alter table public.verification_requests enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.operational_logs enable row level security;
alter table public.support_requests enable row level security;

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
drop policy if exists "Usuario ve eventos de pagamentos proprios" on public.payment_events;
drop policy if exists "Usuario solicita verificacao" on public.verification_requests;
drop policy if exists "Usuario ve verificacao propria" on public.verification_requests;
drop policy if exists "Usuario ve suporte proprio" on public.support_requests;

create policy "Perfis publicos podem ser vistos" on public.profiles for select using (true);
create policy "Usuario edita o proprio perfil" on public.profiles for update using (auth.uid() = id);
create policy "Anuncios ativos sao publicos" on public.listings for select using (status = 'active' or seller_id = auth.uid());
create policy "Usuario edita anuncio proprio" on public.listings for update
using (seller_id = auth.uid() and public.is_account_active())
with check (seller_id = auth.uid() and public.is_account_active());
create policy "Usuario exclui anuncio proprio" on public.listings for delete using (seller_id = auth.uid() and public.is_account_active());
create policy "Participantes veem mensagens" on public.messages for select using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy "Destinatario marca mensagem lida" on public.messages for update using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "Usuario envia mensagem propria" on public.messages for insert with check (
  sender_id = auth.uid()
  and public.is_account_active()
  and sender_id <> recipient_id
  and (char_length(body) > 0 or media_url is not null)
  and (media_url is null or media_url like auth.uid()::text || '/%')
  and not exists (select 1 from public.user_blocks where (blocker_id = sender_id and blocked_id = recipient_id) or (blocker_id = recipient_id and blocked_id = sender_id))
  and exists (
    select 1 from public.listings listing
    where listing.id = listing_id
    and (listing.seller_id = sender_id or listing.seller_id = recipient_id)
  )
);
create policy "Usuario ve favoritos proprios" on public.favorites for select using (user_id = auth.uid());
create policy "Usuario cria favoritos proprios" on public.favorites for insert with check (user_id = auth.uid() and public.is_account_active());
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
create policy "Usuario cria denuncia" on public.reports for insert with check (reporter_id = auth.uid() and public.is_account_active());
create policy "Usuario ve pagamentos proprios" on public.payments for select using (user_id = auth.uid());
create policy "Usuario ve eventos de pagamentos proprios" on public.payment_events for select using (user_id = auth.uid());
create policy "Usuario solicita verificacao" on public.verification_requests for insert with check (user_id = auth.uid() and public.is_account_active());
create policy "Usuario ve verificacao propria" on public.verification_requests for select using (user_id = auth.uid());
create policy "Usuario ve suporte proprio" on public.support_requests for select using (user_id = auth.uid());

revoke select on public.profiles from anon, authenticated;
grant select (id, name, verified) on public.profiles to anon;
grant select (id, name, verified, created_at) on public.profiles to authenticated;

revoke select on public.listings from anon, authenticated;
grant select (
  id, seller_id, name, type, breed, age, sex, color, price, sale_type, starting_bid,
  auction_ends_at, city, state, image_url, image_urls, description, animal_document,
  health_information, featured, status, created_at
) on public.listings to anon, authenticated;

revoke select on public.bids from anon, authenticated;
grant select (id, listing_id, amount, created_at) on public.bids to anon, authenticated;

revoke all on public.admin_audit_logs from anon, authenticated;
revoke all on public.notification_deliveries from anon, authenticated;
revoke all on public.operational_logs from anon, authenticated;
revoke all on public.support_requests from anon;
revoke insert, update, delete on public.support_requests from authenticated;
grant select on public.support_requests to authenticated;
revoke insert on public.messages from anon, authenticated;
revoke insert on public.reports from anon, authenticated;
revoke insert on public.verification_requests from anon, authenticated;

revoke all on function public.public_site_stats() from public, anon, authenticated;
revoke all on function public.place_auction_bid(bigint, numeric) from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon, authenticated;
revoke all on function public.is_account_active() from public, anon, authenticated;
revoke all on function public.current_user_access() from public, anon, authenticated;
grant execute on function public.public_site_stats() to anon, authenticated;
grant execute on function public.place_auction_bid(bigint, numeric) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_account_active() to authenticated;
grant execute on function public.current_user_access() to authenticated;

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
