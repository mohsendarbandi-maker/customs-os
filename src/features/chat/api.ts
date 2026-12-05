import { supabase } from '../../lib/supabase';
import { makeClientId } from '../../lib/clientId';
import { sendChatRpc } from '../../lib/offlineQueue';
import type { ChatConversation, ChatMessage, ChatMessageReceipt } from './types';
import { mergeChatConversationSources } from './conversationModel';
import { isCloudflareD1AuthHost } from '../../lib/recoveryHost';

const unwrap = <T>(result: { data: T | null; error: { message: string } | null }): T => {
  if (result.error) throw new Error(result.error.message);
  if (result.data === null) throw new Error('پاسخ سامانه خالی است.');
  return result.data;
};

type D1ChatPayload = Record<string, any>;
const useD1Chat = () => isCloudflareD1AuthHost();
async function d1ChatRequest<T extends D1ChatPayload = D1ChatPayload>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({} as D1ChatPayload)) as T;
  if (!response.ok || payload.ok === false) {
    throw new Error(String(payload.error || 'CHAT_D1_REQUEST_FAILED') + ' (' + response.status + ')');
  }
  return payload;
}
const d1ChatJson = (body: unknown): string => JSON.stringify(body);

type SignedAttachmentUrl = { url: string; expiresAt: number };
const signedAttachmentUrlCache = new Map<string, SignedAttachmentUrl>();
const signedAttachmentUrlPending = new Map<string, Promise<string | null>>();
const SIGNED_ATTACHMENT_URL_CACHE_TTL_MS = 50 * 60 * 1000;
const SIGNED_ATTACHMENT_URL_CACHE_LIMIT = 200;

// Signed URLs expire after one hour. Reuse them in this app session for 50 minutes,
// and coalesce concurrent refreshes so every chat re-render does not sign every file again.
async function getSignedAttachmentUrl(storagePath: string, userId: string): Promise<string | null> {
  const cacheKey = userId + ':' + storagePath;
  const now = Date.now();
  const cached = signedAttachmentUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    signedAttachmentUrlCache.delete(cacheKey);
    signedAttachmentUrlCache.set(cacheKey, cached);
    return cached.url;
  }
  if (cached) signedAttachmentUrlCache.delete(cacheKey);

  const pending = signedAttachmentUrlPending.get(cacheKey);
  if (pending) return pending;

  const request = (async (): Promise<string | null> => {
    try {
      const signed = await supabase.storage.from('chat-files').createSignedUrl(storagePath, 3600);
      const url = signed.data?.signedUrl;
      if (signed.error || !url) return null;
      while (signedAttachmentUrlCache.size >= SIGNED_ATTACHMENT_URL_CACHE_LIMIT) {
        const oldest = signedAttachmentUrlCache.keys().next().value;
        if (oldest === undefined) break;
        signedAttachmentUrlCache.delete(oldest);
      }
      signedAttachmentUrlCache.set(cacheKey, {
        url,
        expiresAt: Date.now() + SIGNED_ATTACHMENT_URL_CACHE_TTL_MS,
      });
      return url;
    } catch {
      return null;
    } finally {
      signedAttachmentUrlPending.delete(cacheKey);
    }
  })();
  signedAttachmentUrlPending.set(cacheKey, request);
  return request;
}

export async function listConversations(): Promise<ChatConversation[]> {
  if (useD1Chat()) {
    const [regular, hierarchy] = await Promise.all([
      d1ChatRequest<{ conversations: ChatConversation[] }>('/api/chat/v2/conversations'),
      d1ChatRequest<{ conversations: ChatHierarchyItem[] }>('/api/chat/v2/hierarchy'),
    ]);
    const hierarchyConversations: ChatConversation[] = (hierarchy.conversations || []).map((item) => ({
      conversation_id: item.conversation_id,
      type: item.type,
      title: item.title,
      updated_at: item.updated_at,
      last_message_id: item.last_message_id,
      last_message_body: item.last_message_body,
      last_message_created_at: item.last_message_created_at,
      unread_count: item.unread_count,
      muted_until: item.muted_until,
      hierarchy_kind: item.hierarchy_kind,
      parent_conversation_id: item.parent_conversation_id,
      cargo_owner_id: item.cargo_owner_id,
      shipment_id: item.shipment_id,
      shipment_display_name: item.shipment_display_name,
      shipment_bl_number: item.shipment_bl_number,
      shipment_status: item.shipment_status,
    }));
    return mergeChatConversationSources(regular.conversations || [], hierarchyConversations);
  }
  const result = await supabase.rpc('chat_conversation_list', { p_limit: 100 });
  const conversations = unwrap(result) as ChatConversation[];

  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) return conversations;

  // Keep the hierarchy lookup independent of the ordinary conversation query.
  // Special owner/shipment groups can exist even when the regular list is empty,
  // and must remain valid forwarding destinations in that case.
  let regular = conversations;
  if (conversations.length) {
    const conversationIds = conversations.map((item) => item.conversation_id);
    const members = await supabase
      .from('chat_conversation_members')
      .select('conversation_id,user_id')
      .in('conversation_id', conversationIds)
      .is('deleted_at', null)
      .is('left_at', null)
      .neq('user_id', userId);

    if (!members.error && members.data?.length) {
      const partnerIds = [...new Set(members.data.map((item) => item.user_id))];
      const profiles = await supabase
        .from('profiles')
        .select('id,full_name,phone')
        .in('id', partnerIds)
        .eq('is_active', true);

      if (!profiles.error) {
        const profileMap = new Map((profiles.data ?? []).map((item) => [item.id, item]));
        const partnerMap = new Map<string, { full_name: string; phone: string | null }>();
        const partnerIdMap = new Map<string, string>();

        for (const member of members.data) {
          const person = profileMap.get(member.user_id);
          if (person && !partnerMap.has(member.conversation_id)) {
            partnerMap.set(member.conversation_id, person);
            partnerIdMap.set(member.conversation_id, member.user_id);
          }
        }

        regular = conversations
          .filter((conversation) => conversation.type !== 'direct' || partnerMap.has(conversation.conversation_id))
          .map((conversation) => {
            const person = conversation.type === 'direct' ? partnerMap.get(conversation.conversation_id) : undefined;
            return person
              ? {
                  ...conversation,
                  display_name: person.full_name || null,
                  display_phone: person.phone,
                  display_user_id: partnerIdMap.get(conversation.conversation_id) ?? null,
                }
              : conversation;
          });
      }
    }
  }

  const hierarchy = await listChatHierarchy();
  const hierarchyConversations: ChatConversation[] = hierarchy.map((item) => ({
    conversation_id: item.conversation_id,
    type: item.type,
    title: item.title,
    updated_at: item.updated_at,
    last_message_id: item.last_message_id,
    last_message_body: item.last_message_body,
    last_message_created_at: item.last_message_created_at,
    unread_count: item.unread_count,
    muted_until: item.muted_until,
    hierarchy_kind: item.hierarchy_kind,
    parent_conversation_id: item.parent_conversation_id,
    cargo_owner_id: item.cargo_owner_id,
    shipment_id: item.shipment_id,
    shipment_display_name: item.shipment_display_name,
    shipment_bl_number: item.shipment_bl_number,
    shipment_status: item.shipment_status,
  }));

  return mergeChatConversationSources(regular, hierarchyConversations);
}

async function enrichMessages(messages: ChatMessage[]): Promise<ChatMessage[]> {
  if (!messages.length) return messages;

  const senderIds = [...new Set(messages.map((m) => m.sender_id).filter(Boolean))];
  const senderProfiles = senderIds.length
    ? await supabase.from('profiles').select('id,full_name').in('id', senderIds)
    : { data: [], error: null };
  const senderNames = new Map((senderProfiles.data ?? []).map((item) => [item.id, item.full_name]));

  const ids = messages.map((m) => m.id);
  const [attachmentsResult, reactionsResult, pinsResult, starsResult, receiptsResult] = await Promise.all([
    supabase
      .from('chat_attachments')
      .select(
        'id,message_id,storage_path,original_name,mime_type,size_bytes,duration_seconds,waveform,security_status,security_checked_at,security_error',
      )
      .in('message_id', ids)
      .is('deleted_at', null),
    supabase
      .from('chat_message_reactions')
      .select('id,message_id,user_id,emoji,created_at')
      .in('message_id', ids),
    supabase.from('chat_message_pins').select('message_id').in('message_id', ids),
    supabase
      .from('chat_message_user_states')
      .select('message_id,starred_at,deleted_at')
      .in('message_id', ids)
      .eq('user_id', (await supabase.auth.getUser()).data.user?.id ?? ''),
    supabase
      .from('chat_message_receipts')
      .select('message_id,user_id,status,delivered_at,read_at,played_at')
      .in('message_id', ids),
  ]);

  if (attachmentsResult.error) throw new Error(attachmentsResult.error.message);
  if (reactionsResult.error) throw new Error(reactionsResult.error.message);
  if (pinsResult.error) throw new Error(pinsResult.error.message);
  if (starsResult.error) throw new Error(starsResult.error.message);
  if (receiptsResult.error) throw new Error(receiptsResult.error.message);

  const sessionResult = await supabase.auth.getSession();
  const signingUserId = sessionResult.data.session?.user.id ?? null;
  const enrichedAttachments = await Promise.all(
    (attachmentsResult.data ?? []).map(async (attachment) => ({
      ...attachment,
      url: attachment.storage_path && signingUserId
        ? await getSignedAttachmentUrl(attachment.storage_path, signingUserId)
        : null,
    })),
  );

  const byMessage = new Map<string, ChatMessage['attachments']>();
  for (const attachment of enrichedAttachments) {
    const list = byMessage.get(attachment.message_id) ?? [];
    list.push(attachment);
    byMessage.set(attachment.message_id, list);
  }

  const reactionMap = new Map<string, ChatMessage['reactions']>();
  for (const reaction of reactionsResult.data ?? []) {
    const list = reactionMap.get(reaction.message_id) ?? [];
    list.push(reaction);
    reactionMap.set(reaction.message_id, list);
  }

  const pinnedIds = new Set((pinsResult.data ?? []).map((item) => item.message_id));
  const starredIds = new Set(
    (starsResult.data ?? [])
      .filter((item) => item.starred_at !== null && item.deleted_at === null)
      .map((item) => item.message_id),
  );

  const receiptMap = new Map<string, ChatMessageReceipt[]>();
  for (const receipt of receiptsResult.data ?? []) {
    const list = receiptMap.get(receipt.message_id) ?? [];
    list.push(receipt);
    receiptMap.set(receipt.message_id, list);
  }

  return messages.map((message) => ({
    ...message,
    sender_name: message.external_sender_name ?? senderNames.get(message.sender_id ?? '') ?? null,
    attachments: byMessage.get(message.id) ?? [],
    reactions: reactionMap.get(message.id) ?? [],
    pinned: pinnedIds.has(message.id),
    starred: starredIds.has(message.id),
    receipts: receiptMap.get(message.id) ?? [],
  }));
}

export async function listMessages(
  conversationId: string,
  cursor?: { createdAt: string; id: string },
): Promise<ChatMessage[]> {
  if (useD1Chat()) {
    const params = new URLSearchParams({ limit: '50' });
    if (cursor) { params.set('beforeCreatedAt', cursor.createdAt); params.set('beforeId', cursor.id); }
    const result = await d1ChatRequest<{ messages: ChatMessage[] }>(
      '/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/messages?' + params.toString(),
    );
    return result.messages || [];
  }
  const result = await supabase.rpc('chat_list_messages', {
    p_conversation_id: conversationId,
    p_before_created_at: cursor?.createdAt ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: 50,
  });
  return enrichMessages(unwrap(result) as ChatMessage[]);
}

export async function listMessagesAfter(
  conversationId: string,
  cursor: { createdAt: string; id: string },
): Promise<ChatMessage[]> {
  if (useD1Chat()) {
    const params = new URLSearchParams({
      afterCreatedAt: cursor.createdAt,
      afterId: cursor.id,
      limit: '100',
    });
    const result = await d1ChatRequest<{ messages: ChatMessage[] }>(
      '/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/messages?' + params.toString(),
    );
    return result.messages || [];
  }
  const result = await supabase
    .from('chat_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .or(
      `created_at.gt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.gt.${cursor.id})`,
    )
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(100);

  if (result.error) throw new Error(result.error.message);
  return enrichMessages((result.data ?? []) as ChatMessage[]);
}

export async function listMessageReceipts(messageIds: string[]): Promise<ChatMessageReceipt[]> {
  if (!messageIds.length) return [];
  if (useD1Chat()) {
    const params = new URLSearchParams({ ids: messageIds.slice(0, 100).join(',') });
    const result = await d1ChatRequest<{ receipts: ChatMessageReceipt[] }>('/api/chat/v2/receipts?' + params.toString());
    return result.receipts || [];
  }
  const result = await supabase
    .from('chat_message_receipts')
    .select('message_id,user_id,status,delivered_at,read_at,played_at')
    .in('message_id', messageIds);
  if (result.error) throw new Error(result.error.message);
  return result.data as ChatMessageReceipt[];
}

export async function getMessageById(messageId: string): Promise<ChatMessage | null> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ message: ChatMessage }>('/api/chat/v2/messages/' + encodeURIComponent(messageId));
    return result.message || null;
  }
  const result = await supabase.from('chat_messages').select('*').eq('id', messageId).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) return null;
  const messages = await enrichMessages([result.data as ChatMessage]);
  return messages[0] ?? null;
}

export async function sendMessage(
  conversationId: string,
  clientUuid: string,
  body: string,
  replyToMessageId?: string | null,
): Promise<ChatMessage | { queued: true; queueId: string }> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ message: ChatMessage }>(
      '/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/messages',
      { method: 'POST', body: d1ChatJson({
        clientUuid, messageType: 'text', body,
        replyToMessageId: replyToMessageId ?? null,
      }) },
    );
    return result.message;
  }
  const result = await sendChatRpc({
    p_conversation_id: conversationId,
    p_client_uuid: clientUuid,
    p_message_type: 'text',
    p_body: body,
    p_reply_to_message_id: replyToMessageId ?? null,
    p_forwarded_from_message_id: null,
    p_thread_root_message_id: null,
  });

  if (result.queued) return { queued: true, queueId: result.queueId };
  return result.data as ChatMessage;
}

export async function setMessageMentions(messageId: string, userIds: string[]): Promise<number> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ count?: number; mentions?: number }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/mentions',
      { method: 'POST', body: d1ChatJson({ userIds }) },
    );
    return Number(result.count ?? result.mentions ?? 0);
  }
  const result = await supabase.rpc('chat_set_message_mentions', {
    p_message_id: messageId,
    p_user_ids: userIds,
  });
  return unwrap(result) as number;
}

export async function markRead(conversationId: string, messageId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/read', {
      method: 'POST', body: d1ChatJson({ messageId }),
    });
    return;
  }
  const result = await supabase.rpc('chat_mark_read', {
    p_conversation_id: conversationId,
    p_message_id: messageId,
  });
  if (result.error) throw new Error(result.error.message);
}

export async function markDelivered(messageId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/delivered', { method: 'POST' });
    return;
  }
  const result = await supabase.rpc('chat_mark_delivered', { p_message_id: messageId });
  if (result.error) throw new Error(result.error.message);
}

export async function markPlayed(messageId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/played', { method: 'POST' });
    return;
  }
  const result = await supabase.rpc('chat_mark_played', { p_message_id: messageId });
  if (result.error) throw new Error(result.error.message);
}

export async function markChatFocus(conversationId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/focus', { method: 'POST', body: d1ChatJson({ conversationId }) });
    return;
  }
  const result = await supabase.rpc('chat_mark_focus', { p_conversation_id: conversationId });
  if (result.error) throw new Error(result.error.message);
}

export async function clearChatFocus(): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/focus', { method: 'DELETE' });
    return;
  }
  const result = await supabase.rpc('chat_clear_focus');
  if (result.error) throw new Error(result.error.message);
}

export async function createDirectConversation(userId: string): Promise<ChatConversation & { id: string }> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ conversation: ChatConversation & { id: string } }>(
      '/api/chat/v2/conversations', { method: 'POST', body: d1ChatJson({ type: 'direct', directUserId: userId }) },
    );
    return result.conversation;
  }
  const result = await supabase.rpc('chat_create_conversation', {
    p_type: 'direct',
    p_title: null,
    p_related_type: null,
    p_related_id: null,
    p_shared_with_organization_id: null,
    p_org_connection_id: null,
    p_direct_user_id: userId,
  });
  return unwrap(result) as ChatConversation & { id: string };
}

export async function deleteForMe(messageId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/messages/' + encodeURIComponent(messageId), { method: 'DELETE' });
    return;
  }
  const result = await supabase.rpc('chat_delete_message_for_me', { p_message_id: messageId });
  if (result.error) throw new Error(result.error.message);
}

export async function deleteForAll(messageId: string): Promise<void> {
  if (useD1Chat()) {
    await d1ChatRequest('/api/chat/v2/messages/delete-for-all', { method: 'POST', body: d1ChatJson({ messageId }) });
    return;
  }
  const result = await supabase.rpc('chat_delete_message_for_all', { p_message_id: messageId });
  if (result.error) throw new Error(result.error.message);
}

export async function searchChat(query: string, conversationId?: string) {
  if (useD1Chat()) {
    const params = new URLSearchParams({ q: query });
    if (conversationId) params.set('conversationId', conversationId);
    const result = await d1ChatRequest<{ results: Array<{ kind: string; id: string; conversation_id: string; title: string; snippet: string; created_at: string }> }>(
      '/api/chat/v2/search?' + params.toString(),
    );
    return result.results || [];
  }
  const result = await supabase.rpc('chat_search', {
    p_query: query,
    p_conversation_id: conversationId ?? null,
    p_limit: 30,
  });
  return unwrap(result) as Array<{
    kind: string;
    id: string;
    conversation_id: string;
    title: string;
    snippet: string;
    created_at: string;
  }>;
}

export type OrgConnection = {
  id: string;
  source_organization_id: string;
  target_organization_id: string;
  relationship_type: string;
  status: string;
  requested_by: string;
  accepted_by: string | null;
  created_at: string;
  updated_at: string;
  source_name: string;
  target_name: string;
};

export async function listOrgConnections(): Promise<OrgConnection[]> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ connections: OrgConnection[] }>('/api/chat/v2/org-connections');
    return result.connections || [];
  }
  const result = await supabase.rpc('chat_list_org_connections');
  return unwrap(result) as OrgConnection[];
}

export async function createOrgConnection(targetOrganizationId: string, relationshipType = 'business_partner') {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ connection: OrgConnection }>('/api/chat/v2/org-connections', {
      method: 'POST', body: d1ChatJson({ targetOrganizationId, relationshipType }),
    });
    return result.connection;
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('ابتدا وارد سیستم شوید.');
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single();
  if (profileError) throw profileError;
  const result = await supabase
    .from('org_connections')
    .insert({
      source_organization_id: profile.organization_id,
      target_organization_id: targetOrganizationId,
      relationship_type: relationshipType,
      status: 'pending',
      requested_by: user.id,
    })
    .select('*')
    .single();
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function acceptOrgConnection(connectionId: string) {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ connection: OrgConnection }>(
      '/api/chat/v2/org-connections/' + encodeURIComponent(connectionId) + '/accept', { method: 'POST' },
    );
    return result.connection;
  }
  const result = await supabase
    .from('org_connections')
    .update({
      status: 'accepted',
      accepted_by: (await supabase.auth.getUser()).data.user?.id ?? null,
    })
    .eq('id', connectionId)
    .eq('status', 'pending')
    .select('*')
    .single();
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function cancelOrgConnection(connectionId: string) {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ connection: OrgConnection }>(
      '/api/chat/v2/org-connections/' + encodeURIComponent(connectionId) + '/cancel', { method: 'POST' },
    );
    return result.connection;
  }
  const result = await supabase
    .from('org_connections')
    .update({ status: 'cancelled' })
    .eq('id', connectionId)
    .select('*')
    .single();
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function addConversationMember(conversationId: string, userId: string, role = 'member') {
  if (useD1Chat()) {
    const result = await d1ChatRequest('/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/members', {
      method: 'POST', body: d1ChatJson({ userId, role }),
    });
    return result;
  }
  const result = await supabase.rpc('chat_add_member', {
    p_conversation_id: conversationId,
    p_user_id: userId,
    p_role: role,
  });
  return unwrap(result);
}

export async function createConversation(input: {
  type: 'group' | 'company_channel' | 'related' | 'shared_company';
  title: string;
  relatedType?: string | null;
  relatedId?: string | null;
  sharedWithOrganizationId?: string | null;
  orgConnectionId?: string | null;
}) {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ conversation: ChatConversation }>('/api/chat/v2/conversations', {
      method: 'POST',
      body: d1ChatJson({
        type: input.type, title: input.title, relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null, sharedWithOrganizationId: input.sharedWithOrganizationId ?? null,
        orgConnectionId: input.orgConnectionId ?? null,
      }),
    });
    return result.conversation;
  }
  const result = await supabase.rpc('chat_create_conversation', {
    p_type: input.type,
    p_title: input.title,
    p_related_type: input.relatedType ?? null,
    p_related_id: input.relatedId ?? null,
    p_shared_with_organization_id: input.sharedWithOrganizationId ?? null,
    p_org_connection_id: input.orgConnectionId ?? null,
    p_direct_user_id: null,
  });
  return unwrap(result);
}

const TUS_THRESHOLD_BYTES = 6 * 1024 * 1024;
const TUS_CHUNK_BYTES = 6 * 1024 * 1024;

function base64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, Math.min(start + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function chatStorageBaseUrl(): string {
  const env = (import.meta as any).env;
  const local = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
  return (local ? String(env.VITE_SUPABASE_URL || '') : window.location.origin).replace(/\/$/, '');
}

async function uploadChatAttachmentResumable(
  storagePath: string,
  file: File,
  onProgress?: (percentage: number) => void,
): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) throw new Error('نشست معتبر نیست؛ دوباره وارد وب‌سایت شوید.');
  const env = (import.meta as any).env;
  const apiKey = String(env.VITE_SUPABASE_ANON_KEY || '');
  if (!apiKey) throw new Error('کلید عمومی ذخیره‌سازی تنظیم نشده است.');
  const baseUrl = chatStorageBaseUrl();
  const endpoint = new URL('/storage/v1/upload/resumable', baseUrl).toString();
  const mime = file.type || 'application/octet-stream';
  const metadata = [
    ['bucketName', 'chat-files'],
    ['objectName', storagePath],
    ['contentType', mime],
    ['cacheControl', '3600'],
  ].map(([key, value]) => key + ' ' + base64Utf8(value)).join(',');
  const create = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      apikey: apiKey,
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size),
      'Upload-Metadata': metadata,
    },
    cache: 'no-store',
  });
  if (create.status !== 201) {
    const detail = (await create.text().catch(() => '')).slice(0, 240);
    throw new Error(('ایجاد آپلود قابل‌ادامه ناموفق بود (' + create.status + ') ' + detail).trim());
  }
  const location = create.headers.get('Location');
  if (!location) throw new Error('سرور نشانی ادامهٔ آپلود را برنگرداند.');
  const uploadUrl = new URL(location, endpoint);
  const configuredBase = new URL(baseUrl);
  if (uploadUrl.pathname.startsWith('/upload/resumable/')) {
    uploadUrl.pathname = '/storage/v1' + uploadUrl.pathname;
  }
  if (!uploadUrl.pathname.startsWith('/storage/v1/upload/resumable/')) {
    throw new Error('مسیر ادامهٔ آپلود از سوی ذخیره‌سازی معتبر نیست.');
  }
  // Keep upload chunks on the same-origin Cloudflare proxy in production.
  uploadUrl.protocol = configuredBase.protocol;
  uploadUrl.host = configuredBase.host;

  const commonHeaders = {
    authorization: 'Bearer ' + token,
    apikey: apiKey,
    'Tus-Resumable': '1.0.0',
  };
  const readOffset = async (): Promise<number> => {
    const response = await fetch(uploadUrl.toString(), { method: 'HEAD', headers: commonHeaders, cache: 'no-store' });
    if (!response.ok) throw new Error('دریافت وضعیت ادامهٔ آپلود ناموفق بود (' + response.status + ').');
    const offset = Number(response.headers.get('Upload-Offset'));
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > file.size) {
      throw new Error('وضعیت بایت‌های آپلودشده معتبر نیست.');
    }
    return offset;
  };
  const patchChunk = (offset: number, chunk: Blob): Promise<number> => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PATCH', uploadUrl.toString(), true);
    xhr.setRequestHeader('authorization', commonHeaders.authorization);
    xhr.setRequestHeader('apikey', commonHeaders.apikey);
    xhr.setRequestHeader('Tus-Resumable', commonHeaders['Tus-Resumable']);
    xhr.setRequestHeader('Upload-Offset', String(offset));
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && file.size > 0) onProgress?.(Math.min(99, ((offset + event.loaded) / file.size) * 100));
    };
    xhr.onerror = () => reject(new Error('ارتباط هنگام ارسال بخشی از فایل قطع شد.'));
    xhr.ontimeout = () => reject(new Error('ارسال بخشی از فایل بیش از حد طول کشید.'));
    xhr.onload = () => {
      if (xhr.status !== 204) {
        reject(new Error('ارسال بخشی از فایل ناموفق بود (' + xhr.status + ').'));
        return;
      }
      const nextOffset = Number(xhr.getResponseHeader('Upload-Offset'));
      resolve(Number.isSafeInteger(nextOffset) && nextOffset >= offset ? nextOffset : offset + chunk.size);
    };
    xhr.send(chunk);
  });

  let offset = 0;
  let retries = 0;
  const retryDelays = [700, 1500, 3000, 5000, 8000];
  onProgress?.(0);
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(offset + TUS_CHUNK_BYTES, file.size));
    try {
      const nextOffset = await patchChunk(offset, chunk);
      if (nextOffset <= offset || nextOffset > file.size) throw new Error('ذخیره‌سازی پیشرفت نامعتبر برگرداند.');
      offset = nextOffset;
      retries = 0;
      onProgress?.(Math.min(99, (offset / file.size) * 100));
    } catch (uploadError) {
      retries += 1;
      if (retries > retryDelays.length) throw uploadError;
      await new Promise((resolve) => setTimeout(resolve, retryDelays[retries - 1]));
      // A failed PATCH may still have reached Storage; HEAD prevents resending accepted bytes.
      offset = await readOffset();
      onProgress?.(Math.min(99, (offset / file.size) * 100));
    }
  }
  onProgress?.(100);
}

async function uploadChatStorageObject(
  storagePath: string,
  file: File,
  onProgress?: (percentage: number) => void,
): Promise<void> {
  const uploadDirect = () => supabase.storage.from('chat-files').upload(storagePath, file, {
    contentType: file.type || 'application/octet-stream',
    cacheControl: '3600',
    upsert: false,
  });

  if (file.size > TUS_THRESHOLD_BYTES) {
    try {
      await uploadChatAttachmentResumable(storagePath, file, onProgress);
      return;
    } catch (resumableError) {
      // The app's same-origin proxy can fail the TUS handshake/Location handoff on
      // mobile browsers even though the regular authenticated Storage upload works.
      // Try the supported SDK upload before failing the message, keeping the same
      // unique object path so attachment registration can proceed normally.
      const resumableMessage = resumableError instanceof Error
        ? resumableError.message
        : String(resumableError);
      const fallback = await uploadDirect().catch((fallbackError: unknown) => {
        const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
        throw new Error(
          'آپلود قابل‌ادامه ناموفق بود: ' + resumableMessage +
          '؛ آپلود جایگزین هم ناموفق بود: ' + fallbackMessage,
        );
      });
      if (fallback.error) {
        // A final TUS PATCH may have committed the object before the client lost
        // the response. Accept it only when Storage confirms the exact byte size.
        if (/already exists|duplicate|409/i.test(fallback.error.message)) {
          const info = await supabase.storage.from('chat-files').info(storagePath);
          if (!info.error && Number(info.data?.size) === file.size) {
            onProgress?.(100);
            return;
          }
        }
        throw new Error(
          'آپلود قابل‌ادامه ناموفق بود: ' + resumableMessage +
          '؛ آپلود جایگزین هم ناموفق بود: ' + fallback.error.message,
        );
      }
      onProgress?.(100);
      return;
    }
  }

  const upload = await uploadDirect();
  if (upload.error) throw new Error(upload.error.message);
}

export async function sendFileMessage(
  conversationId: string,
  organizationId: string,
  file: File,
  messageType: 'file' | 'voice' = 'file',
  onProgress?: (percentage: number) => void,
  caption?: string,
): Promise<ChatMessage> {
  if (useD1Chat()) {
    throw new Error('ارسال فایل و پیام صوتی تا اتصال آرشیو فایل به D1 غیرفعال است؛ پیام‌های قبلی قابل مشاهده هستند.');
  }
  const clientUuid = makeClientId();
  const result = await sendChatRpc({
    p_conversation_id: conversationId,
    p_client_uuid: clientUuid,
    p_message_type: messageType,
    p_body: caption?.trim() || null,
    p_reply_to_message_id: null,
    p_forwarded_from_message_id: null,
    p_thread_root_message_id: null,
  }, { durable: false });

  const message = result.data as ChatMessage;

  const objectId = makeClientId();
  const storagePath = `${organizationId}/${conversationId}/${objectId}`;

  try {
    await uploadChatStorageObject(storagePath, file, onProgress);

    const attachment = await supabase.rpc('chat_register_attachment', {
      p_conversation_id: conversationId,
      p_message_id: message.id,
      p_storage_path: storagePath,
      p_original_name: file.name,
      p_mime_type: file.type || 'application/octet-stream',
      p_size_bytes: file.size,
      p_duration_seconds: null,
      p_waveform: null,
      p_thumbnail_path: null,
    });

    if (attachment.error) throw new Error(attachment.error.message);

    return message;
  } catch (error) {
    try {
      await supabase.storage.from('chat-files').remove([storagePath]);
    } catch {}
    try {
      await deleteForAll(message.id);
    } catch {}
    throw error;
  }
}

export type ChatHierarchyItem = {
  conversation_id: string;
  type: string;
  title: string | null;
  updated_at: string;
  last_message_id: string | null;
  last_message_body: string | null;
  last_message_created_at: string | null;
  unread_count: number;
  muted_until: string | null;
  hierarchy_kind: 'regular' | 'owner_group' | 'shipment_group';
  parent_conversation_id: string | null;
  cargo_owner_id: string | null;
  shipment_id: string | null;
  shipment_display_name: string | null;
  shipment_bl_number: string | null;
  shipment_status: string | null;
};

export async function listChatHierarchy(): Promise<ChatHierarchyItem[]> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ conversations: ChatHierarchyItem[] }>('/api/chat/v2/hierarchy');
    return result.conversations || [];
  }
  const result = await supabase.rpc('chat_hierarchy_list', { p_limit: 200 });
  return unwrap(result) as ChatHierarchyItem[];
}

export async function editChatMessage(messageId: string, body: string): Promise<ChatMessage> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ message: ChatMessage }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId), { method: 'PATCH', body: d1ChatJson({ body }) },
    );
    return result.message;
  }
  const result = await supabase.rpc('chat_edit_message', {
    p_message_id: messageId,
    p_body: body,
  });
  return unwrap(result) as ChatMessage;
}

function deriveForwardAttachmentObjectId(operationId: string, index: number): string {
  const normalized = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId)
    ? operationId.toLowerCase()
    : makeClientId();
  const hex = normalized.replace(/-/g, '');
  const suffix = ((BigInt('0x' + hex.slice(20)) + BigInt(index)) & 0xffffffffffffn)
    .toString(16)
    .padStart(12, '0');
  const id = hex.slice(0, 20) + suffix;
  return id.slice(0, 8) + '-' + id.slice(8, 12) + '-' + id.slice(12, 16) + '-' + id.slice(16, 20) + '-' + id.slice(20);
}

/**
 * Forwarded media uses the regular same-origin Storage upload endpoint rather
 * than the custom TUS handshake. The app's Worker proxies ordinary Storage
 * uploads consistently on mobile; the old resumable path could stall before
 * registering the copied attachment and leave an empty forwarded message.
 * Stable object paths make retries idempotent when a response is lost in transit.
 */
async function uploadChatForwardAttachment(storagePath: string, file: File): Promise<void> {
  const storage = supabase.storage.from('chat-files');
  const delays = [0, 700, 1600];
  let lastError = 'خطای نامشخص در ذخیره‌سازی فایل';

  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }

    try {
      const upload = await storage.upload(storagePath, file, {
        contentType: file.type || 'application/octet-stream',
        cacheControl: '3600',
        upsert: false,
      });
      if (!upload.error) return;

      lastError = upload.error.message || lastError;
      if (/already exists|duplicate|409/i.test(lastError)) {
        const info = await storage.info(storagePath);
        if (!info.error && Number(info.data?.size) === file.size) return;
      }

      // Authorization, policy, and bucket limit failures will not heal on retry.
      if (/(?:400|401|403|413)|forbidden|not authorized|permission denied|file size limit|maximum file size|not allowed/i.test(lastError)) {
        break;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (/(?:400|401|403|413)|forbidden|not authorized|permission denied|file size limit|maximum file size|not allowed/i.test(lastError)) {
        break;
      }

      // If Storage committed the object but the response was lost, verify the
      // stable path before deciding the whole forwarding operation failed.
      const info = await storage.info(storagePath).catch(() => null);
      if (info && !info.error && Number(info.data?.size) === file.size) return;
    }
  }

  throw new Error('ذخیرهٔ فایل در گفتگوی مقصد ناموفق بود: ' + lastError);
}

export async function forwardChatMessage(
  messageId: string,
  targetConversationId: string,
  operationId = makeClientId(),
): Promise<ChatMessage> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ message: ChatMessage }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/forward',
      { method: 'POST', body: d1ChatJson({ targetConversationId, clientUuid: operationId }) },
    );
    return result.message;
  }
  const sourceMessageResult = await supabase
    .from('chat_messages')
    .select('message_type')
    .eq('id', messageId)
    .is('deleted_at', null)
    .maybeSingle();
  if (sourceMessageResult.error) throw new Error(sourceMessageResult.error.message);
  if (!sourceMessageResult.data) throw new Error('پیام مبدا در دسترس نیست.');

  const sourceResult = await supabase
    .from('chat_attachments')
    .select('storage_path,original_name,mime_type,size_bytes,duration_seconds,waveform')
    .eq('message_id', messageId)
    .is('deleted_at', null);
  if (sourceResult.error) throw new Error(sourceResult.error.message);

  const sourceAttachments = sourceResult.data ?? [];
  const sourceType = sourceMessageResult.data.message_type;
  if ((sourceType === 'file' || sourceType === 'voice') && sourceAttachments.length === 0) {
    throw new Error('پیوست این پیام پیدا نشد؛ پیام بدون فایل منتقل نشد.');
  }

  let targetOrganizationId: string | null = null;
  if (sourceAttachments.length) {
    const targetResult = await supabase
      .from('chat_conversations')
      .select('organization_id')
      .eq('id', targetConversationId)
      .is('deleted_at', null)
      .maybeSingle();
    if (targetResult.error) throw new Error(targetResult.error.message);
    targetOrganizationId = targetResult.data?.organization_id ?? null;
    if (!targetOrganizationId) throw new Error('گفتگوی مقصد در دسترس نیست یا عضویت شما معتبر نیست.');
  }

  const copiedPaths: string[] = [];
  const copiedFileSizes: number[] = [];
  const clientUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId)
    ? operationId
    : makeClientId();
  let forwarded: ChatMessage | null = null;

  try {
    // Copy the binary files first. If Storage fails, no destination message is
    // created, so the recipient never sees an empty file message.
    for (let index = 0; index < sourceAttachments.length; index += 1) {
      const attachment = sourceAttachments[index];
      if (!attachment.storage_path) {
        throw new Error('مسیر فایل اصلی موجود نیست؛ پیام منتقل نشد.');
      }

      const download = await supabase.storage.from('chat-files').download(attachment.storage_path);
      if (download.error || !download.data) {
        throw new Error('دریافت فایل اصلی ناموفق بود: ' + (download.error?.message || 'فایل در دسترس نیست.'));
      }

      const objectId = deriveForwardAttachmentObjectId(clientUuid, index);
      const storagePath = targetOrganizationId + '/' + targetConversationId + '/' + objectId;
      const file = new File([download.data], attachment.original_name || 'attachment', {
        type: attachment.mime_type || 'application/octet-stream',
      });

      // Add it before upload so a response-loss failure still attempts cleanup.
      copiedPaths.push(storagePath);
      copiedFileSizes.push(file.size);
      await uploadChatForwardAttachment(storagePath, file);
    }

    const result = await supabase.rpc('chat_forward_message', {
      p_message_id: messageId,
      p_target_conversation_id: targetConversationId,
      p_client_uuid: clientUuid,
    });
    forwarded = unwrap(result) as ChatMessage;

    for (let index = 0; index < sourceAttachments.length; index += 1) {
      const attachment = sourceAttachments[index];
      const storagePath = targetOrganizationId + '/' + targetConversationId + '/' + deriveForwardAttachmentObjectId(clientUuid, index);
      const fileSize = copiedFileSizes[index] ?? attachment.size_bytes ?? 0;
      if (fileSize <= 0 || fileSize > 52_428_800) {
        throw new Error('حجم پیوست از محدوده مجاز ذخیره‌سازی خارج است.');
      }

      const existingAttachment = await supabase
        .from('chat_attachments')
        .select('id,size_bytes')
        .eq('message_id', forwarded.id)
        .eq('storage_path', storagePath)
        .is('deleted_at', null)
        .maybeSingle();
      if (existingAttachment.error) throw new Error(existingAttachment.error.message);
      if (existingAttachment.data) {
        if (Number(existingAttachment.data.size_bytes) !== fileSize) {
          throw new Error('مسیر پیوست موجود است اما اندازهٔ آن مطابقت ندارد.');
        }
        continue;
      }

      const registered = await supabase.rpc('chat_register_attachment', {
        p_conversation_id: targetConversationId,
        p_message_id: forwarded.id,
        p_storage_path: storagePath,
        p_original_name: attachment.original_name || 'attachment',
        p_mime_type: attachment.mime_type || 'application/octet-stream',
        p_size_bytes: fileSize,
        p_duration_seconds: attachment.duration_seconds ?? null,
        p_waveform: attachment.waveform ?? null,
        p_thumbnail_path: null,
      });
      if (registered.error) throw new Error('فایل کپی شد اما ثبت پیوست ناموفق بود: ' + registered.error.message);
    }

    return forwarded;
  } catch (error) {
    if (forwarded?.id) {
      try { await deleteForAll(forwarded.id); } catch {}
    }
    if (copiedPaths.length) {
      try { await supabase.storage.from('chat-files').remove(copiedPaths); } catch {}
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
}

export async function shareShipmentUpdate(
  conversationId: string,
  shipmentId: string,
  status: string,
  note?: string,
): Promise<ChatMessage> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ message: ChatMessage }>(
      '/api/chat/v2/conversations/' + encodeURIComponent(conversationId) + '/shipments/' +
      encodeURIComponent(shipmentId) + '/share-update',
      { method: 'POST', body: d1ChatJson({ status, note: note ?? null }) },
    );
    return result.message;
  }
  const result = await supabase.rpc('chat_share_shipment_update', {
    p_conversation_id: conversationId,
    p_shipment_id: shipmentId,
    p_status: status,
    p_note: note ?? null,
  });
  return unwrap(result) as ChatMessage;
}

export async function toggleChatReaction(messageId: string, emoji: string): Promise<boolean> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ active: boolean }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/reactions',
      { method: 'POST', body: d1ChatJson({ emoji }) },
    );
    return Boolean(result.active);
  }
  const result = await supabase.rpc('chat_toggle_reaction', {
    p_message_id: messageId,
    p_emoji: emoji,
  });
  return unwrap(result) as boolean;
}

export async function toggleChatPin(messageId: string): Promise<boolean> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ active: boolean }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/pin', { method: 'POST' },
    );
    return Boolean(result.active);
  }
  const result = await supabase.rpc('chat_toggle_pin', {
    p_message_id: messageId,
  });
  return unwrap(result) as boolean;
}

export async function toggleChatStar(messageId: string): Promise<boolean> {
  if (useD1Chat()) {
    const result = await d1ChatRequest<{ active: boolean }>(
      '/api/chat/v2/messages/' + encodeURIComponent(messageId) + '/star', { method: 'POST' },
    );
    return Boolean(result.active);
  }
  const result = await supabase.rpc('chat_toggle_star', {
    p_message_id: messageId,
  });
  return unwrap(result) as boolean;
}
