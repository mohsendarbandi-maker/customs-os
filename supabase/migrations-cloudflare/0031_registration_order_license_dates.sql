-- Add a non-blocking expiry date for registration-order licenses.
-- Existing order_date remains the issuance date; existing values are preserved.
ALTER TABLE registration_orders ADD COLUMN expiry_date TEXT;
