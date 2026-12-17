create table if not exists favorites (
  user_id int not null references users on delete cascade,
  product_id int not null references products on delete cascade,
  primary key (user_id, product_id)
);
