-- Catering and event quotes can need more than 50 of an item. Match the quote limit (1–10,000).
-- Existing rows all satisfy the wider rule; the live menu checkout still caps menu orders at 50 in its own code.
alter table public.order_items drop constraint order_items_quantity_check;
alter table public.order_items add constraint order_items_quantity_check check (quantity >= 1 and quantity <= 10000);
