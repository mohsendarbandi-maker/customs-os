# Registration-order Jalali license dates — production deployment

- Change: PR #386, merged to `main` as `047a059e61a682d7a6a78eb79cd24ebbea826d1f`.
- Production D1: additive nullable `registration_orders.expiry_date` column was applied and verified before deployment; existing registration-order rows and identifiers were not rewritten.
- Worker: Cloudflare reported a successful build/deployment for the PR head `64c1e630ec6c1c80063beca418ed5f3147c29e64`.
- Application: production deployment is approved after CI success; issue and expiry dates are entered/displayed in Jalali; expiry warnings are informational and do not block operations.
- Safety: no destructive D1 operation; no expiry validation gate; issuance date remains the registration-order `order_date` and is carried to stage 2.
