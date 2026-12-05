-- Approval + deposit model: new order and payment states (additive; existing values unchanged)
alter type public.order_status add value if not exists 'pending_approval';
alter type public.order_status add value if not exists 'info_requested';
alter type public.order_status add value if not exists 'awaiting_deposit';
alter type public.order_status add value if not exists 'confirmed';
alter type public.order_status add value if not exists 'declined';
alter type public.order_status add value if not exists 'cancellation_requested';
alter type public.order_status add value if not exists 'refund_pending';

alter type public.payment_status add value if not exists 'unpaid';
alter type public.payment_status add value if not exists 'deposit_paid';
