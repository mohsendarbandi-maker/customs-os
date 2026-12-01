-- Additive D1 fields for the invoice and proforma references used in pre-declaration.
-- The existing shipment_customs_data rows and all existing values remain unchanged.
ALTER TABLE shipment_customs_data ADD COLUMN proforma_no TEXT;
ALTER TABLE shipment_customs_data ADD COLUMN invoice_no TEXT;
