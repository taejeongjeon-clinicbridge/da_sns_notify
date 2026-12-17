alter table reservations
  add column name_ko text not null default '' check (char_length(name_ko) <= 200),
  add column concerns_ko text not null default '' check (char_length(concerns_ko) <= 20000);
