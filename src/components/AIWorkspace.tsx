import React, { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, FileText, Loader2, Paperclip, Send, Sparkles, X } from 'lucide-react';
import { generateWithCloudflareAi, type CloudflareAiFormField, type CloudflareAiProvider } from '../lib/cloudflareAi';

type Message = { id: string; role: 'user' | 'assistant'; text: string };
type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type SnapshotField = CloudflareAiFormField & { wasBlank: boolean };
type Review = { sourceFile: File; pageKey: string; values: Record<string, string>; fields: SnapshotField[] };

const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const isReadOnly = (control: FormControl) =>
  control instanceof HTMLSelectElement ? false : control.readOnly;

const normalize = (value: string) => value.normalize('NFKC')
  .replace(/[\u200c\u200f\u0640]/g, ' ')
  .replace(/[ي]/g, 'ی')
  .replace(/[ك]/g, 'ک')
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  .toLowerCase()
  .replace(/[_-]+/g, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const value = String(reader.result || '');
    const comma = value.indexOf(',');
    if (comma < 0) reject(new Error('خواندن محتوای فایل ناموفق بود.'));
    else resolve(value.slice(comma + 1));
  };
  reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود.'));
  reader.readAsDataURL(file);
});

const collectCurrentFormSchema = (): SnapshotField[] => {
  const root = document.querySelector<HTMLElement>('.app-shell .app-content')
    || document.querySelector<HTMLElement>('main')
    || document.body;
  const controls = Array.from(root.querySelectorAll('input,select,textarea')) as FormControl[];
  const labels = Array.from(root.querySelectorAll('label'));
  const seen = new Set<string>();
  const result: SnapshotField[] = [];
  let index = 0;

  for (const control of controls) {
    if (control.disabled || isReadOnly(control) || control.closest('[hidden],[aria-hidden="true"]')) continue;
    if (control instanceof HTMLInputElement
      && !['text', 'number', 'date', 'datetime-local', 'email', 'tel', 'url', 'search'].includes(control.type)) continue;

    const labelElement = control.id
      ? labels.find(label => label.htmlFor === control.id)
      : control.closest('label');
    const label = (labelElement?.textContent || control.getAttribute('aria-label')
      || control.getAttribute('placeholder') || control.getAttribute('data-label')
      || control.getAttribute('name') || control.id || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!label) continue;

    index += 1;
    const rawKey = control.getAttribute('data-ai-form-field') || control.getAttribute('name') || control.id || 'field_' + index;
    const baseKey = rawKey.replace(/[^A-Za-z0-9_]/g, '_').replace(/^[^A-Za-z]+/, 'field_').slice(0, 56) || 'field_' + index;
    let key = baseKey;
    let suffix = 2;
    while (seen.has(key)) key = baseKey + '_' + suffix++;
    seen.add(key);
    control.setAttribute('data-ai-form-field', key);

    const options = control instanceof HTMLSelectElement
      ? Array.from(control.options).filter(option => option.value).slice(0, 30)
        .map(option => option.textContent?.trim().slice(0, 80) || option.value)
      : [];
    result.push({ key, label, ...(options.length ? { options } : {}), wasBlank: !String(control.value || '').trim() });
    if (result.length >= 100) break;
  }
  return result;
};

const setReactControlledValue = (control: FormControl, value: string) => {
  const prototype = control instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (setter) setter.call(control, value);
  else control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
};

const applyReviewedFields = (
  values: Record<string, string>,
  selectedKeys: string[],
  isBillOfLading: boolean,
) => {
  const root = document.querySelector<HTMLElement>('.app-shell .app-content')
    || document.querySelector<HTMLElement>('main')
    || document.body;
  const controls = Array.from(root.querySelectorAll('[data-ai-form-field]')) as FormControl[];
  let applied = 0;
  let skippedBillOfLading = false;

  for (const key of selectedKeys) {
    const value = values[key];
    if (typeof value !== 'string' || !value.trim()) continue;
    const compactKey = normalize(key).replace(/\s/g, '');
    const isBillField = compactKey.includes('billoflading')
      || compactKey.includes('barnameh')
      || compactKey.includes('بارنامه');
    if (isBillField && !isBillOfLading) {
      skippedBillOfLading = true;
      continue;
    }
    const control = controls.find(item => item.getAttribute('data-ai-form-field') === key);
    if (!control || control.disabled || isReadOnly(control)) continue;

    if (control instanceof HTMLSelectElement) {
      const match = Array.from(control.options).find(option =>
        normalize(option.value) === normalize(value)
        || normalize(option.textContent || '') === normalize(value));
      if (!match) continue;
      setReactControlledValue(control, match.value);
    } else {
      setReactControlledValue(control, value.trim());
    }
    applied += 1;
  }
  return { applied, skippedBillOfLading };
};

const isExtractedObject = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.values(value).every(item => typeof item === 'string');

export const AIWorkspace: React.FC<{ pageContext?: string }> = ({ pageContext = '' }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState<CloudflareAiProvider>('cloudflare');
  const [file, setFile] = useState<File | null>(null);
  const [isBillOfLading, setIsBillOfLading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [open, messages, review, busy]);

  const addMessage = (role: Message['role'], text: string) => {
    setMessages(current => [...current.slice(-29), { id: crypto.randomUUID(), role, text }]);
  };

  const selectFile = (candidate: File | null) => {
    setError('');
    setStatus('');
    setReview(null);
    setSelected({});
    if (!candidate) {
      setFile(null);
      setIsBillOfLading(false);
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(candidate.type.toLowerCase())) {
      setFile(null);
      setIsBillOfLading(false);
      setError('فقط فایل PDF و تصویر PNG، JPEG یا WebP قابل ارسال است.');
      return;
    }
    if (candidate.size > MAX_DOCUMENT_BYTES) {
      setFile(null);
      setIsBillOfLading(false);
      setError('حداکثر حجم فایل برای ارسال به Gemini برابر ۱۲ مگابایت است.');
      return;
    }
    setFile(candidate);
    setIsBillOfLading(false);
  };

  const send = async (mode: 'chat' | 'extract') => {
    const text = query.trim();
    if (busy) return;
    if (mode === 'chat' && !text && !file) return;
    if (mode === 'extract' && !file) {
      setError('ابتدا سند PDF یا تصویر را انتخاب کنید.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus(mode === 'extract' ? 'در حال استخراج اطلاعات سند با هوش مصنوعی…' : 'در حال دریافت پاسخ هوش مصنوعی…');
    setReview(null);
    setSelected({});
    if (text) addMessage('user', text);
    else if (file) addMessage('user', mode === 'extract' ? 'استخراج اطلاعات از ' + file.name : 'تحلیل سند ' + file.name);

    try {
      const schema = mode === 'extract' ? collectCurrentFormSchema() : [];
      const data = file ? await fileToBase64(file) : undefined;
      const response = await generateWithCloudflareAi({
        provider,
        query: text || (mode === 'extract'
          ? 'فیلدهای قابل مشاهده را از سند استخراج کن. هیچ مقداری را حدس نزن.'
          : 'سند پیوست‌شده را توصیف کن.'),
        pageContext: pageContext.slice(0, 3000),
        ...(file ? { document: { data: data || '', mimeType: file.type, fileName: file.name } } : {}),
        extraction: mode === 'extract',
        shipmentExtraction: mode === 'extract' && /operations|shipment/i.test(pageContext),
        ...(schema.length ? {
          formSchema: schema.map(({ key, label, options }) => ({ key, label, options })),
        } : {}),
      });
      addMessage('assistant', response.answer);

      if (mode === 'extract' && isExtractedObject(response.data)) {
        const snapshot: Review = {
          sourceFile: file as File,
          pageKey: window.location.pathname + window.location.search,
          values: response.data,
          fields: schema,
        };
        setReview(snapshot);
        const initial: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(response.data)) {
          const field = schema.find(item => item.key === key);
          initial[key] = Boolean(value.trim()) && (!field || field.wasBlank);
        }
        setSelected(initial);
        setStatus('استخراج انجام شد. موارد پیشنهادی را بررسی و سپس جداگانه اعمال کنید؛ فرم خودکار ثبت نمی‌شود.');
      } else if (mode === 'extract') {
        setStatus('پاسخ استخراج ساختار قابل بررسی نداشت؛ هیچ فیلدی تغییر نکرد.');
      } else {
        setStatus('پاسخ بر پایه ورودی همین درخواست است؛ اطلاعات عملیاتی زنده یا سابقه گفتگو به مدل متصل نیست.');
      }
      setQuery('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ارتباط با Gemini انجام نشد.');
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!review) return;
    const activePageKey = window.location.pathname + window.location.search;
    if (review.pageKey !== activePageKey || (pageContext && review.pageKey !== pageContext)) {
      setError('صفحهٔ فعلی از زمان استخراج تغییر کرده است؛ برای جلوگیری از درج اطلاعات در فرم اشتباه، استخراج را دوباره انجام دهید.');
      return;
    }
    if (!file || file !== review.sourceFile) {
      setError('فایل منبع تغییر کرده است؛ برای اعمال پیشنهادها، همان فایل را دوباره انتخاب و استخراج کنید.');
      return;
    }
    const keys = Object.entries(selected).filter(([, checked]) => checked).map(([key]) => key);
    if (!keys.length) {
      setError('حداقل یک فیلد پیشنهادی را انتخاب کنید.');
      return;
    }
    const result = applyReviewedFields(review.values, keys, isBillOfLading);
    const extra = result.skippedBillOfLading
      ? ' فیلد بارنامه اعمال نشد؛ فقط در صورت تأیید بارنامه‌بودن سند، گزینهٔ مربوط را فعال کنید.'
      : '';
    setStatus(result.applied + ' فیلد با تأیید شما در فرم فعلی قرار گرفت.' + extra + ' هیچ فرمی خودکار ثبت یا ارسال نشد.');
    setReview(null);
  };

  return (
    <>
      {!open && (
        <button type="button" className="ai-launcher" onClick={() => setOpen(true)} aria-label="باز کردن دستیار هوشمند Customs OS">
          <Bot size={23} />
        </button>
      )}
      {open && (
        <>
          <button type="button" className="ai-backdrop" onClick={() => setOpen(false)} aria-label="بستن دستیار" />
          <section className="ai-chat-panel" dir="rtl" aria-label="دستیار هوشمند Cloudflare">
            <header className="ai-chat-header">
              <div className="ai-chat-header-main">
                <span className="ai-chat-avatar"><Bot size={20} /></span>
                <div>
                  <div className="ai-chat-title">دستیار هوشمند Customs OS</div>
                  <div className="ai-chat-subtitle">پردازش امن از طریق Cloudflare Worker</div>
                </div>
              </div>
              <div className="ai-chat-header-actions">
                <button type="button" className="ai-header-icon" onClick={() => {
                  setMessages([]); setReview(null); setError(''); setStatus('');
                }} aria-label="گفتگوی تازه"><Sparkles size={16} /></button>
                <button type="button" className="ai-header-icon" onClick={() => setOpen(false)} aria-label="بستن"><X size={17} /></button>
              </div>
            </header>
            <div className="px-3 py-2 border-b app-border">
              <label className="flex items-center gap-2 text-xs">
                <span className="app-muted shrink-0">موتور هوش مصنوعی</span>
                <select value={provider} onChange={event => setProvider(event.target.value as CloudflareAiProvider)}
                  disabled={busy} className="min-h-9 min-w-0 flex-1 rounded-lg border app-border bg-[var(--surface)] px-2 text-xs">
                  <option value="cloudflare">Cloudflare AI · Mistral Vision (سهمیه رایگان روزانه)</option>
                  <option value="grok">Grok 4.7 · xAI</option>
                  <option value="openai">OpenAI · GPT-4.1 mini</option>
                  <option value="gemini">Google Gemini · 2.5 Flash</option>
                </select>
              </label>
            </div>
            <div className="ai-chat-messages" ref={scrollRef}>
              <div className="ai-chat-column">
                {messages.length === 0 && (
                  <div className="ai-welcome">
                    <div className="ai-welcome-orb"><Sparkles size={25} /></div>
                    <h2>چطور کمکتان کنم؟</h2>
                    <p>پرسش متنی بپرسید یا یک PDF/تصویر را برای تحلیل و استخراج با تأیید دستی انتخاب کنید.</p>
                  </div>
                )}
                {messages.map(message => (
                  <div key={message.id} className={'ai-message-row ' + (message.role === 'user' ? 'is-user' : 'is-assistant')}>
                    <div className="ai-message">
                      <div className="ai-message-role">{message.role === 'user' ? 'شما' : 'دستیار'}</div>
                      <div className="whitespace-pre-wrap">{message.text}</div>
                    </div>
                  </div>
                ))}
                {busy && <div className="ai-typing"><Loader2 size={16} className="animate-spin" /><span>در حال پردازش</span></div>}
                {review && (
                  <section className="rounded-2xl border app-border bg-[var(--surface)] p-3" aria-label="بازبینی خروجی استخراج">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <strong className="text-sm">بازبینی فیلدهای استخراج‌شده</strong>
                      <span className="text-[10px] app-muted">{review.sourceFile.name}</span>
                    </div>
                    {review.pageKey !== (window.location.pathname + window.location.search) && (
                      <p className="mb-2 text-xs text-red-600">صفحه تغییر کرده است؛ این پیشنهادها برای فرم فعلی معتبر نیستند.</p>
                    )}
                    {Object.entries(review.values).filter(([, value]) => value.trim()).map(([key, value]) => (
                      <label key={key} className="flex items-start gap-2 border-b app-border py-2 text-xs">
                        <input type="checkbox" checked={Boolean(selected[key])}
                          onChange={event => setSelected(current => ({ ...current, [key]: event.target.checked }))} />
                        <span className="min-w-0 flex-1">
                          <b className="block">{review.fields.find(field => field.key === key)?.label || key}</b>
                          <span className="block break-words app-muted">{value}</span>
                        </span>
                      </label>
                    ))}
                    {Object.keys(review.values).some(key => /billoflading|bill_of_lading|بارنامه/i.test(key)) && (
                      <label className="mt-3 flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={isBillOfLading}
                          onChange={event => setIsBillOfLading(event.target.checked)} />
                        فایل انتخاب‌شده، بارنامه است و استخراج آن را تأیید می‌کنم.
                      </label>
                    )}
                    <button type="button" onClick={apply} className="mt-3 min-h-11 w-full rounded-xl bg-[var(--primary)] px-3 text-sm font-bold text-white">
                      <CheckCircle2 size={16} className="ml-1 inline" /> اعمال موارد انتخاب‌شده در فرم
                    </button>
                    <p className="mt-2 text-[10px] app-muted">اعمال فقط پس از انتخاب شما انجام می‌شود؛ هیچ دکمهٔ ثبت/ارسال فرم فراخوانی نخواهد شد.</p>
                  </section>
                )}
              </div>
            </div>
            {error && <div className="mx-3 mb-2 rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-600" role="alert">{error}</div>}
            {status && <div className="mx-3 mb-2 rounded-xl border app-border bg-[var(--surface-2)] p-2 text-xs app-muted" role="status">{status}</div>}
            <div className="ai-chat-composer-wrap">
              {file && (
                <div className="mb-2 flex items-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] p-2 text-xs">
                  <FileText size={16} />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span>{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                  <button type="button" onClick={() => selectFile(null)} aria-label="حذف فایل پیوست"><X size={15} /></button>
                </div>
              )}
              {file && (
                <label className="mb-2 flex items-center gap-2 text-[11px] app-muted">
                  <input type="checkbox" checked={isBillOfLading} onChange={event => setIsBillOfLading(event.target.checked)} />
                  این فایل بارنامه است.
                </label>
              )}
              <div className="ai-chat-composer">
                <input ref={fileInputRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden"
                  onChange={event => { selectFile(event.target.files?.[0] || null); event.currentTarget.value = ''; }} />
                <button type="button" className="ai-composer-icon" onClick={() => fileInputRef.current?.click()} disabled={busy} aria-label="پیوست PDF یا تصویر"><Paperclip size={17} /></button>
                <textarea className="ai-chat-input" rows={1} value={query} onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send('chat'); } }}
                  placeholder="پیام خود را بنویسید…" aria-label="متن پیام به دستیار" />
                {file && <button type="button" className="ai-composer-icon" disabled={busy} onClick={() => void send('extract')} aria-label="استخراج اطلاعات از سند"><FileText size={17} /></button>}
                <button type="button" className="ai-send-button" disabled={busy || (!query.trim() && !file)}
                  onClick={() => void send('chat')} aria-label="ارسال پیام">
                  {busy ? <Loader2 className="animate-spin" size={17} /> : <Send size={17} />}
                </button>
              </div>
              <div className="ai-composer-hint">
                درخواست از مسیر امن Cloudflare به موتور انتخاب‌شده ارسال می‌شود. فایل فقط برای همین درخواست پردازش می‌شود؛ در D1 یا File Manager ذخیره نمی‌شود.
              </div>
            </div>
          </section>
        </>
      )}
    </>
  );
};
