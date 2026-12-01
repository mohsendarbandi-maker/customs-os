-- Additive D1 fields for invoice and proforma identifiers and their source dates.
-- Existing shipment_customs_data rows and values remain unchanged.
ALTER TABLE shipment_customs_data ADD COLUMN proforma_no TEXT;
ALTER TABLE shipment_customs_data ADD COLUMN invoice_no TEXT;
ALTER TABLE shipment_customs_data ADD COLUMN proforma_date TEXT;
ALTER TABLE shipment_customs_data ADD COLUMN invoice_date TEXT;
