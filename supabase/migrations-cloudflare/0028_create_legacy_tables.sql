-- Reconstructs the 45 legacy_* tables observed in production D1 on 2026-12-07.

-- Source: read-only sqlite_master inspection of D1 database 253f07bd-69b7-4bbe-a555-973b84fa7e83.

-- Idempotent: no DROP, ALTER, UPDATE, DELETE, or data writes.

-- Existing tables remain untouched; missing legacy tables are created.



CREATE TABLE IF NOT EXISTS "legacy_ai_interactions" ("id" TEXT, "organization_id" TEXT, "user_id" TEXT, "shipment_id" TEXT, "case_id" TEXT, "session_id" TEXT, "mode" TEXT, "query" TEXT, "answer" TEXT, "provider" TEXT, "model" TEXT, "latency_ms" INTEGER, "status" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_ai_operator_commands" ("id" TEXT, "organization_id" TEXT, "user_id" TEXT, "session_id" TEXT, "natural_command" TEXT, "page_context" TEXT, "module" TEXT, "action_code" TEXT, "target" TEXT, "plan" TEXT, "confidence" REAL, "risk_level" TEXT, "status" TEXT, "confirmation_required" INTEGER, "confirmation_at" TEXT, "final_confirmation_phrase" TEXT, "final_confirmation_at" TEXT, "matched_record_id" TEXT, "before_data" TEXT, "after_data" TEXT, "result" TEXT, "error_message" TEXT, "executed_by" TEXT, "executed_at" TEXT, "updated_at" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_case_checklist_items (id TEXT, organization_id TEXT, case_id TEXT, stage_no INTEGER, item_key TEXT, completed INTEGER, completed_at TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_case_status_history (id TEXT, organization_id TEXT, case_id TEXT, changed_by TEXT, previous_status TEXT, new_status TEXT, notes TEXT, created_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_chat_attachments" ("id" TEXT, "organization_id" TEXT, "conversation_id" TEXT, "message_id" TEXT, "storage_path" TEXT, "original_name" TEXT, "mime_type" TEXT, "size_bytes" INTEGER, "thumbnail_path" TEXT, "duration_seconds" REAL, "waveform" TEXT, "security_status" TEXT, "security_checked_at" TEXT, "security_error" TEXT, "created_by" TEXT, "created_at" TEXT, "updated_at" TEXT, "deleted_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_conversation_members" ("id" TEXT, "organization_id" TEXT, "conversation_id" TEXT, "user_id" TEXT, "role" TEXT, "muted_until" TEXT, "last_read_message_id" TEXT, "joined_at" TEXT, "left_at" TEXT, "deleted_at" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_conversations" ("id" TEXT, "organization_id" TEXT, "type" TEXT, "title" TEXT, "related_type" TEXT, "related_id" TEXT, "shared_with_organization_id" TEXT, "org_connection_id" TEXT, "created_by" TEXT, "created_at" TEXT, "updated_at" TEXT, "deleted_at" TEXT, "parent_conversation_id" TEXT, "hierarchy_kind" TEXT, "cargo_owner_id" TEXT, "shipment_id" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_message_reactions" ("id" TEXT, "organization_id" TEXT, "message_id" TEXT, "user_id" TEXT, "emoji" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_message_receipts" ("id" TEXT, "organization_id" TEXT, "message_id" TEXT, "user_id" TEXT, "status" TEXT, "delivered_at" TEXT, "read_at" TEXT, "created_at" TEXT, "updated_at" TEXT, "played_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_message_user_states" ("id" TEXT, "organization_id" TEXT, "message_id" TEXT, "user_id" TEXT, "starred_at" TEXT, "deleted_at" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_messages" ("id" TEXT, "organization_id" TEXT, "conversation_id" TEXT, "sender_id" TEXT, "client_uuid" TEXT, "message_type" TEXT, "body" TEXT, "reply_to_message_id" TEXT, "forwarded_from_message_id" TEXT, "thread_root_message_id" TEXT, "delivery_status" TEXT, "edited_at" TEXT, "deleted_at" TEXT, "deleted_for_all_at" TEXT, "created_at" TEXT, "updated_at" TEXT, "external_platform" TEXT, "external_connection_id" TEXT, "external_chat_id" TEXT, "external_message_id" TEXT, "external_sender_id" TEXT, "external_sender_name" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_user_focus" ("user_id" TEXT, "organization_id" TEXT, "conversation_id" TEXT, "focused_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("user_id"));

CREATE TABLE IF NOT EXISTS "legacy_chat_voice_calls" ("id" TEXT, "organization_id" TEXT, "conversation_id" TEXT, "caller_id" TEXT, "callee_id" TEXT, "status" TEXT, "answered_at" TEXT, "ended_at" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_customs_daily_digest_deliveries" ("organization_id" TEXT, "user_id" TEXT, "local_date" TEXT, "status" TEXT, "sent_devices" INTEGER, "failed_devices" INTEGER, "last_error" TEXT, "started_at" TEXT, "finished_at" TEXT, "created_at" TEXT, PRIMARY KEY ("user_id", "local_date"));

CREATE TABLE IF NOT EXISTS "legacy_customs_declaration_workflow_events" ("id" TEXT, "organization_id" TEXT, "declaration_id" TEXT, "workflow_id" TEXT, "event_type" TEXT, "previous_stage" TEXT, "current_stage" TEXT, "changed_fields" TEXT, "snapshot" TEXT, "actor_id" TEXT, "created_at" TEXT, "previous_snapshot" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_export_blob_parts" ("table_name" TEXT NOT NULL, "row_key" TEXT NOT NULL, "column_name" TEXT NOT NULL, "part_no" INTEGER NOT NULL, "content" TEXT, PRIMARY KEY ("table_name","row_key","column_name","part_no"));

CREATE TABLE IF NOT EXISTS legacy_file_manager_shipment_reports (id TEXT, organization_id TEXT, shipment_id TEXT, status TEXT, stage TEXT, report TEXT, created_by TEXT, actor_name TEXT, created_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_file_manager_upload_jobs" ("id" TEXT, "organization_id" TEXT, "idempotency_key" TEXT, "folder_id" TEXT, "shipment_id" TEXT, "created_by" TEXT, "original_name" TEXT, "mime_type" TEXT, "size_bytes" INTEGER, "status" TEXT, "file_asset_id" TEXT, "external_message_id" TEXT, "error_code" TEXT, "attempt_count" INTEGER, "created_at" TEXT, "updated_at" TEXT, "completed_at" TEXT, "connection_id" TEXT, "external_chat_id" TEXT, "document_name" TEXT, "document_type" TEXT, "telegram_file_id" TEXT, "telegram_file_unique_id" TEXT, "archive_tags" TEXT, "shipment_document_id" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_file_scans" ("id" TEXT, "organization_id" TEXT, "attachment_id" TEXT, "status" TEXT, "local_result" TEXT, "provider" TEXT, "provider_result" TEXT, "sha256" TEXT, "started_at" TEXT, "completed_at" TEXT, "created_at" TEXT, "attempts" INTEGER, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_file_share_tokens (id TEXT, organization_id TEXT, created_by TEXT, folder_id TEXT, connection_id TEXT, external_chat_id TEXT, token_hash TEXT, label TEXT, expires_at TEXT, revoked_at TEXT, last_used_at TEXT, created_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_financial_permissions (id TEXT, organization_id TEXT, user_id TEXT, view_own_expenses INTEGER, view_own_petty_cash INTEGER, view_own_receipts INTEGER, approve_other_expenses INTEGER, issue_payment_request INTEGER, view_org_financials INTEGER, view_profit INTEGER, created_at TEXT, updated_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_knowledge_chunks" ("id" TEXT, "organization_id" TEXT, "source_id" TEXT, "chunk_index" INTEGER, "content" TEXT, "page_number" INTEGER, "embedding" TEXT, "metadata" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_knowledge_page_extractions" ("id" TEXT, "organization_id" TEXT, "source_id" TEXT, "page_number" INTEGER, "original_chars" INTEGER, "extracted_text" TEXT, "page_kind" TEXT, "status" TEXT, "model" TEXT, "confidence" REAL, "attempts" INTEGER, "last_error" TEXT, "metadata" TEXT, "created_at" TEXT, "updated_at" TEXT, "next_attempt_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_knowledge_sources" ("id" TEXT, "organization_id" TEXT, "title" TEXT, "source_type" TEXT, "source_number" TEXT, "issued_at" TEXT, "effective_at" TEXT, "issuer" TEXT, "subject" TEXT, "keywords" TEXT, "status" TEXT, "source_url" TEXT, "storage_path" TEXT, "mime_type" TEXT, "metadata" TEXT, "created_by" TEXT, "created_at" TEXT, "updated_at" TEXT, "extracted_text" TEXT, "ai_extraction" TEXT, "reviewed_by" TEXT, "reviewed_at" TEXT, "review_note" TEXT, "extraction_model" TEXT, "extraction_confidence" REAL, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_knowledge_worker_state" ("worker_key" TEXT, "paused_until" TEXT, "last_status" TEXT, "last_error" TEXT, "updated_at" TEXT, PRIMARY KEY ("worker_key"));

CREATE TABLE IF NOT EXISTS "legacy_message_logs" ("id" TEXT, "organization_id" TEXT, "connection_id" TEXT, "direction" TEXT, "message_type" TEXT, "external_event_id" TEXT, "external_message_id" TEXT, "external_chat_id" TEXT, "file_asset_id" TEXT, "status" TEXT, "payload_summary" TEXT, "error_code" TEXT, "created_at" TEXT, "sent_at" TEXT, "chat_message_id" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_messenger_archive_topics (id TEXT, organization_id TEXT, connection_id TEXT, external_chat_id TEXT, topic_key TEXT, client_id TEXT, topic_id INTEGER, topic_name TEXT, status TEXT, last_error_code TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_messenger_chats (id TEXT, organization_id TEXT, connection_id TEXT, external_chat_id TEXT, chat_type TEXT, purpose TEXT, display_name TEXT, shipment_id TEXT, enabled INTEGER, created_at TEXT, conversation_id TEXT, client_id TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_messenger_connections (id TEXT, organization_id TEXT, platform TEXT, external_account_id TEXT, display_name TEXT, secret_ref TEXT, webhook_secret_ref TEXT, verify_token_ref TEXT, app_secret_ref TEXT, config TEXT, enabled INTEGER, created_by TEXT, created_at TEXT, updated_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_messenger_delivery_outbox" ("id" TEXT, "organization_id" TEXT, "connection_id" TEXT, "messenger_chat_id" TEXT, "chat_message_id" TEXT, "external_chat_id" TEXT, "status" TEXT, "attempt_count" INTEGER, "external_message_id" TEXT, "last_error_code" TEXT, "next_attempt_at" TEXT, "sent_at" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_messenger_report_runs" ("id" TEXT, "organization_id" TEXT, "messenger_chat_id" TEXT, "connection_id" TEXT, "report_date" TEXT, "status" TEXT, "attempt_count" INTEGER, "external_message_id" TEXT, "report_snapshot" TEXT, "error_code" TEXT, "sent_at" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_notification_outbox" ("id" TEXT, "organization_id" TEXT, "user_id" TEXT, "conversation_id" TEXT, "message_id" TEXT, "tag" TEXT, "title" TEXT, "body" TEXT, "url" TEXT, "payload" TEXT, "scheduled_at" TEXT, "attempts" INTEGER, "next_attempt_at" TEXT, "last_error" TEXT, "sent_at" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_office_company_profiles (id TEXT, organization_id TEXT, client_id TEXT, company_name TEXT, national_id TEXT, economic_code TEXT, registration_number TEXT, address TEXT, phone TEXT, email TEXT, letterhead_storage_path TEXT, stamp_storage_path TEXT, signature_storage_path TEXT, authorization_storage_path TEXT, authorized_signer_name TEXT, authority_reference TEXT, authority_valid_until TEXT, authority_status TEXT, authority_approved_by TEXT, authority_approved_at TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, company_name_fa TEXT, postal_code TEXT, fax TEXT, website TEXT, brand_logo_mark TEXT, brand_color TEXT, brand_style TEXT, auto_generate_stamp INTEGER, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_office_correspondence (id TEXT, organization_id TEXT, company_profile_id TEXT, direction TEXT, year_key TEXT, sequence_number INTEGER, registry_no TEXT, external_reference TEXT, letter_date TEXT, received_at TEXT, recipient_name TEXT, recipient_organization TEXT, sender_name TEXT, sender_organization TEXT, subject TEXT, body TEXT, notes TEXT, response_due_date TEXT, response_status TEXT, visible_to_client INTEGER, apply_stamp INTEGER, apply_signature INTEGER, status TEXT, approved_by TEXT, approved_at TEXT, issued_by TEXT, issued_at TEXT, sent_at TEXT, archived_at TEXT, parent_correspondence_id TEXT, created_by TEXT, updated_by TEXT, created_at TEXT, updated_at TEXT, issued_company_name TEXT, issued_company_national_id TEXT, issued_company_economic_code TEXT, issued_company_registration_number TEXT, issued_company_address TEXT, issued_company_phone TEXT, issued_company_email TEXT, issued_signer_name TEXT, issued_letterhead_storage_path TEXT, issued_stamp_storage_path TEXT, issued_signature_storage_path TEXT, issued_authorization_storage_path TEXT, issued_authority_reference TEXT, issued_authority_valid_until TEXT, issued_authority_approved_by TEXT, issued_authority_approved_at TEXT, issued_company_name_fa TEXT, issued_company_postal_code TEXT, issued_company_fax TEXT, issued_company_website TEXT, issued_brand_logo_mark TEXT, issued_brand_color TEXT, issued_brand_style TEXT, issued_generated_stamp INTEGER, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_office_correspondence_events (id TEXT, organization_id TEXT, correspondence_id TEXT, event_type TEXT, from_status TEXT, to_status TEXT, details TEXT, actor_id TEXT, created_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS legacy_organization_settings (organization_id TEXT, settings TEXT, updated_by TEXT, updated_at TEXT, PRIMARY KEY (organization_id));

CREATE TABLE IF NOT EXISTS "legacy_organizations" ("id" TEXT, "name" TEXT, "economic_code" TEXT, "created_at" TEXT, "updated_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS "legacy_pdf_document_recognition_samples" ("id" TEXT, "organization_id" TEXT, "document_type" TEXT, "sample_name" TEXT, "source_filename" TEXT, "source_mime_type" TEXT, "sample_hash" TEXT, "page_count" INTEGER, "features" TEXT, "created_by" TEXT, "created_at" TEXT, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_permit_rules (id TEXT, organization_id TEXT, rule_name TEXT, hs_prefix TEXT, cargo_keyword TEXT, permit_type TEXT, issuing_authority TEXT, required INTEGER, priority INTEGER, note TEXT, is_active INTEGER, created_at TEXT, updated_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_push_subscriptions" ("id" TEXT, "organization_id" TEXT, "user_id" TEXT, "endpoint" TEXT, "p256dh" TEXT, "auth" TEXT, "user_agent" TEXT, "platform" TEXT, "created_at" TEXT, "last_seen_at" TEXT, "last_success_at" TEXT, "failure_count" INTEGER, "is_active" INTEGER, PRIMARY KEY ("id"));

CREATE TABLE IF NOT EXISTS legacy_shipment_files (id TEXT, organization_id TEXT, shipment_id TEXT, file_asset_id TEXT, document_type TEXT, created_by TEXT, created_at TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_user_device_sessions" ("session_id" TEXT, "user_id" TEXT, "device_label" TEXT, "user_agent" TEXT, "app_origin" TEXT, "created_at" TEXT, "last_seen_at" TEXT, "revoked_at" TEXT, PRIMARY KEY ("session_id"));

CREATE TABLE IF NOT EXISTS legacy_user_settings (user_id TEXT, settings TEXT, updated_at TEXT, PRIMARY KEY (user_id));

CREATE TABLE IF NOT EXISTS legacy_voucher_line_items (id TEXT, organization_id TEXT, voucher_id TEXT, "row_number" INTEGER, description TEXT, category_id TEXT, description_category TEXT, receipt_number TEXT, debit_amount REAL, credit_amount REAL, status TEXT, void_reason TEXT, voided_by TEXT, voided_at TEXT, created_at TEXT, updated_at TEXT, source_cost_item_id TEXT, PRIMARY KEY (id));

CREATE TABLE IF NOT EXISTS "legacy_webhook_events" ("id" TEXT, "organization_id" TEXT, "connection_id" TEXT, "external_event_id" TEXT, "event_type" TEXT, "status" TEXT, "attempt_count" INTEGER, "error_code" TEXT, "received_at" TEXT, "processed_at" TEXT, PRIMARY KEY ("id"));

