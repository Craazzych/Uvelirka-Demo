create table users (
 id serial primary key, email text unique not null, name text not null, phone text not null default '',
 password_hash text not null, role text not null default 'buyer' check (role in ('buyer','admin'))
);
create table addresses (id serial primary key, user_id int not null references users, address text not null);
create table sessions (token_hash text primary key, user_id int references users, expires_at timestamptz not null default now()+interval '14 days');
create table password_reset_tokens (token_hash text primary key, user_id int not null references users, expires_at timestamptz not null default now()+interval '30 minutes');
create table failed_login_attempts (email text not null, occurred_at timestamptz not null default now());
create index failures on failed_login_attempts(email,occurred_at);
create table categories (id serial primary key, name text unique not null);
create table products (
 id serial primary key, code text unique not null, name text not null, category_id int not null references categories,
 metal text not null, fineness text not null, description text not null, active boolean not null default true
);
create table product_images (product_id int primary key references products, tile smallint not null constraint product_images_gallery_check check(tile between 0 and 26));
create table gemstones (id serial primary key, name text unique not null);
create table product_gemstones (product_id int references products, gemstone_id int references gemstones, primary key(product_id,gemstone_id));
create table variants (
 id serial primary key, product_id int not null references products, sku text unique not null,
 size text not null, price int not null check(price>0), active boolean not null default true, unique(product_id,size)
);
create table stock (variant_id int primary key references variants, on_hand int not null check(on_hand>=0));
create table carts (id serial primary key, session_hash text unique not null references sessions on update cascade on delete cascade);
create table cart_items (cart_id int references carts on delete cascade, variant_id int references variants, qty int not null check(qty between 1 and 999), primary key(cart_id,variant_id));
create table orders (
 id serial primary key, buyer_id int not null references users, request_key uuid not null, unique(buyer_id,request_key),
 created_at timestamptz not null default now(), name text not null, phone text not null, address text not null,
 delivery int not null check(delivery>=0), total bigint not null check(total>0), status text not null default 'Новый',
 method text not null check(method in ('online','receipt')), payment text not null, expires_at timestamptz
);
alter sequence orders_id_seq restart with 1042;
create index orders_buyer on orders(buyer_id,id);
create table order_items (
 id serial primary key, order_id int not null references orders, variant_id int not null references variants,
 name text not null, size text not null, tile smallint not null, qty int not null check(qty>0), price int not null check(price>0), unique(order_id,variant_id)
);
create table reservations (order_item_id int primary key references order_items, active boolean not null default true);
create index items_by_variant on order_items(variant_id);
create table payments (id serial primary key,order_id int not null references orders, request_key uuid not null, result text not null, created_at timestamptz not null default now(), unique(order_id,request_key));
create unique index successful_payment on payments(order_id) where result='Оплачено';
create table order_status_history (id serial primary key, order_id int not null references orders, actor int references users, event text not null, created_at timestamptz not null default now());
create table notifications (
 id serial primary key, recipient text not null, subject text not null, body text not null, attempts int not null default 0,
 next_attempt timestamptz not null default now(), sent_at timestamptz
);
create table audit_log (id serial primary key, actor int not null references users, action text not null, created_at timestamptz not null default now());
create view inventory as
 select v.id,v.product_id,v.size,v.sku,v.active,v.price,s.on_hand,coalesce(r.qty,0)::int reserved,s.on_hand-coalesce(r.qty,0)::int available
 from variants v join stock s on v.id=s.variant_id
 left join (select i.variant_id,sum(i.qty) qty from reservations r join order_items i on i.id=r.order_item_id where r.active group by i.variant_id) r on r.variant_id=v.id;
create view catalog as select p.*,c.name category,im.tile,coalesce(g.name,'Без вставки') gem
 from products p join categories c on c.id=p.category_id join product_images im on im.product_id=p.id
 left join product_gemstones link on link.product_id=p.id left join gemstones g on g.id=link.gemstone_id;
