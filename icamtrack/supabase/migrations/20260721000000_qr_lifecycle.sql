alter type loan_status add value if not exists 'accepted';
alter type equipment_status add value if not exists 'reserved';
alter table loan_requests add column if not exists pickup_token text;
create unique index if not exists loan_requests_pickup_token_key
  on loan_requests (pickup_token) where pickup_token is not null;
