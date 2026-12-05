import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHAT_POLL_INTERVAL_MS,
  ChatApiError,
  createDirectChatConversation,
  getChatConversations,
  getChatMessages,
  getChatSession,
  getChatUsers,
  markChatConversationRead,
  sendChatTextMessage,
  type ChatConversation,
  type ChatMessage,
  type ChatUser,
} from './api';

function errorText(error: unknown): string {
  if (!(error instanceof ChatApiError)) return 'ارتباط با سرویس چت برقرار نشد. اتصال شبکه را بررسی کنید.';
  switch (error.code) {
    case 'UNAUTHORIZED':
      return 'نشست ورود معتبر نیست. دوباره وارد سامانه شوید.';
    case 'FORBIDDEN':
    case 'CHAT_CREATE_FORBIDDEN':
      return 'حساب کاربری شما اجازهٔ ایجاد گفتگو ندارد.';
    case 'CHAT_DIRECTORY_UNAVAILABLE':
      return 'فهرست کاربران فعلاً در دسترس نیست.';
    case 'CHAT_CONVERSATIONS_UNAVAILABLE':
      return 'فهرست گفتگوها دریافت نشد.';
    case 'CHAT_MESSAGES_UNAVAILABLE':
      return 'پیام‌های گفتگو دریافت نشد.';
    case 'CHAT_MEMBER_NOT_FOUND':
      return 'کاربر انتخاب‌شده فعال نیست یا در سازمان شما قرار ندارد.';
    case 'CHAT_MESSAGE_CREATE_FAILED':
    case 'CHAT_MESSAGE_CREATE_NOT_CONFIRMED':
      return 'ارسال پیام تأیید نشد. دوباره تلاش کنید.';
    case 'CHAT_NETWORK_UNAVAILABLE':
      return 'اتصال شبکه برقرار نیست.';
    default:
      return 'عملیات چت انجام نشد. کد خطا: ' + error.code;
  }
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function roleLabel(role: string): string {
  const labels: Record<string, string> = {
    owner: 'مالک',
    admin: 'مدیر',
    broker: 'کارشناس',
    accountant: 'حسابدار',
    warehouse: 'انباردار',
    client: 'صاحب کالا',
  };
  return labels[role] || 'عضو سازمان';
}

function conversationTitle(conversation: ChatConversation): string {
  if (conversation.type === 'group') return conversation.title || 'گفتگوی گروهی';
  return conversation.direct_partner_name || 'گفتگوی مستقیم';
}

export const ChatPage: React.FC = () => {
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState('');
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [creatingUserId, setCreatingUserId] = useState<string | null>(null);
  const [mobileListOpen, setMobileListOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const conversationRefreshInFlight = useRef(false);
  const messagesRefreshInFlight = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((item) => item.id === activeConversationId) || null,
    [conversations, activeConversationId],
  );

  const refreshConversations = useCallback(async () => {
    if (conversationRefreshInFlight.current) return;
    conversationRefreshInFlight.current = true;
    try {
      const next = await getChatConversations();
      setConversations(next);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      conversationRefreshInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const [session, nextUsers, nextConversations] = await Promise.all([
          getChatSession(),
          getChatUsers(),
          getChatConversations(),
        ]);
        if (!session.authenticated || !session.profile?.id) {
          throw new ChatApiError('UNAUTHORIZED', 401);
        }
        if (!mounted) return;
        setProfileId(session.profile.id);
        setProfileName(session.profile.full_name || '');
        setUsers(nextUsers);
        setConversations(nextConversations);
        setReady(true);
        setError(null);
      } catch (cause) {
        if (mounted) setError(errorText(cause));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return undefined;
    const timer = window.setInterval(() => {
      void refreshConversations();
    }, CHAT_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [ready, refreshConversations]);

  const refreshMessages = useCallback(async () => {
    if (!activeConversationId || messagesRefreshInFlight.current) return;
    messagesRefreshInFlight.current = true;
    try {
      const next = await getChatMessages(activeConversationId);
      setMessages(next);
      await markChatConversationRead(activeConversationId);
      void refreshConversations();
      setError(null);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      messagesRefreshInFlight.current = false;
    }
  }, [activeConversationId, refreshConversations]);

  useEffect(() => {
    if (!activeConversationId || !ready) {
      setMessages([]);
      return undefined;
    }
    void refreshMessages();
    const timer = window.setInterval(() => {
      void refreshMessages();
    }, CHAT_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeConversationId, ready, refreshMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const startConversation = async (user: ChatUser) => {
    setCreatingUserId(user.id);
    setError(null);
    try {
      const conversation = await createDirectChatConversation(user.id);
      await refreshConversations();
      setActiveConversationId(conversation.id);
      setMobileListOpen(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setCreatingUserId(null);
    }
  };

  const selectConversation = (conversation: ChatConversation) => {
    setActiveConversationId(conversation.id);
    setMobileListOpen(false);
    setError(null);
  };

  const submitMessage = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!activeConversationId || !text || sending) return;
    setSending(true);
    setError(null);
    try {
      const message = await sendChatTextMessage(activeConversationId, text);
      setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
      setDraft('');
      void refreshConversations();
      await markChatConversationRead(activeConversationId);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSending(false);
    }
  };

  return (
    <div dir="rtl" className="chat-standalone flex min-h-[520px] max-h-[calc(100dvh-10rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <aside className={(mobileListOpen ? 'flex' : 'hidden') + ' w-full shrink-0 flex-col border-l border-slate-200 bg-slate-50 md:flex md:w-80'}>
        <header className="chat-conversation-panel-heading flex items-center justify-between border-b border-slate-200 px-4 py-4">
          <div className="chat-conversation-panel-title min-w-0">
            <b className="block text-base font-bold text-slate-900">چت سازمانی</b>
            <span className="mt-1 block text-xs text-slate-500">{profileName ? 'واردشده به نام ' + profileName : 'پیام متنی سازمانی'}</span>
          </div>
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">متنی</span>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-800">گفتگوها</h2>
            <span className="text-xs text-slate-500">{conversations.length} گفتگو</span>
          </div>
          {loading ? (
            <p className="px-2 py-4 text-sm text-slate-500">در حال دریافت گفتگوها…</p>
          ) : conversations.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-4 text-center text-sm text-slate-500">
              هنوز گفتگویی ثبت نشده است.
            </p>
          ) : (
            <div className="chat-conversation-list space-y-2">
              {conversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => selectConversation(conversation)}
                  className={'w-full rounded-xl border p-3 text-right transition ' +
                    (activeConversationId === conversation.id
                      ? 'border-blue-300 bg-blue-50'
                      : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-blue-50/50')}
                >
                  <span className="flex items-center justify-between gap-2">
                    <b className="truncate text-sm font-semibold text-slate-900">{conversationTitle(conversation)}</b>
                    {Number(conversation.unread_count || 0) > 0 && (
                      <span className="rounded-full bg-blue-600 px-2 py-0.5 text-xs text-white">{conversation.unread_count}</span>
                    )}
                  </span>
                  <span className="mt-1 block truncate text-xs text-slate-500">
                    {conversation.last_message_body || 'هنوز پیامی ارسال نشده است.'}
                  </span>
                  <span className="mt-2 block text-[11px] text-slate-400">{dateLabel(conversation.last_message_created_at || conversation.updated_at)}</span>
                </button>
              ))}
            </div>
          )}

          <div className="mb-3 mt-6 flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-800">شروع گفتگوی جدید</h2>
            <span className="text-xs text-slate-500">{users.length} کاربر</span>
          </div>
          {users.length === 0 && !loading ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-4 text-center text-sm leading-6 text-slate-500">
              کاربر فعال دیگری در این سازمان پیدا نشد. برای گفتگوی دوطرفه، حساب کاربر دوم باید فعال باشد.
            </p>
          ) : (
            <div className="space-y-2">
              {users.map((user) => (
                <button
                  key={user.id}
                  type="button"
                  disabled={creatingUserId !== null}
                  onClick={() => void startConversation(user)}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-right transition hover:border-blue-200 hover:bg-blue-50/50 disabled:opacity-60"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-800">
                    {(user.full_name || 'ک').slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm font-semibold text-slate-900">{user.full_name}</b>
                    <span className="mt-0.5 block text-xs text-slate-500">{roleLabel(user.role)}</span>
                  </span>
                  {creatingUserId === user.id ? (
                    <span className="text-xs text-slate-400">در حال ساخت…</span>
                  ) : (
                    <span className="text-xs font-medium text-blue-700">گفتگو</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <footer className="border-t border-slate-200 px-4 py-3 text-center text-[11px] text-slate-500">
          همگام‌سازی خودکار هر ۵ ثانیه
        </footer>
      </aside>

      <section className={(mobileListOpen ? 'hidden' : 'flex') + ' min-w-0 flex-1 flex-col md:flex'} aria-label="پیام‌های گفتگو">
        {activeConversation ? (
          <>
            <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-3 py-3 md:px-5">
              <button
                type="button"
                onClick={() => setMobileListOpen(true)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 md:hidden"
                aria-label="بازگشت به فهرست گفتگوها"
              >
                بازگشت
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold text-slate-900">{conversationTitle(activeConversation)}</h2>
                <p className="mt-0.5 text-xs text-slate-500">فقط پیام متنی · به‌روزرسانی هر ۵ ثانیه</p>
              </div>
            </header>
            <div className="chat-message-area relative min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/70 px-3 py-4 md:px-6">
              {messages.length === 0 ? (
                <div className="flex h-full min-h-48 items-center justify-center text-center text-sm text-slate-500">
                  هنوز پیامی در این گفتگو وجود ندارد. اولین پیام را ارسال کنید.
                </div>
              ) : (
                messages.map((message) => {
                  const mine = message.sender_id === profileId;
                  return (
                    <div key={message.id} className={'flex ' + (mine ? 'justify-start' : 'justify-end')}>
                      <div className={'max-w-[88%] rounded-2xl px-3 py-2 shadow-sm md:max-w-[75%] ' +
                        (mine ? 'rounded-br-md bg-blue-700 text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-900')}>
                        {!mine && <div className="mb-1 text-[11px] font-semibold text-blue-700">{message.sender_name || 'عضو سازمان'}</div>}
                        <p className="whitespace-pre-wrap break-words text-sm leading-7">{message.body || 'این پیام حذف شده است.'}</p>
                        <div className={'mt-1 text-left text-[10px] ' + (mine ? 'text-blue-100' : 'text-slate-400')}>
                          {dateLabel(message.created_at)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>
            <form onSubmit={submitMessage} className="chat-composer flex shrink-0 items-end gap-2 border-t border-slate-200 bg-white p-3 md:px-5">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={2}
                maxLength={8000}
                placeholder="پیام متنی بنویسید…"
                aria-label="متن پیام"
                className="min-h-11 max-h-32 min-w-0 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                className="min-h-11 shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? 'ارسال…' : 'ارسال'}
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center bg-slate-50 px-6 text-center">
            <div className="max-w-sm">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-xl font-bold text-blue-800">چ</div>
              <h2 className="text-base font-bold text-slate-900">چت سازمانی</h2>
              <p className="mt-2 text-sm leading-7 text-slate-500">از فهرست کاربران، یک همکار را برای شروع گفتگوی متنی انتخاب کنید.</p>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="absolute bottom-4 left-4 right-4 z-10 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-md md:left-auto md:right-auto md:bottom-5">
          {error}
          <button type="button" onClick={() => setError(null)} className="mr-3 font-bold underline">بستن</button>
        </div>
      )}
    </div>
  );
};

export default ChatPage;
