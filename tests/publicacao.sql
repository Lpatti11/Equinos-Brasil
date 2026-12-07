-- Executar em um projeto Supabase de testes com o schema aplicado.
begin;
do $$
declare
  seller uuid := gen_random_uuid();
  pending uuid;
  provider text := gen_random_uuid()::text;
  result json;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(seller,seller::text || '@example.invalid','{"name":"Teste vendedor"}');
  insert into public.pending_listings(user_id,listing_data) values(seller,
    '{"name":"Teste","type":"Cavalo","breed":"Teste","price":100,"saleType":"direct","age":"4 anos","color":"Preto","city":"Itu","state":"SP","image":"foto1","images":["foto1","foto2"],"description":"Teste","animalDocument":"teste","healthInformation":"teste"}')
    returning id into pending;
  perform public.process_listing_payment(pending,provider,10,'BRL','approved');
  perform public.process_listing_payment(pending,provider,10,'BRL','approved');
  if (select count(*) from public.listings where seller_id=seller) <> 1
     or not exists(select 1 from public.listings where seller_id=seller and status='active'
       and image_url='foto1' and image_urls=array['foto1','foto2']) then
    raise exception 'Falha na publicação com fotos ou na confirmação repetida';
  end if;
  delete from public.listings where seller_id=seller;
  result := public.process_listing_payment(pending,provider,10,'BRL','approved');
  if result->>'status' <> 'already_processed' or exists(select 1 from public.listings where seller_id=seller) then
    raise exception 'Confirmação repetida recriou anúncio excluído';
  end if;
end $$;
rollback;
