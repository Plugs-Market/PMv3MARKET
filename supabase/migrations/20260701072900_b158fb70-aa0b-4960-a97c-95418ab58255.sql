
DELETE FROM paypal_ff_used_transaction_ids WHERE normalized_transaction_id='IPNREPLAY2B1FE710';

UPDATE orders
SET status = 'payee',
    paypal_ff_transaction_id = 'IPN-REPLAY-2B1FE710',
    paypal_ff_payer_email = 'client@example.invalid',
    paypal_ff_verified_at = now(),
    paypal_ff_verified_via = 'ipn'
WHERE id = '2b1fe710-e528-420f-8e4d-07817573a280' AND status = 'en_attente';
