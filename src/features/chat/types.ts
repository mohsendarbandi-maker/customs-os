export type ChatConversation = {
  conversation_id: string;
  type: string;
  title: string | null;
  updated_at: string;
  last_message_id: string | null;
  last_message_body: string | null;
  last_message_created_at: string | null;
  unread_count: number;
  muted_until: string | null;
  display_name?: string | null;
  display_phone?: string | null;
  display_user_id?: string | null;
  external_platform?: 'telegram' | 'bale' | string | null;
  hierarchy_kind?: 'regular' | 'owner_group' | 'shipment_group';
  parent_conversation_id?: string | null;
  cargo_owner_id?: string | null;
  shipment_id?: string | null;
  shipment_display_name?: string | null;
  shipment_bl_number?: string | null;
  shipment_status?: string | null;
};

export type ChatReaction = {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
};

export type ChatMessageUserState = {
  starred_at: string | null;
  deleted_at: string | null;
};

export type ChatMessageReceipt = {
  user_id: string;
  status: 'delivered' | 'read';
  delivered_at: string | null;
  read_at: string | null;
  played_at: string | null;
};

export type ChatMessage = {
  id: string;
  organization_id: string;
  conversation_id: string;
  sender_id: string | null;
  external_platform?: string | null;
  external_connection_id?: string | null;
  external_chat_id?: string | null;
  external_message_id?: string | null;
  external_sender_id?: string | null;
  external_sender_name?: string | null;
  client_uuid: string;
  message_type: string;
  body: string | null;
  reply_to_message_id: string | null;
  forwarded_from_message_id: string | null;
  thread_root_message_id: string | null;
  delivery_status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'queued';
  edited_at: string | null;
  deleted_at: string | null;
  deleted_for_all_at: string | null;
  created_at: string;
  updated_at: string;
  sender_name?: string | null;
  attachments?: ChatAttachment[];
  reactions?: ChatReaction[];
  starred?: boolean;
  pinned?: boolean;
  receipts?: ChatMessageReceipt[];
};


export type ChatAttachment = {
  id: string;
  message_id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  waveform: unknown;
  security_status: string;
  security_checked_at: string | null;
  security_error: string | null;
  url: string | null;
};
