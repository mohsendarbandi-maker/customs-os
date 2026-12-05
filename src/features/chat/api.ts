export interface ChatSessionProfile {
  id: string;
  full_name?: string | null;
  role?: string | null;
}

export interface ChatSessionResponse {
  authenticated: boolean;
  profile?: ChatSessionProfile;
}

export interface ChatUser {
  id: string;
  full_name: string;
  role: string;
}

export interface ChatConversation {
  id: string;
  organization_id: string;
  type: 'direct' | 'group';
  title: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  member_role?: string;
  member_count?: number;
  unread_count?: number;
  direct_partner_name?: string | null;
  last_message_id?: string | null;
  last_message_body?: string | null;
  last_message_created_at?: string | null;
}

export interface ChatMessage {
  id: string;
  organization_id: string;
  conversation_id: string;
  sender_id: string;
  client_uuid: string;
  message_type: 'text';
  body: string | null;
  reply_to_message_id: string | null;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  sender_name?: string | null;
}

export class ChatApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.name = 'ChatApiError';
    this.code = code;
    this.status = status;
  }
}

export const CHAT_POLL_INTERVAL_MS = 5000;

interface ChatErrorPayload {
  ok?: boolean;
  error?: string;
}

interface ChatUsersPayload {
  ok: true;
  users: ChatUser[];
}

interface ChatConversationsPayload {
  ok: true;
  conversations: ChatConversation[];
}

interface ChatMessagesPayload {
  ok: true;
  messages: ChatMessage[];
}

interface ChatConversationPayload {
  ok: true;
  conversation: ChatConversation;
}

interface ChatMessagePayload {
  ok: true;
  message: ChatMessage;
}

async function chatRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ChatApiError('CHAT_NETWORK_UNAVAILABLE', 0);
  }

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null) as ChatErrorPayload | null;
  if (!response.ok || payload?.ok === false) {
    throw new ChatApiError(payload?.error || 'CHAT_REQUEST_FAILED', response.status);
  }
  if (!payload) throw new ChatApiError('CHAT_INVALID_RESPONSE', response.status);
  return payload as T;
}

export async function getChatSession(): Promise<ChatSessionResponse> {
  return chatRequest<ChatSessionResponse>('/api/auth/session');
}

export async function getChatUsers(search = ''): Promise<ChatUser[]> {
  const query = new URLSearchParams();
  if (search.trim()) query.set('search', search.trim());
  const suffix = query.size ? '?' + query.toString() : '';
  const result = await chatRequest<ChatUsersPayload>('/api/chat/users' + suffix);
  return result.users;
}

export async function getChatConversations(): Promise<ChatConversation[]> {
  const result = await chatRequest<ChatConversationsPayload>('/api/chat/conversations');
  return result.conversations;
}

export async function getChatMessages(conversationId: string): Promise<ChatMessage[]> {
  const result = await chatRequest<ChatMessagesPayload>(
    '/api/chat/conversations/' + encodeURIComponent(conversationId) + '/messages',
  );
  return result.messages;
}

export async function createDirectChatConversation(memberId: string): Promise<ChatConversation> {
  const result = await chatRequest<ChatConversationPayload>('/api/chat/conversations', {
    method: 'POST',
    body: JSON.stringify({
      type: 'direct',
      memberIds: [memberId],
      clientUuid: crypto.randomUUID(),
    }),
  });
  return result.conversation;
}

export async function sendChatTextMessage(conversationId: string, body: string): Promise<ChatMessage> {
  const result = await chatRequest<ChatMessagePayload>(
    '/api/chat/conversations/' + encodeURIComponent(conversationId) + '/messages',
    {
      method: 'POST',
      body: JSON.stringify({
        body,
        messageType: 'text',
        clientUuid: crypto.randomUUID(),
      }),
    },
  );
  return result.message;
}

export async function markChatConversationRead(conversationId: string): Promise<void> {
  await chatRequest<{ ok: true; last_read_at: string }>(
    '/api/chat/conversations/' + encodeURIComponent(conversationId) + '/read',
    { method: 'POST' },
  );
}
