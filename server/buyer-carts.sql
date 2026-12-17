-- Guest carts follow the session. A buyer keeps one cart across sessions.
do $$
begin
  if not exists (select 1 from pg_attribute where attrelid='carts'::regclass
                 and attname='buyer_id' and not attisdropped) then
    alter table carts alter column session_hash drop not null,
      add column buyer_id int unique references users,
      add constraint cart_owner check ((session_hash is null) <> (buyer_id is null));
    -- Returning several orders may temporarily put a line above the checkout limit.
    alter table cart_items drop constraint cart_items_qty_check,
      add constraint cart_items_qty_check check (qty>0);
    insert into carts(buyer_id) select id from users where role='buyer';
    with moved as (
      delete from cart_items i using carts g,sessions s,carts b
      where i.cart_id=g.id and g.session_hash=s.token_hash and s.user_id=b.buyer_id
        and s.expires_at>now()
      returning b.id,i.variant_id,i.qty
    )
    insert into cart_items select id,variant_id,sum(qty) from moved group by id,variant_id;
    alter table orders add column payment_expired boolean not null default false;
  end if;
end $$;
