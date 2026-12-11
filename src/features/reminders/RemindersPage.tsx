import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {useLocation,useNavigate,useSearchParams} from 'react-router-dom';
import {Bell,CalendarDays,CalendarClock,Check,CheckCircle2,Circle,ChevronDown,ChevronLeft,ChevronRight,Clock3,UploadCloud,MoreHorizontal,Plus,RefreshCw,Search,Trash2,Undo2,X,Users,Repeat2,ListChecks,Mic,MicOff,ExternalLink,Languages,Sparkles,Send,ArrowUpRight} from 'lucide-react';
import {buildJalaliMonthGrid,jalaliMonthKey,parseReminderDayKey,readJalaliMonth,shiftJalaliMonth,type CalendarReminderDate} from './calendarModel';
import {getIranCalendarDayInfo,hasVerifiedIranHolidayData,IRAN_CALENDAR_SOURCE_URL,IRAN_CALENDAR_SOURCE_NAME} from './iranCalendar';
import {supabase} from '../../lib/supabase';
import {usesD1OperationalModules,d1OperationalRequest,d1JsonBody} from './d1Api';
import {readOfflineQueryCache,removeQueuedRpc,rpcWithOfflineQueue,saveOfflineQueryCache,subscribeOfflineQueue,type QueuedRpc} from '../../lib/offlineQueue';
import {readDraftValue,removeDraftValue,writeDraftValue} from '../../lib/draftStorage';
import {useAuth} from '../../context/AuthContext';
import {addJalaliDays,formatJalali,formatJalaliDateTime,formatRelativeFa,groupDayLabel,JALALI_MONTHS,startOfTehranDay,toGregorian,toJalali,WEEK_DAYS,zonedJalaliToDate} from '../../lib/jalali';
import {JalaliDateTimePicker} from './JalaliDateTimePicker';
import {readReminderLanguage,reminderText,formatReminderDate,formatReminderDateTime,formatReminderRelative,reminderNumber,reminderYear,ReminderLocaleTree,type ReminderLanguage} from './reminderI18n';
import {disablePush,enablePush,listPushDevices,setNotificationPreferences,testPush} from './push';
import {nextRecurrenceDue,parseReminder,resolveAssignee,resolveLink,shipmentSearchVariants,type Reminder,type ReminderKind,type ReminderPriority,ReminderEntityType} from './reminderCore';
import {parseReminderTags,recurrenceFrequency,recurrenceRuleFor,validateReminderTitle,type ReminderRecurrenceFrequency} from './editorModel';
import {offlineReminderQueueBlocker,queuedReminderDrafts} from './offlineReminderQueue';
import {areAllVisibleReminderIdsSelected,deselectVisibleReminderIds,selectableReminderIds,selectVisibleReminderIds,toggleReminderSelection} from './selectionModel';
import {summarizeReminderBulkAction,type ReminderBulkAction} from './bulkActionModel';

type Filter='today'|'scheduled'|'overdue'|'all'|'done'|'assigned'|'undated'|'day';
type ReminderSection='home'|'open'|'search'|'today'|'scheduled'|'overdue'|'all'|'done'|'assigned'|'undated'|'lists'|'calendar'|'settings'|'list-documents'|'list-shipment'|'list-finance'|'list-other'|'day';
const REMINDER_SECTIONS:ReminderSection[]=['home','open','search','today','scheduled','overdue','all','done','assigned','undated','lists','calendar','settings','list-documents','list-shipment','list-finance','list-other','day'];
const SECTION_FILTER:Partial<Record<ReminderSection,Filter>>={home:'all',open:'all',search:'all',today:'today',scheduled:'scheduled',overdue:'overdue',all:'all',done:'done',assigned:'assigned',undated:'undated',lists:'all',calendar:'all',settings:'all','list-documents':'all','list-shipment':'all','list-finance':'all','list-other':'all',day:'day'};
const SECTION_KIND:Partial<Record<ReminderSection,ReminderKind>>={'list-documents':'document','list-shipment':'shipment','list-finance':'finance','list-other':'other'};
const SECTION_TITLE:Record<ReminderSection,string>={home:'یادآورها',open:'یادآورهای باز',search:'جست‌وجو',today:'امروز',scheduled:'آینده',overdue:'معوق',all:'همهٔ یادآورها',done:'انجام‌شده',assigned:'واگذارشده به من',undated:'بدون سررسید',lists:'فهرست‌های من',calendar:'تقویم',settings:'تنظیمات','list-documents':'اسناد','list-shipment':'محموله و پرونده','list-finance':'مالی','list-other':'سایر',day:'برنامه روزانه'};
const CATEGORY_ICON:Record<ReminderKind,typeof ListChecks>={document:CalendarClock,shipment:Users,finance:Check,other:ListChecks};
const categoryRoute=(kind:ReminderKind):ReminderSection=>kind==='document'?'list-documents':('list-'+kind) as ReminderSection;
type QueryResult={rows:Reminder[];count:number;offlineCached?:boolean;cacheUpdatedAt?:number};
type ReminderOverview={total:number;today:number;overdue:number;scheduled:number;done:number;undated:number;open:number;offlineCached?:boolean;cacheUpdatedAt?:number};
type ReminderEntitySelection={type:ReminderEntityType;id:string;label:string;caseId?:string|null;shipmentId?:string|null};
type QuickShipment={id:string;label:string;caseId:string|null;billOfLadingNo:string|null};
type LinkedShipmentSummary={display_name:string|null;bill_of_lading_no:string|null};
const entityTypeLabel:Record<ReminderEntityType,string>={shipments:'محموله',cases:'پرونده',customs_documents:'سند گمرکی',shipment_documents:'سند محموله',documents:'سند پرونده',finance_invoices:'فاکتور مالی',clients:'صاحب کالا'};
function reminderShipmentId(r:Pick<Reminder,'shipment_id'|'entity_type'|'entity_id'>):string|null{return r.shipment_id??(r.entity_type==='shipments'?r.entity_id:null);}
function reminderEntityHref(r:Reminder):string|null{
 const type=r.entity_type as ReminderEntityType|null;
 const id=r.entity_id;
 if(type&&id){
  const encoded=encodeURIComponent(id);
  if(type==='shipments')return '/operations?shipmentId='+encoded;
  if(type==='cases')return '/cases?caseId='+encoded;
  if(type==='finance_invoices')return '/finance/invoices/'+encoded;
  if(type==='clients')return '/clients?clientId='+encoded;
  if(type==='customs_documents'||type==='shipment_documents'||type==='documents')return '/documents?documentId='+encoded;
 }
 if(r.shipment_id)return '/operations?shipmentId='+encodeURIComponent(r.shipment_id);
 if(r.case_id)return '/cases?caseId='+encodeURIComponent(r.case_id);
 return null;
}
const PAGE_SIZE=8;
const kinds:Array<[ReminderKind,string]>=[['document','اسناد'],['shipment','محموله / پرونده'],['finance','مالی'],['other','سایر']];
const WEEK_DAY_SHORT_FA=['ش','ی','د','س','چ','پ','ج'] as const;
const WEEK_DAY_SHORT_EN=['Sa','Su','Mo','Tu','We','Th','Fr'] as const;
const TIMELINE_TABS=[{id:'all',label:'همه',section:'all'},{id:'today',label:'امروز',section:'today'},{id:'open',label:'باز',section:'open'},{id:'scheduled',label:'آینده',section:'scheduled'},{id:'done',label:'انجام‌شده',section:'done'}] as const;
const priorityLabel:Record<ReminderPriority,string>={low:'کم',normal:'عادی',high:'زیاد',urgent:'فوری'};
const filterLabel:Record<Filter,string>={today:'امروز',scheduled:'برنامه‌ریزی‌شده',overdue:'معوق',all:'همه',done:'انجام‌شده',assigned:'به من واگذار شده',undated:'بدون سررسید',day:'روز انتخاب‌شده'};
const todayRange=()=>{const s=startOfTehranDay();return [s,addJalaliDays(s,1)] as const;};
const emptyForm={title:'',notes:'',dueAt:new Date(Date.now()+3600000),priority:'normal' as ReminderPriority,kind:'other' as ReminderKind,allDay:false,offsets:[0],recurrence:null as string|null,visibility:'private' as 'private'|'team',tags:''};

function isOfflineReadError(error:unknown){if(typeof navigator!=='undefined'&&navigator.onLine===false)return true;const message=error instanceof Error?error.message:String(error??'');return /failed to fetch|network request failed|networkerror|load failed|connection (?:lost|reset|refused)|timed? ?out|timeout/i.test(message);}
function errorFa(error:unknown){const m=error instanceof Error?error.message:String(error??'');const lower=m.toLowerCase();const replacements:Array<[string,string]>=[['permission denied','دسترسی مجاز نیست'],['row-level security','دسترسی این یادآور مجاز نیست؛ مجوز کاربر یا سازمان باید بررسی شود'],['violates','اطلاعات ثبت‌شده معتبر نیست'],['invalid','اطلاعات واردشده معتبر نیست'],['does not exist','ساختار پایگاه داده با نسخهٔ برنامه هماهنگ نیست؛ مهاجرت‌های یادآورها باید بررسی شوند'],['schema cache','ساختار جدول یادآورها در کش API به‌روز نیست'],['failed to fetch','ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید'],['network request failed','ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید'],['jwt','نشست ورود منقضی شده است؛ دوباره وارد سامانه شوید'],['یادآور تغییر نکرد','یادآور ذخیره نشد؛ دسترسی یا وجود آن را بررسی کنید']];for(const [a,b] of replacements)if(lower.includes(a.toLowerCase()))return b;return 'بارگذاری یا ذخیرهٔ یادآورها انجام نشد؛ اتصال، دسترسی و ساختار پایگاه داده را بررسی کنید';}

type SpeechRecognitionLike={lang:string;interimResults:boolean;continuous:boolean;resultIndex:number;onresult:(event:SpeechRecognitionEventLike)=>void;onerror:(event?:{error?:string})=>void;onend:()=>void;start:()=>void;stop:()=>void};type SpeechRecognitionResultLike={0:{transcript?:string}}&ArrayLike<{transcript?:string}>;type SpeechRecognitionEventLike={resultIndex:number;results:ArrayLike<SpeechRecognitionResultLike>};
export const RemindersPage:React.FC=()=>{
 const {profile,user}=useAuth();const qc=useQueryClient();const location=useLocation();const navigate=useNavigate();const [params,setParams]=useSearchParams();
 const pathParts=location.pathname.split('/').filter(Boolean);const pathToken=pathParts[0]==='reminders'?(pathParts[1]??'home'):(pathParts[0]??'home');
 const legacyView=pathToken==='home'?params.get('view'):null;const routeToken=pathToken==='share'?'all':(legacyView&&(['today','scheduled','overdue','all','done','assigned','undated'] as string[]).includes(legacyView)?legacyView:pathToken==='home'?'open':pathToken);
 const currentSection:ReminderSection=(REMINDER_SECTIONS as string[]).includes(routeToken)?routeToken as ReminderSection:'all';
 const isHome=currentSection==='open',isSearchPage=currentSection==='search',isListsPage=currentSection==='lists',isCalendarPage=currentSection==='calendar',isSettingsPage=currentSection==='settings',isTimelinePage=!isListsPage&&!isCalendarPage&&!isSettingsPage;
 const deepLinkId=params.get('reminder')??(!params.get('act')?params.get('rid'):null);const dayKey=params.get('day');const calendarMonth=readJalaliMonth(params.get('month'));const [filter,setFilter]=useState<Filter>(SECTION_FILTER[currentSection]??'all');const [kind,setKind]=useState<ReminderKind|null>(SECTION_KIND[currentSection]??null);const [search,setSearch]=useState('');const searchInputRef=useRef<HTMLInputElement|null>(null);const [searchPanelVisible,setSearchPanelVisible]=useState(isSearchPage);const [page,setPage]=useState(0);const [composer,setComposer]=useState('');const [selected,setSelected]=useState<string[]>([]);const [selectionMode,setSelectionMode]=useState(false);const [deepLinkedReminder,setDeepLinkedReminder]=useState<Reminder|null>(null);const [deepLinkTargetPath,setDeepLinkTargetPath]=useState<string|null>(null);const [bulkAction,setBulkAction]=useState<ReminderBulkAction|null>(null);const [editor,setEditor]=useState<Reminder|null>(null);const [showPicker,setShowPicker]=useState(false);const [toast,setToast]=useState<{text:string;undo?:()=>void}|null>(null);const [pushOpen,setPushOpen]=useState(false);const [pushDevices,setPushDevices]=useState<Array<{id:string;platform:string|null;user_agent:string|null;last_seen_at:string;is_active:boolean;failure_count:number}>>([]);const [pushBusy,setPushBusy]=useState(false);const [offlineQueue,setOfflineQueue]=useState<QueuedRpc[]>([]);const [online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine);const previousQueueRef=useRef<QueuedRpc[]>([]);
 const pushAllowed=profile?.role!=='client';
 const [recording,setRecording]=useState(false);const speechRecognitionRef=useRef<SpeechRecognitionLike|null>(null);
const speechRestartTimerRef=useRef<number|null>(null);const speechShouldContinueRef=useRef(false);const speechBaseTextRef=useRef('');const speechCapturedSegmentsRef=useRef<string[]>([]);const speechSessionTextRef=useRef('');const [composerOpen,setComposerOpen]=useState(false);const [expandedReminderId,setExpandedReminderId]=useState<string|null>(null);const [speechMessage,setSpeechMessage]=useState('');const [selectedCalendarDay,setSelectedCalendarDay]=useState(()=>{const today=toJalali(new Date());return `${today.year}-${String(today.month).padStart(2,'0')}-${String(today.day).padStart(2,'0')}`;});const [calendarDayPopupOpen,setCalendarDayPopupOpen]=useState(false);
// iOS Safari keeps the layout viewport taller than the visible area when the
 // software keyboard opens. Keep the quick-create sheet inside visualViewport
 // so its text field and submit action remain reachable without scrolling the page.
 useEffect(()=>{
  if(!composerOpen)return;
  const mobileQuery=typeof window.matchMedia==='function'?window.matchMedia('(max-width: 1023px), (pointer: coarse)'):{matches:false};
  if(!mobileQuery.matches)return;
  const viewport=window.visualViewport;
  const root=document.documentElement;
  let frame=0;
  const syncVisibleViewport=()=>{
   const visibleHeight=Math.max(1,Math.round(viewport?.height??window.innerHeight));
   const visibleTop=Math.max(0,Math.round(viewport?.offsetTop??0));
   const visibleBottomInset=Math.max(0,Math.round(window.innerHeight-(visibleTop+visibleHeight)));
   root.style.setProperty('--reminder-visual-height',visibleHeight+'px');
   root.style.setProperty('--reminder-visual-top',visibleTop+'px');
   root.style.setProperty('--reminder-visual-bottom-inset',visibleBottomInset+'px');
  };
  const scheduleSync=()=>{
   if(frame)window.cancelAnimationFrame(frame);
   frame=window.requestAnimationFrame(syncVisibleViewport);
  };
  syncVisibleViewport();
  viewport?.addEventListener('resize',scheduleSync);
  viewport?.addEventListener('scroll',scheduleSync);
  window.addEventListener('resize',scheduleSync,{passive:true});
  window.addEventListener('orientationchange',scheduleSync,{passive:true});
  return()=>{
   viewport?.removeEventListener('resize',scheduleSync);
   viewport?.removeEventListener('scroll',scheduleSync);
   window.removeEventListener('resize',scheduleSync);
   window.removeEventListener('orientationchange',scheduleSync);
   if(frame)window.cancelAnimationFrame(frame);
   root.style.removeProperty('--reminder-visual-height');
   root.style.removeProperty('--reminder-visual-top');
   root.style.removeProperty('--reminder-visual-bottom-inset');
  };
 },[composerOpen]);
 useEffect(()=>{const unsubscribe=subscribeOfflineQueue(setOfflineQueue);return()=>{unsubscribe();};},[]);
 useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
 useEffect(()=>()=>{speechShouldContinueRef.current=false;if(speechRestartTimerRef.current!==null)window.clearTimeout(speechRestartTimerRef.current);const activeRecognition=speechRecognitionRef.current;speechRecognitionRef.current=null;try{activeRecognition?.stop();}catch{}},[]);
 const [menuId,setMenuId]=useState<string|null>(null);const [menuPosition,setMenuPosition]=useState<{top:number;left:number;width:number}|null>(null);
 const [language,setLanguage]=useState<ReminderLanguage>(()=>readReminderLanguage());const [quickDueAt,setQuickDueAt]=useState<Date|null>(null);const [quickAllDay,setQuickAllDay]=useState(true);const [quickDateSource,setQuickDateSource]=useState<'manual'|'inferred'|null>(null);const [showQuickPicker,setShowQuickPicker]=useState(false);const [quickShipment,setQuickShipment]=useState<QuickShipment|null>(null);const [quickShipmentSearch,setQuickShipmentSearch]=useState('');const [quickShipmentResults,setQuickShipmentResults]=useState<QuickShipment[]>([]);const [quickShipmentBusy,setQuickShipmentBusy]=useState(false);const [quickShipmentError,setQuickShipmentError]=useState('');const quickShipmentSearchSeq=useRef(0);
 const t=(value:string)=>reminderText(value,language);
 const composerDraftKey=user?.id&&profile?.organization_id
  ?('customs-os-reminder-composer-v2:'+encodeURIComponent(user.id)+':'+encodeURIComponent(profile.organization_id))
  :null;
 const [draftLoadedKey,setDraftLoadedKey]=useState<string|null>(null);

 useEffect(()=>{
  let cancelled=false;
  if(!composerDraftKey){
   setComposer('');setQuickDueAt(null);setQuickAllDay(true);setQuickDateSource(null);
   setQuickShipment(null);setQuickShipmentSearch('');setQuickShipmentResults([]);
   setComposerOpen(false);setDraftLoadedKey(null);
   return ()=>{cancelled=true;};
  }

  setDraftLoadedKey(null);
  const restore=async()=>{
   let saved:{text?:unknown;dueAt?:unknown;allDay?:unknown;dateSource?:unknown;shipment?:unknown}|null=null;
   // Migrate the previous tab-only draft into the durable user+organization store.
   try{
    const legacyRaw=sessionStorage.getItem('customs-os-reminder-composer-v1:'+user?.id+':'+profile?.organization_id);
    if(legacyRaw){
     const legacy=JSON.parse(legacyRaw) as typeof saved;
     if(legacy&&typeof legacy==='object'){
      saved=legacy;
      // Remove the tab-only copy only after the durable key accepts it, otherwise
      // a stale sessionStorage value could overwrite a newer reminder draft later.
      if(await writeDraftValue(composerDraftKey,saved)){
       try{sessionStorage.removeItem('customs-os-reminder-composer-v1:'+user?.id+':'+profile?.organization_id);}catch{}
      }
     }
    }
   }catch(error){console.warn('[Reminders] legacy draft migration failed:',error);}
   if(!saved){
    try{
     const durable=await readDraftValue(composerDraftKey);
     if(durable&&typeof durable==='object')saved=durable as typeof saved;
    }catch(error){console.warn('[Reminders] durable draft restore failed:',error);}
   }
   if(cancelled)return;
   const text=typeof saved?.text==='string'?saved.text:'';
   const dueAt=typeof saved?.dueAt==='string'&&Number.isFinite(new Date(saved.dueAt).getTime())?new Date(saved.dueAt):null;
   const rawShipment=saved?.shipment as {id?:unknown;label?:unknown;caseId?:unknown;billOfLadingNo?:unknown}|null;
   const restoredShipment=rawShipment&&typeof rawShipment.id==='string'&&typeof rawShipment.label==='string'
    ?{id:rawShipment.id,label:rawShipment.label,caseId:typeof rawShipment.caseId==='string'?rawShipment.caseId:null,billOfLadingNo:typeof rawShipment.billOfLadingNo==='string'?rawShipment.billOfLadingNo:null}
    :null;
   setComposer(text);setQuickDueAt(dueAt);setQuickAllDay(dueAt?saved?.allDay===true:true);
   setQuickShipment(restoredShipment);setQuickShipmentSearch('');setQuickShipmentResults([]);
   setQuickDateSource(saved?.dateSource==='manual'||saved?.dateSource==='inferred'?saved.dateSource:null);
   setComposerOpen(Boolean(text.trim()||restoredShipment||dueAt));
   setDraftLoadedKey(composerDraftKey);
  };
  void restore();
  return ()=>{cancelled=true;};
 },[composerDraftKey,user?.id,profile?.organization_id]);

 useEffect(()=>{
  if(!composerDraftKey||draftLoadedKey!==composerDraftKey)return;
  const persistNow=()=>{
   if(!composerDraftKey||draftLoadedKey!==composerDraftKey)return;
   const hasDraft=Boolean(composer.trim()||quickDueAt||quickAllDay||quickShipment);
   if(!hasDraft){
    void removeDraftValue(composerDraftKey).catch(error=>console.warn('[Reminders] draft cleanup failed:',error));
    try{sessionStorage.removeItem('customs-os-reminder-composer-v1:'+user?.id+':'+profile?.organization_id);}catch{}
    return;
   }
   const draft={text:composer,dueAt:quickDueAt?.toISOString()??null,allDay:quickAllDay,dateSource:quickDateSource,shipment:quickShipment,savedAt:Date.now()};
   void writeDraftValue(composerDraftKey,draft).then(saved=>{
    if(!saved)console.warn('[Reminders] browser storage did not accept the durable draft.');
   }).catch(error=>console.warn('[Reminders] draft could not be persisted:',error));
  };
  const persistWhenHidden=()=>{if(document.visibilityState==='hidden')persistNow();};
  // iOS may suspend the page before the debounce timer expires.
  window.addEventListener('pagehide',persistNow);
  document.addEventListener('visibilitychange',persistWhenHidden);
  const timer=window.setTimeout(persistNow,250);
  return()=>{
   window.removeEventListener('pagehide',persistNow);
   document.removeEventListener('visibilitychange',persistWhenHidden);
   window.clearTimeout(timer);
  };
 },[composerDraftKey,draftLoadedKey,composer,quickDueAt,quickAllDay,quickDateSource,quickShipment,user?.id,profile?.organization_id]);
  const goToSection=(section:ReminderSection)=>{setPage(0);navigate(section==='home'?'/reminders':('/reminders/'+section));};
  const goToDay=(key:string)=>{setPage(0);navigate('/reminders/day?day='+encodeURIComponent(key));};
  useEffect(()=>{setFilter(SECTION_FILTER[currentSection]??'all');setKind(SECTION_KIND[currentSection]??null);setPage(0);setSelected([]);setSelectionMode(false);},[currentSection]);
 useEffect(()=>{setSelected([]);},[filter,kind,search,page]);
  useEffect(()=>{if(isSearchPage){setSearchPanelVisible(true);const frame=window.requestAnimationFrame(()=>{searchInputRef.current?.focus();});return()=>window.cancelAnimationFrame(frame);}searchInputRef.current?.blur();const timer=window.setTimeout(()=>setSearchPanelVisible(false),220);return()=>window.clearTimeout(timer);},[isSearchPage]);
 const preview=useMemo(()=>composer.trim()?parseReminder(composer):null,[composer]);
 useEffect(()=>{const root=document.documentElement,oldDir=root.dir,oldLang=root.lang;root.dir=language==='fa'?'rtl':'ltr';root.lang=language;try{localStorage.setItem('customs-reminders-language-v1',language);}catch{}return()=>{root.dir=oldDir;root.lang=oldLang;}},[language]);
 

 useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey)return;const target=e.target as HTMLElement|null;const typing=Boolean(target?.isContentEditable||target?.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]'));if(e.key==='Escape'){if(showQuickPicker){setShowQuickPicker(false);return;}if(showPicker){setShowPicker(false);return;}if(composerOpen){setComposerOpen(false);return;}if(isSearchPage){setSearch('');navigate('/reminders');return;}}if(typing)return;if(e.key==='/'){e.preventDefault();navigate('/reminders/search');return;}if(e.key.toLowerCase()==='n'){e.preventDefault();setComposerOpen(true);window.setTimeout(()=>document.getElementById('reminder-quick-input')?.focus(),100);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[composerOpen,isSearchPage,navigate,showPicker,showQuickPicker]);
 useEffect(()=>{if(params.get('new')==='1'){setComposerOpen(true);window.setTimeout(()=>document.getElementById('reminder-quick-input')?.focus(),100);setParams({}, {replace:true});}},[params,setParams]);
 useEffect(()=>{const rid=params.get('rid'),act=params.get('act');if(!rid||!act)return;setParams(p=>{p.delete('rid');p.delete('act');return p},{replace:true});if(!user)return;const run=async()=>{const patch:Partial<Reminder>|null=act==='done'?{status:'done',completed_at:new Date().toISOString(),completed_by:user.id}:act==='snooze10'?{snoozed_until:new Date(Date.now()+600000).toISOString(),snooze_count:1}:act==='tomorrow9'?{snoozed_until:(()=>{const j=toJalali(addJalaliDays(new Date(),1));return zonedJalaliToDate(j.year,j.month,j.day,9,0).toISOString()})(),snooze_count:1}:null;if(!patch)return;const {data,error}=await supabase.from('operational_reminders').update(patch).eq('id',rid).select('id').maybeSingle();if(error||!data){setToast({text:error?errorFa(error):'یادآور پیدا نشد یا مجوز تغییر آن وجود ندارد.'});return;}await qc.invalidateQueries({queryKey:['reminders']});await qc.invalidateQueries({queryKey:['reminder-overview']});};void run().catch(error=>setToast({text:errorFa(error)}));},[params,qc,setParams,user]);

 const reminderCacheDay=(()=>{const j=toJalali(new Date());return j.year+'-'+String(j.month).padStart(2,'0')+'-'+String(j.day).padStart(2,'0');})();
 const reminderCacheScope=JSON.stringify(['reminders',currentSection,filter,kind,search,page,user?.id,profile?.organization_id,dayKey,reminderCacheDay]);
 const query=useQuery<QueryResult>({
  queryKey:['reminders',currentSection,filter,kind,search,page,user?.id,profile?.organization_id,dayKey,reminderCacheDay],
  queryFn:async()=>{
   if(!profile?.organization_id)return{rows:[],count:0};
   try{
    if(usesD1OperationalModules()){
     const params=new URLSearchParams({filter:isHome?'open':filter,limit:String(isHome?1000:PAGE_SIZE),offset:String(isHome?0:page*PAGE_SIZE),now:new Date().toISOString()});
     if(kind)params.set('kind',kind);
     if(search.trim())params.set('search',search.trim());
     if(filter==='today'){const[r1,r2]=todayRange();params.set('dayStart',r1.toISOString());params.set('dayEnd',r2.toISOString());}
     if(filter==='day'){const selectedDay=parseReminderDayKey(dayKey);if(!selectedDay)return{rows:[],count:0};params.set('dayStart',selectedDay.toISOString());params.set('dayEnd',addJalaliDays(selectedDay,1).toISOString());}
     const payload=await d1OperationalRequest<{rows?:Reminder[];count?:number}>('/api/reminders?'+params.toString());
     const result:QueryResult={rows:payload.rows??[],count:payload.count??0,offlineCached:false};
     await saveOfflineQueryCache(reminderCacheScope,user?.id,profile.organization_id,result).catch(()=>false);
     return result;
    }
    let q=supabase.from('operational_reminders').select('*',{count:'exact'}).order('due_at',{ascending:true,nullsFirst:false});
    q=q.eq('organization_id',profile.organization_id);q=q.is('deleted_at',null);
    if(isHome){q=q.eq('status','open').limit(1000);}
    else {
     q=q.range(page*PAGE_SIZE,page*PAGE_SIZE+PAGE_SIZE-1);
     if(filter==='today'){const[r1,r2]=todayRange();q=q.gte('due_at',r1.toISOString()).lt('due_at',r2.toISOString()).eq('status','open');}
     if(filter==='scheduled')q=q.eq('status','open').gte('due_at',new Date().toISOString());
     if(filter==='overdue')q=q.eq('status','open').lt('due_at',new Date().toISOString());
     if(filter==='done')q=q.eq('status','done');
     if(filter==='assigned')q=q.eq('assignee_id',user?.id??'00000000-0000-0000-0000-000000000000').eq('status','open');
     if(filter==='undated')q=q.is('due_at',null).eq('status','open');
     if(filter==='day'){const selectedDay=parseReminderDayKey(dayKey);if(!selectedDay)return{rows:[],count:0};const nextDay=addJalaliDays(selectedDay,1);q=q.gte('due_at',selectedDay.toISOString()).lt('due_at',nextDay.toISOString()).eq('status','open');}
     if(kind)q=q.eq('kind',kind);
     if(search.trim()){const s=search.trim().replace(/[,()]/g,' ');q=q.or('title.ilike.%'+s+'%,description.ilike.%'+s+'%,notes.ilike.%'+s+'%');}
    }
    const {data,error,count}=await q;if(error)throw error;
    const result:QueryResult={rows:(data??[]) as Reminder[],count:count??0,offlineCached:false};
    await saveOfflineQueryCache(reminderCacheScope,user?.id,profile.organization_id,result).catch(()=>false);
    return result;
   }catch(error){
    if(isOfflineReadError(error)){
     const cached=await readOfflineQueryCache<QueryResult>(reminderCacheScope,user?.id,profile.organization_id).catch(()=>null);
     if(cached)return{...cached.payload,offlineCached:true,cacheUpdatedAt:cached.updatedAt};
    }
    throw error;
   }
  },enabled:Boolean(profile?.organization_id),staleTime:15000,placeholderData:(old)=>old
 });
 const statsCacheScope=JSON.stringify(['reminder-overview',profile?.organization_id,user?.id,reminderCacheDay]);
 const statsQuery=useQuery<ReminderOverview>({
  queryKey:['reminder-overview',profile?.organization_id,user?.id,reminderCacheDay],
  enabled:Boolean(profile?.organization_id),staleTime:0,
  queryFn:async()=>{
   const empty:ReminderOverview={total:0,today:0,overdue:0,scheduled:0,done:0,undated:0,open:0};
   if(!profile?.organization_id)return empty;
   try{
    const [start,end]=todayRange(),now=new Date().toISOString();
    if(usesD1OperationalModules()){
     const params=new URLSearchParams({dayStart:start.toISOString(),dayEnd:end.toISOString(),now});
     const payload=await d1OperationalRequest<{overview?:Record<string,number|null>}>('/api/reminders/overview?'+params.toString());
     const counts=payload.overview??{};
     const result:ReminderOverview={
      total:Number(counts.total??0),today:Number(counts.today_count??0),overdue:Number(counts.overdue_count??0),
      scheduled:Number(counts.scheduled_count??0),done:Number(counts.done_count??0),
      undated:Number(counts.undated_count??0),open:Number(counts.open_count??0),offlineCached:false
     };
     await saveOfflineQueryCache(statsCacheScope,user?.id,profile.organization_id,result).catch(()=>false);
     return result;
    }
    const base=()=>supabase.from('operational_reminders').select('id',{count:'exact',head:true}).eq('organization_id',profile.organization_id).is('deleted_at',null);
    const results=await Promise.all([base(),base().eq('status','open').gte('due_at',start.toISOString()).lt('due_at',end.toISOString()),base().eq('status','open').lt('due_at',now),base().eq('status','open').gte('due_at',now),base().eq('status','done'),base().eq('status','open').is('due_at',null),base().eq('status','open')]);
    const failed=results.find(result=>result.error);if(failed?.error)throw failed.error;
    const result:ReminderOverview={total:results[0].count??0,today:results[1].count??0,overdue:results[2].count??0,scheduled:results[3].count??0,done:results[4].count??0,undated:results[5].count??0,open:results[6].count??0,offlineCached:false};
    await saveOfflineQueryCache(statsCacheScope,user?.id,profile.organization_id,result).catch(()=>false);
    return result;
   }catch(error){
    if(isOfflineReadError(error)){const cached=await readOfflineQueryCache<ReminderOverview>(statsCacheScope,user?.id,profile.organization_id).catch(()=>null);if(cached)return{...cached.payload,offlineCached:true,cacheUpdatedAt:cached.updatedAt};}
    throw error;
   }
  }
 });
 const notificationReminderQuery=useQuery<Reminder|null>({queryKey:['reminder-deep-link',profile?.organization_id,deepLinkId],enabled:Boolean(profile?.organization_id&&deepLinkId),staleTime:0,queryFn:async()=>{if(!profile?.organization_id||!deepLinkId)return null;if(usesD1OperationalModules()){const payload=await d1OperationalRequest<{reminder?:Reminder|null}>('/api/reminders/'+encodeURIComponent(deepLinkId));return(payload.reminder??null) as Reminder|null;}const {data,error}=await supabase.from('operational_reminders').select('*').eq('id',deepLinkId).eq('organization_id',profile.organization_id).is('deleted_at',null).maybeSingle();if(error)throw error;return(data??null) as Reminder|null;}});
  useEffect(()=>{if(!deepLinkId||notificationReminderQuery.isPending)return;const clearParams=()=>setParams(current=>{current.delete('reminder');current.delete('rid');return current;},{replace:true});if(notificationReminderQuery.isError){setToast({text:errorFa(notificationReminderQuery.error)});clearParams();return;}const linked=notificationReminderQuery.data;if(!linked){setToast({text:'یادآور پیدا نشد یا دسترسی نمایش آن وجود ندارد.'});clearParams();return;}const [todayStart,tomorrowStart]=todayRange();let target:ReminderSection='all';if(linked.status==='done')target='done';else if(linked.status==='open'){if(!linked.due_at)target='open';else{const due=new Date(linked.due_at),dueMs=due.getTime();target=linked.all_day&&due>=todayStart&&due<tomorrowStart?'today':dueMs<Date.now()?'overdue':due>=todayStart&&due<tomorrowStart?'today':'scheduled';}}const targetPath='/reminders/'+target;setDeepLinkedReminder(linked);setDeepLinkTargetPath(targetPath);setExpandedReminderId(linked.id);if(location.pathname!==targetPath)navigate(targetPath,{replace:true});clearParams();},[deepLinkId,notificationReminderQuery.data,notificationReminderQuery.error,notificationReminderQuery.isError,notificationReminderQuery.isPending,location.pathname,navigate,setParams]);
  const queuedDrafts=useMemo(()=>queuedReminderDrafts(offlineQueue,user?.id??null,profile?.organization_id??null),[offlineQueue,user?.id,profile?.organization_id]);
 const queuedClientUuids=useMemo(()=>new Set(queuedDrafts.map(x=>x.reminder.client_uuid).filter((x):x is string=>Boolean(x))),[queuedDrafts]);
 const reminders=useMemo(()=>{const rows=(query.data?.rows??[]).filter(r=>!(r.id.startsWith('local-')&&r.client_uuid&&queuedClientUuids.has(r.client_uuid)));if(deepLinkedReminder&&location.pathname===deepLinkTargetPath&&!rows.some(r=>r.id===deepLinkedReminder.id))rows.push(deepLinkedReminder);return rows;},[query.data?.rows,queuedClientUuids,deepLinkedReminder,location.pathname,deepLinkTargetPath]);
 const linkedShipmentIds=useMemo(()=>Array.from(new Set(reminders.map(reminderShipmentId).filter((id):id is string=>Boolean(id)))),[reminders]);
 const shipmentLabelsQuery=useQuery<Record<string,LinkedShipmentSummary>>({queryKey:['reminder-shipment-labels',profile?.organization_id,linkedShipmentIds.join(',')],enabled:Boolean(profile?.organization_id&&linkedShipmentIds.length),staleTime:60_000,queryFn:async()=>{if(!profile?.organization_id||!linkedShipmentIds.length)return{};if(usesD1OperationalModules()){const params=new URLSearchParams({ids:linkedShipmentIds.slice(0,100).join(',')});const payload=await d1OperationalRequest<{items?:Array<{id:string;display_name:string|null;bill_of_lading_no:string|null}>}>('/api/shipments/labels?'+params.toString());return(payload.items??[]).reduce<Record<string,LinkedShipmentSummary>>((acc,row)=>{acc[row.id]={display_name:row.display_name,bill_of_lading_no:row.bill_of_lading_no};return acc;},{});}const chunks=Array.from({length:Math.ceil(linkedShipmentIds.length/100)},(_,index)=>linkedShipmentIds.slice(index*100,(index+1)*100));const results=await Promise.all(chunks.map(ids=>supabase.from('shipments').select('id,display_name,bill_of_lading_no').eq('organization_id',profile.organization_id).in('id',ids)));const failed=results.find(result=>result.error);if(failed?.error)throw failed.error;return results.flatMap(result=>result.data??[]).reduce<Record<string,LinkedShipmentSummary>>((acc,row)=>{const item=row as {id:string;display_name:string|null;bill_of_lading_no:string|null};acc[item.id]={display_name:item.display_name,bill_of_lading_no:item.bill_of_lading_no};return acc;},{});}});
 const shipmentLabels=shipmentLabelsQuery.data??{};
 const shipmentDisplayName=(id:string)=>shipmentLabels[id]?.display_name?.trim()||shipmentLabels[id]?.bill_of_lading_no?.trim()||'محموله پیوندشده';
  const [homeTodayStart,homeTomorrowStart]=todayRange();const homeNowMs=Date.now();
  const homeOpenReminders=reminders.filter(r=>r.status==='open').sort((a,b)=>{
   const bucket=(r:Reminder)=>{if(!r.due_at)return 3;const time=new Date(r.due_at).getTime();if(!Number.isFinite(time))return 3;if(r.all_day?time<homeTodayStart.getTime():time<homeNowMs)return 0;if(time<homeTomorrowStart.getTime())return 1;return 2;};
   const aBucket=bucket(a),bBucket=bucket(b);if(aBucket!==bBucket)return aBucket-bBucket;
   const priority:Record<ReminderPriority,number>={urgent:0,high:1,normal:2,low:3};if(priority[a.priority]!==priority[b.priority])return priority[a.priority]-priority[b.priority];
   const aTime=a.due_at?new Date(a.due_at).getTime():Number.POSITIVE_INFINITY;const bTime=b.due_at?new Date(b.due_at).getTime():Number.POSITIVE_INFINITY;return aTime-bTime;
  });
 const visibleSelectableIds=useMemo(()=>selectableReminderIds(reminders),[reminders]);
 const selectedReminders=useMemo(()=>reminders.filter(r=>selected.includes(r.id)&&!r.id.startsWith('local-')),[reminders,selected]);
 const allVisibleSelected=areAllVisibleReminderIdsSelected(selected,visibleSelectableIds);
 useEffect(()=>{const previous=previousQueueRef.current;const currentIds=new Set(offlineQueue.map(x=>x.id));const completed=previous.filter(x=>x.functionName==='create_operational_reminder'&&!currentIds.has(x.id));if(completed.length){const syncedUuids=new Set(completed.map(x=>{const args=x.args as {p_payload?:{client_uuid?:unknown}};const id=args.p_payload?.client_uuid;return typeof id==='string'?id:null;}).filter((x):x is string=>Boolean(x)));if(syncedUuids.size){qc.setQueriesData<QueryResult>({queryKey:['reminders']},old=>old?{...old,rows:old.rows.filter(r=>!(r.id.startsWith('local-')&&r.client_uuid&&syncedUuids.has(r.client_uuid)))}:old);void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});}}previousQueueRef.current=offlineQueue;},[offlineQueue,qc]);
 const upsertVisible=(fn:(rows:Reminder[])=>Reminder[])=>{qc.setQueriesData<QueryResult>({queryKey:['reminders']},old=>old?{...old,rows:fn(old.rows)}:old);};
 const create=useMutation({
  mutationFn:async({parsed,clientUuid,allDay,shipment}:{parsed:ReturnType<typeof parseReminder>;clientUuid:string;allDay:boolean;shipment:QuickShipment|null})=>{
   const payload={title:parsed.title,due_at:parsed.dueAt?.toISOString()??null,priority:parsed.priority,kind:parsed.kind,recurrence_rule:parsed.recurrenceRule,alarm_offsets_min:parsed.alarmOffsets,visibility:'private',all_day:parsed.dueAt?allDay:false,timezone:'Asia/Tehran',client_uuid:clientUuid,shipment_id:shipment?.id??null,case_id:shipment?.caseId??null,entity_type:shipment?'shipments':null,entity_id:shipment?.id??null};
   if(usesD1OperationalModules()){
    if(!navigator.onLine)throw new Error('برای ثبت یادآور در حالت آفلاین، صف محلی D1 هنوز فعال نشده است. اتصال را برقرار کنید و دوباره تلاش کنید.');
    let link:Record<string,unknown>={};
    if(parsed.linkQuery){
     const lookup=await d1OperationalRequest<{items?:Array<{type:string;id:string;caseId:string|null;shipmentId:string|null}>}>('/api/reminders/search-entities?q='+encodeURIComponent(parsed.linkQuery));
     const candidates=lookup.items??[];
     const chosen=candidates.find(item=>parsed.kind==='shipment'?item.type==='shipments':parsed.kind==='finance'?item.type==='finance_invoices':item.type==='cases'||item.type.includes('documents'))??candidates[0];
     if(!chosen)throw new Error('مورد مرتبط با یادآور پیدا نشد.');
     link={entity_type:chosen.type,entity_id:chosen.id,case_id:chosen.caseId,shipment_id:chosen.shipmentId};
    }
    let assigneeId:string|null=null;
    if(parsed.assigneeName){
     const people=await d1OperationalRequest<{people?:Array<{id:string;full_name:string|null}>}>('/api/reminders/assignees?q='+encodeURIComponent(parsed.assigneeName));
     const person=(people.people??[]).find(item=>item.full_name?.trim()===parsed.assigneeName.trim())??(people.people??[])[0];
     if(!person)throw new Error('مسئول انتخاب‌شده در فهرست کاربران فعال نیست.');
     assigneeId=person.id;
    }
    const saved=await d1OperationalRequest<{reminder:Reminder}>('/api/reminders',{method:'POST',body:d1JsonBody({...payload,...link,assignee_id:assigneeId})});
    return {data:saved.reminder,error:null,queued:false};
   }
   if(!navigator.onLine){const blocker=offlineReminderQueueBlocker(true,parsed.linkQuery,parsed.assigneeName);if(blocker)throw new Error(blocker);}
   const result=await rpcWithOfflineQueue('create_operational_reminder',{p_payload:payload}) as {data:Reminder|null;error:{message:string}|null;queued?:boolean;queueId?:string};
   if(result.error)throw new Error(result.error.message);
   if(result.queued){const blocker=offlineReminderQueueBlocker(true,parsed.linkQuery,parsed.assigneeName);if(blocker){if(result.queueId)await removeQueuedRpc(result.queueId);throw new Error(blocker);}}
   if(result.data){const link=await resolveLink(parsed.linkQuery,parsed.kind).catch(()=>null);const assignee=await resolveAssignee(parsed.assigneeName).catch(()=>null);if(link||assignee){const {data:linked,error:linkError}=await supabase.from('operational_reminders').update({...link,...(assignee?{assignee_id:assignee}: {})}).eq('id',result.data.id).select('id').maybeSingle();if(linkError)throw linkError;if(!linked)throw new Error('پیوند محموله یا مسئول ذخیره نشد.');}}
   return result;
  },
  onMutate:async({parsed,clientUuid,allDay,shipment})=>{await qc.cancelQueries({queryKey:['reminders']});const temp={id:'local-'+clientUuid,organization_id:profile?.organization_id??null,case_id:shipment?.caseId??null,shipment_id:shipment?.id??null,title:parsed.title,description:null,due_at:parsed.dueAt?.toISOString()??null,priority:parsed.priority,status:'open',created_by:user?.id??null,completed_at:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),due_precision:'day',source_key:null,is_system:false,kind:parsed.kind,entity_type:shipment?'shipments':null,entity_id:shipment?.id??null,assignee_id:user?.id??null,visibility:'private',all_day:parsed.dueAt?allDay:false,timezone:'Asia/Tehran',alarm_offsets_min:parsed.alarmOffsets,recurrence_rule:parsed.recurrenceRule,recurrence_until:null,series_id:null,occurrence_key:null,snoozed_until:null,snooze_count:0,tags:[],notes:null,client_uuid:clientUuid,deleted_at:null,completed_by:null} as Reminder;upsertVisible(rows=>[temp,...rows]);return{tempId:temp.id};},
  onError:(e,_v,ctx)=>{if(ctx?.tempId)upsertVisible(rows=>rows.filter(x=>x.id!==ctx.tempId));setToast({text:errorFa(e)});},
  onSettled:()=>{void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});}
 });
 const update=useMutation({
  mutationFn:async(v:{id:string;patch:Partial<Reminder>})=>{if(usesD1OperationalModules()){await d1OperationalRequest('/api/reminders/'+encodeURIComponent(v.id),{method:'PATCH',body:d1JsonBody(v.patch)});return;}const {data,error}=await supabase.from('operational_reminders').update(v.patch).eq('id',v.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('یادآور تغییر نکرد؛ ممکن است دسترسی لازم وجود نداشته باشد.');},
  onMutate:async(v)=>{await qc.cancelQueries({queryKey:['reminders']});const old=reminders.find(x=>x.id===v.id);upsertVisible(rows=>rows.map(x=>x.id===v.id?{...x,...v.patch,updated_at:new Date().toISOString()}:x));return{old};},
  onError:(e,v,ctx)=>{if(ctx?.old)upsertVisible(rows=>rows.map(x=>x.id===v.id?ctx.old!:x));setToast({text:errorFa(e)});},
  onSettled:()=>{void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});}
 });
 const completeReminder=useMutation({
  mutationFn:async(reminder:Reminder)=>{
   const nextDue=nextRecurrenceDue(reminder.due_at,reminder.recurrence_rule,reminder.recurrence_until);
   const data=usesD1OperationalModules()
    ? await d1OperationalRequest<{completed?:boolean;next_id?:string|null;next_due_at?:string|null;next_exists?:boolean}>('/api/reminders/'+encodeURIComponent(reminder.id)+'/complete',{method:'POST',body:d1JsonBody({nextDueAt:nextDue?.toISOString()??null})})
    : await supabase.rpc('complete_operational_reminder',{p_reminder_id:reminder.id,p_next_due_at:nextDue?.toISOString()??null}).then(({data,error})=>{if(error)throw error;return data as {completed?:boolean;next_id?:string|null;next_due_at?:string|null;next_exists?:boolean}|null;});
   const result=data as {completed?:boolean;next_id?:string|null;next_due_at?:string|null;next_exists?:boolean}|null;
   if(!result?.completed)throw new Error('تکمیل یادآور تأیید نشد');
   return {reminder,nextDueAt:result.next_due_at??null,nextId:result.next_id??null};
  },
  onMutate:async(reminder)=>{
   await qc.cancelQueries({queryKey:['reminders']});
   const old=reminders.find(x=>x.id===reminder.id);
   upsertVisible(rows=>rows.map(x=>x.id===reminder.id?{...x,status:'done',completed_at:x.completed_at??new Date().toISOString(),completed_by:user?.id??null,updated_at:new Date().toISOString()}:x));
   return {old};
  },
  onError:(error,reminder,context)=>{
   if(context?.old)upsertVisible(rows=>rows.map(x=>x.id===reminder.id?context.old!:x));
   setToast({text:errorFa(error)});
  },
  onSuccess:({reminder,nextDueAt,nextId})=>{
   if(nextId&&nextDueAt){
    const nextDate=new Date(nextDueAt);
    const formatted=reminder.all_day?formatReminderDate(nextDate,language):formatReminderDateTime(nextDate,language);
    setToast({text:t('یادآور انجام شد')+' · '+t('نوبت بعدی ثبت شد')+': '+formatted});
   }else setToast({text:t('یادآور انجام شد')});
  },
  onSettled:()=>{
   void qc.invalidateQueries({queryKey:['reminders']});
   void qc.invalidateQueries({queryKey:['reminder-overview']});
   void qc.invalidateQueries({queryKey:['reminder-calendar']});
  }
 });
 const createQuick=async(text:string,dueDateOverride?:Date|null):Promise<boolean>=>{const parsed=parseReminder(text);if(dueDateOverride!==undefined)parsed.dueAt=dueDateOverride;const allDay=Boolean(parsed.dueAt&&dueDateOverride!==undefined&&quickAllDay);const clientUuid=crypto.randomUUID();try{await create.mutateAsync({parsed,clientUuid,allDay,shipment:quickShipment});setComposer('');setQuickDueAt(null);setQuickAllDay(true);setQuickDateSource(null);setQuickShipment(null);setQuickShipmentSearch('');setQuickShipmentResults([]);setQuickShipmentError('');setComposerOpen(false);return true;}catch{setComposerOpen(true);return false;}};
 const changeComposer=(value:string)=>{setComposer(value);if(quickDateSource==='manual')return;const inferred=value.trim()?parseReminder(value).dueAt:null;setQuickDueAt(inferred);setQuickDateSource(inferred?'inferred':null);};
  const searchQuickShipments=async(raw:string)=>{setQuickShipmentSearch(raw);setQuickShipmentError('');const q=raw.trim().replace(/[,()%_*]/g,' ').replace(/\s+/g,' ').trim();if(q.length<2){quickShipmentSearchSeq.current++;setQuickShipmentResults([]);setQuickShipmentBusy(false);return;}if(!profile?.organization_id){setQuickShipmentResults([]);setQuickShipmentError('سازمان فعال برای جستجوی محموله پیدا نشد.');return;}const sequence=++quickShipmentSearchSeq.current;setQuickShipmentBusy(true);try{if(usesD1OperationalModules()){const found=await d1OperationalRequest<{items?:Array<{type:string;id:string;label:string;caseId:string|null;shipmentId:string|null;billOfLadingNo:string|null}>}>('/api/reminders/search-entities?q='+encodeURIComponent(q));if(sequence!==quickShipmentSearchSeq.current)return;setQuickShipmentResults((found.items??[]).filter(x=>x.type==='shipments').slice(0,8).map(x=>({id:x.shipmentId||x.id,label:x.label,caseId:x.caseId,billOfLadingNo:x.billOfLadingNo})));return;}const variants=shipmentSearchVariants(q);const filters=variants.flatMap(value=>['display_name','bill_of_lading_no'].map(field=>field+'.ilike.%'+value+'%')).join(',');const {data,error}=await supabase.from('shipments').select('id,display_name,bill_of_lading_no,case_id').eq('organization_id',profile.organization_id).or(filters).limit(8);if(sequence!==quickShipmentSearchSeq.current)return;if(error)throw error;setQuickShipmentResults(((data??[]) as Array<{id:string;display_name:string|null;bill_of_lading_no:string|null;case_id:string|null}>).map(x=>({id:x.id,label:x.display_name?.trim()||x.bill_of_lading_no?.trim()||'محموله بدون عنوان',caseId:x.case_id,billOfLadingNo:x.bill_of_lading_no})));}catch(error){if(sequence===quickShipmentSearchSeq.current){setQuickShipmentResults([]);setQuickShipmentError(errorFa(error));}}finally{if(sequence===quickShipmentSearchSeq.current)setQuickShipmentBusy(false);}};
 const openCardMenu=(id:string,event:React.MouseEvent<HTMLButtonElement>)=>{const rect=event.currentTarget.getBoundingClientRect();const width=Math.min(248,window.innerWidth-24);const height=276;let top=rect.bottom+8;if(top+height>window.innerHeight-12)top=Math.max(12,rect.top-height-8);const left=Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12));setMenuId(id);setMenuPosition({top,left,width});};
 const closeCardMenu=()=>{setMenuId(null);setMenuPosition(null);};
 const openComposer=()=>{if(composerOpen){setComposerOpen(false);return;}setComposerOpen(true);window.setTimeout(()=>document.getElementById('reminder-quick-input')?.focus(),80);};
 useEffect(()=>{
  const onShellNewReminder=()=>{
   setComposerOpen(true);
   window.setTimeout(()=>document.getElementById('reminder-quick-input')?.focus(),80);
  };
  window.addEventListener('customs-os:reminder-compose',onShellNewReminder);
  return()=>window.removeEventListener('customs-os:reminder-compose',onShellNewReminder);
 },[]);
 const toggleDone=(r:Reminder)=>{if(r.id.startsWith('local-'))return;if(r.status==='done'){update.mutate({id:r.id,patch:{status:'open',completed_at:null,completed_by:null}});return;}completeReminder.mutate(r);};
 const softDelete=(r:Reminder)=>{const deletedAt=new Date().toISOString(),previousStatus=r.status,previousDeletedAt=r.deleted_at;update.mutate({id:r.id,patch:{deleted_at:deletedAt,status:'dismissed'}});setToast({text:t('یادآور از فهرست حذف شد'),undo:()=>update.mutate({id:r.id,patch:{deleted_at:previousDeletedAt,status:previousStatus}})});};
 const snooze=(r:Reminder,minutes:number)=>update.mutate({id:r.id,patch:{snoozed_until:new Date(Date.now()+minutes*60000).toISOString(),snooze_count:r.snooze_count+1}});
 const tomorrow=()=>{const j=toJalali(addJalaliDays(new Date(),1));return zonedJalaliToDate(j.year,j.month,j.day,9,0);};
 const toggleSelected=(id:string)=>{if(bulkAction||id.startsWith('local-'))return;setSelected(current=>toggleReminderSelection(current,id));};
 const bulkDone=async()=>{
  if(bulkAction)return;
  const batch=selectedReminders.filter(item=>item.status!=='done');
  if(!batch.length){setSelected([]);return;}
  setBulkAction('complete');
  const results=await Promise.allSettled(batch.map(item=>item.recurrence_rule&&item.due_at
   ?completeReminder.mutateAsync(item)
   :update.mutateAsync({id:item.id,patch:{status:'done',completed_at:new Date().toISOString(),completed_by:user?.id??null}})));
  const failed=batch.filter((_,index)=>results[index].status==='rejected');
  setSelected(current=>current.filter(id=>failed.some(item=>item.id===id)));
  setBulkAction(null);
  setToast({text:summarizeReminderBulkAction('complete',batch.length-failed.length,failed.length,language)});
 };
 const bulkSnooze=async()=>{
  if(bulkAction)return;
  const batch=selectedReminders.filter(item=>item.status==='open');
  if(!batch.length){setSelected([]);setToast({text:summarizeReminderBulkAction('snooze',0,0,language)});return;}
  setBulkAction('snooze');
  const results=await Promise.allSettled(batch.map(item=>update.mutateAsync({id:item.id,patch:{snoozed_until:new Date(Date.now()+600000).toISOString(),snooze_count:item.snooze_count+1}})));
  const succeeded=batch.filter((_,index)=>results[index].status==='fulfilled');
  const failed=batch.filter((_,index)=>results[index].status==='rejected');
  setSelected(current=>current.filter(id=>failed.some(item=>item.id===id)));
  setBulkAction(null);
  setToast({text:summarizeReminderBulkAction('snooze',succeeded.length,failed.length,language),...(succeeded.length?{undo:()=>{for(const item of succeeded)update.mutate({id:item.id,patch:{snoozed_until:item.snoozed_until,snooze_count:item.snooze_count}});}}:{})});
 };
 const bulkDismiss=async()=>{
  if(bulkAction)return;
  const batch=[...selectedReminders];
  if(!batch.length)return;
  const deletedAt=new Date().toISOString();
  setBulkAction('remove');
  const results=await Promise.allSettled(batch.map(item=>update.mutateAsync({id:item.id,patch:{status:'dismissed',deleted_at:deletedAt}})));
  const succeeded=batch.filter((_,index)=>results[index].status==='fulfilled');
  const failed=batch.filter((_,index)=>results[index].status==='rejected');
  setSelected(current=>current.filter(id=>failed.some(item=>item.id===id)));
  setBulkAction(null);
  setToast({text:summarizeReminderBulkAction('remove',succeeded.length,failed.length,language),...(succeeded.length?{undo:()=>{for(const item of succeeded)update.mutate({id:item.id,patch:{status:item.status,deleted_at:item.deleted_at}});}}:{})});
 };
 const openPush=async()=>{setPushOpen(true);if(pushAllowed){try{setPushDevices(await listPushDevices())}catch{setPushDevices([])}}};
 useEffect(()=>{if(!toast)return;const t=window.setTimeout(()=>setToast(null),5000);return()=>window.clearTimeout(t);},[toast]);
 useEffect(()=>{const onOnline=()=>{void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});};window.addEventListener('online',onOnline);return()=>window.removeEventListener('online',onOnline);},[qc]);
 useEffect(()=>{const nav=navigator as Navigator & {setAppBadge?:(contents?:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};const badger=async()=>{try{if(!profile?.organization_id){await nav.clearAppBadge?.();return;}if(usesD1OperationalModules()){const[start,end]=todayRange();const params=new URLSearchParams({dayStart:start.toISOString(),dayEnd:end.toISOString(),now:new Date().toISOString()});const payload=await d1OperationalRequest<{overview?:{overdue_count?:number}}>('/api/reminders/overview?'+params.toString());if(nav.setAppBadge)await nav.setAppBadge(Number(payload.overview?.overdue_count??0));return;}const {count,error}=await supabase.from('operational_reminders').select('id',{count:'exact',head:true}).eq('organization_id',profile.organization_id).is('deleted_at',null).eq('status','open').lt('due_at',new Date().toISOString());if(error)return;if(nav.setAppBadge)await nav.setAppBadge(count??0);}catch{}};void badger();},[reminders.length,profile?.organization_id]);
 useEffect(()=>{if(usesD1OperationalModules()){const timer=window.setInterval(()=>{void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});},20000);return()=>window.clearInterval(timer);}const channel=supabase.channel('reminders-live').on('postgres_changes',{event:'*',schema:'public',table:'operational_reminders'},()=>{void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']});}).subscribe();return()=>{void supabase.removeChannel(channel);};},[qc]);

 const groups=useMemo(()=>{if(isHome){const buckets=[{key:'overdue',label:t('معوق')},{key:'today',label:t('امروز')},{key:'future',label:t('آینده')},{key:'undated',label:t('بدون سررسید')}];return buckets.map(bucket=>({label:bucket.label,rows:homeOpenReminders.filter(r=>{const dueMs=r.due_at?new Date(r.due_at).getTime():NaN;const key=!Number.isFinite(dueMs)?'undated':(r.all_day?dueMs<homeTodayStart.getTime():dueMs<homeNowMs)?'overdue':dueMs<homeTomorrowStart.getTime()?'today':'future';return key===bucket.key;})})).filter(group=>group.rows.length>0);}const out:Array<{label:string;rows:Reminder[]}>=[];const [start,end]=todayRange(),tomorrowStart=addJalaliDays(start,1),tomorrowEnd=addJalaliDays(end,1);for(const r of reminders){let label=t('بدون سررسید');if(r.due_at){const d=new Date(r.due_at);label=d>=start&&d<end?t('امروز'):d>=tomorrowStart&&d<tomorrowEnd?t('فردا'):formatReminderDate(d,language);}const existing=out.find(x=>x.label===label);if(existing)existing.rows.push(r);else out.push({label,rows:[r]});}return out;},[reminders,homeOpenReminders,isHome,language]);
  useEffect(()=>{if(!deepLinkedReminder||!deepLinkTargetPath||location.pathname!==deepLinkTargetPath)return;const frame=window.requestAnimationFrame(()=>{const target=document.querySelector('[data-reminder-id="'+deepLinkedReminder.id+'"]');target?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});});return()=>window.cancelAnimationFrame(frame);},[deepLinkedReminder?.id,deepLinkTargetPath,location.pathname]);
 const totalPages=Math.max(1,Math.ceil((query.data?.count??0)/PAGE_SIZE));
  const activeTimelineTab=(currentSection==='open'?'open':currentSection==='today'?'today':currentSection==='overdue'?'overdue':currentSection==='scheduled'?'scheduled':currentSection==='done'?'done':'all');
  const timelineCounts={all:statsQuery.data?.total,today:statsQuery.data?.today,overdue:statsQuery.data?.overdue,open:statsQuery.data?.open??(isHome?query.data?.count:undefined),scheduled:statsQuery.data?.scheduled,done:statsQuery.data?.done};
  const calendarCacheScope=JSON.stringify(['reminder-calendar',profile?.organization_id,user?.id,calendarMonth.year,calendarMonth.month]);
  const calendarQuery=useQuery<CalendarReminderDate[]>({
   queryKey:['reminder-calendar',profile?.organization_id,user?.id,calendarMonth.year,calendarMonth.month],
   enabled:Boolean(profile?.organization_id)&&isCalendarPage,staleTime:30000,
   queryFn:async()=>{
    if(!profile?.organization_id)return[];
    try{
     const nextMonth=shiftJalaliMonth(calendarMonth,1),start=zonedJalaliToDate(calendarMonth.year,calendarMonth.month,1,0,0,0),end=zonedJalaliToDate(nextMonth.year,nextMonth.month,1,0,0,0);
     let rows:CalendarReminderDate[]=[];
     if(usesD1OperationalModules()){
      const params=new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
      const payload=await d1OperationalRequest<{rows?:CalendarReminderDate[]}>('/api/reminders/calendar?'+params.toString());
      rows=payload.rows??[];
     }else{
      for(let offset=0;;offset+=1000){
       const {data,error}=await supabase.from('operational_reminders').select('due_at').eq('organization_id',profile.organization_id).is('deleted_at',null).eq('status','open').gte('due_at',start.toISOString()).lt('due_at',end.toISOString()).order('due_at',{ascending:true}).range(offset,offset+999);
       if(error)throw error;
       const batch=(data??[]) as CalendarReminderDate[];rows.push(...batch);if(batch.length<1000)break;
      }
     }
     await saveOfflineQueryCache(calendarCacheScope,user?.id,profile.organization_id,rows).catch(()=>false);
     return rows;
    }catch(error){
     if(isOfflineReadError(error)){const cached=await readOfflineQueryCache<CalendarReminderDate[]>(calendarCacheScope,user?.id,profile.organization_id).catch(()=>null);if(cached)return cached.payload;}
     throw error;
    }
   }
  });
  const calendarGrid=useMemo(()=>buildJalaliMonthGrid(calendarMonth.year,calendarMonth.month,calendarQuery.data??[]),[calendarMonth.year,calendarMonth.month,calendarQuery.data]);
  const calendarGridWithIranDays=useMemo(()=>calendarGrid.map(cell=>({...cell,iranDay:cell.day===null?null:getIranCalendarDayInfo(calendarMonth.year,calendarMonth.month,cell.day)})),[calendarGrid,calendarMonth.year,calendarMonth.month]);
  const calendarMonthTitle=language==='fa'?JALALI_MONTHS[calendarMonth.month-1]+' '+reminderYear(calendarMonth.year,language):['Farvardin','Ordibehesht','Khordad','Tir','Mordad','Shahrivar','Mehr','Aban','Azar','Dey','Bahman','Esfand'][calendarMonth.month-1]+' '+calendarMonth.year;
  const goToCalendarMonth=(year:number,month:number)=>{const today=toJalali(new Date());setSelectedCalendarDay(today.year===year&&today.month===month?`${year}-${String(month).padStart(2,'0')}-${String(today.day).padStart(2,'0')}`:`${year}-${String(month).padStart(2,'0')}-01`);navigate('/reminders/calendar?month='+jalaliMonthKey({year,month}));};
  const selectedDayDate=currentSection==='day'?parseReminderDayKey(dayKey):null;
 const stopDictation=()=>{
  speechShouldContinueRef.current=false;
  if(speechRestartTimerRef.current!==null){window.clearTimeout(speechRestartTimerRef.current);speechRestartTimerRef.current=null;}
  const activeRecognition=speechRecognitionRef.current;
  if(!activeRecognition){setRecording(false);return;}
  // Keep the instance attached until onend commits the final transcript segment.
  try{activeRecognition.stop();}catch{
   if(speechRecognitionRef.current===activeRecognition)speechRecognitionRef.current=null;
  }
  setRecording(false);
 };
 const startDictation=()=>{
  const w=window as Window & {SpeechRecognition?:new()=>SpeechRecognitionLike;webkitSpeechRecognition?:new()=>SpeechRecognitionLike};
  const C=w.SpeechRecognition??w.webkitSpeechRecognition;
  if(!C){setSpeechMessage(language==='fa'?'مرورگر فعلی این دستگاه تبدیل گفتار به متن را پشتیبانی نمی‌کند. متن را تایپ کنید یا صفحه را در مرورگر سازگار باز کنید.':'Speech-to-text is not supported in this browser. Please type the reminder or use a compatible browser.');return;}
  speechShouldContinueRef.current=true;
  speechBaseTextRef.current=composer.trim();
  speechCapturedSegmentsRef.current=[];
  speechSessionTextRef.current='';
  setSpeechMessage('');
  setRecording(true);
  const updateDictatedText=()=>{
   const recognized=[...speechCapturedSegmentsRef.current,speechSessionTextRef.current].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
   changeComposer([speechBaseTextRef.current,recognized].filter(Boolean).join(' ').trim());
  };
  const startSession=()=>{
   if(!speechShouldContinueRef.current)return;
   let recognition:SpeechRecognitionLike;
   try{recognition=new C();}catch{speechShouldContinueRef.current=false;setRecording(false);setSpeechMessage(language==='fa'?'شروع میکروفون ناموفق بود. مجوز میکروفون مرورگر را بررسی کنید.':'Could not start the microphone. Check the browser microphone permission.');return;}
   speechSessionTextRef.current='';
   speechRecognitionRef.current=recognition;
   recognition.lang=language==='fa'?'fa-IR':'en-US';
   recognition.interimResults=true;
   recognition.continuous=true;
   recognition.onresult=(event)=>{
    const parts:string[]=[];
    for(let i=0;i<event.results.length;i++){
     const transcript=event.results[i]?.[0]?.transcript?.trim();
     if(transcript)parts.push(transcript);
    }
    speechSessionTextRef.current=parts.join(' ').replace(/\s+/g,' ').trim();
    updateDictatedText();
   };
   recognition.onerror=(event)=>{
    const code=event?.error??'';
    if(code==='no-speech'||(code==='aborted'&&!speechShouldContinueRef.current))return;
    speechShouldContinueRef.current=false;
    if(speechRestartTimerRef.current!==null){window.clearTimeout(speechRestartTimerRef.current);speechRestartTimerRef.current=null;}
    setRecording(false);
    const messages:Record<string,string>=language==='fa'?{
     'not-allowed':'اجازهٔ میکروفون داده نشده است؛ مجوز میکروفون مرورگر را فعال کنید.',
     'service-not-allowed':'سرویس تشخیص گفتار در این مرورگر در دسترس نیست.',
     'audio-capture':'میکروفون پیدا نشد یا توسط برنامهٔ دیگری استفاده می‌شود.',
     'network':'تشخیص گفتار به اینترنت نیاز دارد؛ اتصال را بررسی کنید.',
     'aborted':'دیکته صوتی متوقف شد.'
    }:{
     'not-allowed':'Microphone access was denied. Enable microphone permission in your browser.',
     'service-not-allowed':'Speech recognition is unavailable in this browser.',
     'audio-capture':'No microphone was found or it is being used by another app.',
     'network':'Speech recognition needs an internet connection. Check your connection.',
     'aborted':'Voice dictation stopped.'
    };
    setSpeechMessage(messages[code]??(language==='fa'?'تشخیص گفتار ناموفق بود. مجوز میکروفون و اتصال اینترنت را بررسی و دوباره تلاش کنید.':'Speech recognition failed. Check microphone permission and your internet connection.'));
   };
   recognition.onend=()=>{
    if(speechRecognitionRef.current!==recognition)return;
    const sessionText=speechSessionTextRef.current.trim();
    if(sessionText)speechCapturedSegmentsRef.current=[...speechCapturedSegmentsRef.current,sessionText];
    speechSessionTextRef.current='';
    updateDictatedText();
    speechRecognitionRef.current=null;
    if(speechShouldContinueRef.current){
     speechRestartTimerRef.current=window.setTimeout(()=>{speechRestartTimerRef.current=null;startSession();},300);
    }else{
     setRecording(false);
    }
   };
   try{recognition.start();}catch{
    speechShouldContinueRef.current=false;
    if(speechRecognitionRef.current===recognition)speechRecognitionRef.current=null;
    setRecording(false);
    setSpeechMessage(language==='fa'?'شروع میکروفون ناموفق بود. صفحه را تازه‌سازی و مجوز میکروفون را بررسی کنید.':'Could not start the microphone. Refresh the page and check microphone permission.');
   }
  };
  startSession();
 };
 const submitComposer=(e:React.FormEvent)=>{e.preventDefault();const lines=composer.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(lines.length>1){void(async()=>{for(let i=0;i<lines.length;i++){const ok=await createQuick(lines[i]);if(!ok){setComposer(lines.slice(i).join('\n'));setQuickShipment(quickShipment);setComposerOpen(true);return;}}})();}else if(composer.trim())void createQuick(composer.trim(),quickDueAt);};
 const onCardPointerDown=(id:string,e:React.PointerEvent)=>{const card=e.currentTarget as HTMLElement;const target=e.target as HTMLElement;if(e.pointerType==='mouse'||target.closest('button,input,a,[role="menu"],textarea,select'))return;card.dataset.touchStartX=String(e.clientX);card.dataset.touchStartY=String(e.clientY);card.dataset.touchMoved='false';const timer=window.setTimeout(()=>{if(card.dataset.touchMoved==='true')return;const trigger=card.querySelector('.reminder-overflow-trigger') as HTMLButtonElement|null;if(!trigger||trigger.disabled)return;const rect=trigger.getBoundingClientRect();const width=Math.min(248,window.innerWidth-24);const height=276;let top=rect.bottom+8;if(top+height>window.innerHeight-12)top=Math.max(12,rect.top-height-8);const left=Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12));card.dataset.longPressMenu='true';setMenuId(id);setMenuPosition({top,left,width});},520);card.dataset.longPress=String(timer);};
 const onCardPointerMove=(e:React.PointerEvent)=>{const card=e.currentTarget as HTMLElement;if(!card.dataset.longPress)return;const dx=e.clientX-Number(card.dataset.touchStartX??e.clientX);const dy=e.clientY-Number(card.dataset.touchStartY??e.clientY);if(Math.hypot(dx,dy)>12){window.clearTimeout(Number(card.dataset.longPress));delete card.dataset.longPress;card.dataset.touchMoved='true';}};
 const onCardPointerUp=(r:Reminder,e:React.PointerEvent)=>{const card=e.currentTarget as HTMLElement;const timer=Number(card.dataset.longPress??0);if(timer)window.clearTimeout(timer);delete card.dataset.longPress;const longPressed=card.dataset.longPressMenu==='true';delete card.dataset.longPressMenu;if(longPressed){delete card.dataset.touchStartX;delete card.dataset.touchStartY;delete card.dataset.touchMoved;return;}const target=e.target as HTMLElement;if(!target.closest('button,input,a,[role="menu"],textarea,select')){const dx=e.clientX-Number(card.dataset.touchStartX??e.clientX);const dy=e.clientY-Number(card.dataset.touchStartY??e.clientY);if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.3){if(dx>0)toggleDone(r);else snooze(r,10);}}delete card.dataset.touchStartX;delete card.dataset.touchStartY;delete card.dataset.touchMoved;};
 const onCardPointerCancel=(e:React.PointerEvent)=>{const card=e.currentTarget as HTMLElement;const timer=Number(card.dataset.longPress??0);if(timer)window.clearTimeout(timer);delete card.dataset.longPress;delete card.dataset.touchStartX;delete card.dataset.touchStartY;delete card.dataset.touchMoved;};
 const menuReminder=menuId?reminders.find(r=>r.id===menuId)??null:null;
 return <ReminderLocaleTree language={language}><main dir={language==='fa'?'rtl':'ltr'} className="reminders-page reminders-app-standalone min-h-[100dvh] pb-28" data-language={language}>

  {query.data?.offlineCached&&<div role="status" className="mx-3 sm:mx-6 mt-2 text-xs app-muted">دادهٔ ذخیره‌شده · آخرین همگام‌سازی {query.data.cacheUpdatedAt?formatReminderRelative(new Date(query.data.cacheUpdatedAt),language):''}</div>}
  {queuedDrafts.length>0&&<section role="status" aria-live="polite" className="mx-3 sm:mx-6 mt-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3 sm:p-4 shadow-sm"><div className="flex items-start gap-3"><span className="min-w-10 min-h-10 rounded-xl border border-amber-500/30 bg-amber-500/10 grid place-items-center text-amber-700"><UploadCloud size={19}/></span><div className="min-w-0 flex-1"><div className="flex items-center flex-wrap gap-2"><h2 className="font-black text-sm">{t('یادآورهای در انتظار همگام‌سازی')}</h2><span className="rounded-full bg-amber-500/15 px-2 py-1 text-xs font-bold tabular-nums">{reminderNumber(queuedDrafts.length,language)}</span></div><p className="mt-1 text-xs app-muted">{t('این یادآورها فعلاً فقط روی همین دستگاه ذخیره شده‌اند و هنوز تأیید سرور را نگرفته‌اند.')}</p><p className="mt-1 text-xs app-muted">{online?t('با اتصال اینترنت، صف به‌صورت خودکار همگام‌سازی می‌شود.'):t('اتصال اینترنت قطع است؛ این موارد روی دستگاه باقی می‌مانند.')}</p></div></div><div className="mt-3 max-h-56 overflow-y-auto space-y-2">{queuedDrafts.map(({queueId,queueState,reminder})=><div key={queueId} className="flex items-center gap-3 rounded-xl border app-border bg-[var(--surface)] p-3"><span className="grid min-w-9 min-h-9 place-items-center rounded-lg bg-[var(--surface-2)] app-muted"><Clock3 size={16}/></span><div className="min-w-0 flex-1"><div className="font-bold text-sm truncate" data-user-content="true" dir="auto">{reminder.title}</div><div className="mt-1 text-xs app-muted">{reminder.due_at?(reminder.all_day?formatReminderDate(new Date(reminder.due_at),language):formatReminderDateTime(new Date(reminder.due_at),language)):t('بدون سررسید')}</div></div><span className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold bg-amber-500/10 text-amber-800">{t(queueState==='sending'?'در حال همگام‌سازی':'در صف')}</span></div>)}</div></section>}
  {isTimelinePage ? <section className="reminders-route-screen reminders-timeline-screen" key={currentSection} data-selection-mode={selectionMode?'true':'false'}>
    <header className="reminders-timeline-header">
     <div className="reminders-timeline-toolbar">
      <div className="reminders-timeline-identity"><img src="/pwa/reminders-icon.svg" className="reminders-brand-icon" alt=""/><div className="min-w-0"><h1>{t(SECTION_TITLE[currentSection])}</h1><p>{formatReminderDate(new Date(),language)} <span>·</span> {new Intl.DateTimeFormat(language==='fa'?'fa-IR':'en-US',{timeZone:'Asia/Tehran',weekday:'long'}).format(new Date())}</p></div></div>
      <div className="reminders-timeline-actions">
       <button type="button" onClick={()=>goToSection('search')} aria-label={t('جست‌وجو')} title={t('جست‌وجو')}><Search size={18}/></button>
       <button type="button" onClick={()=>void openPush()} aria-label={t('اعلان‌ها')} title={t('اعلان‌ها')}><Bell size={18}/></button>
       <button type="button" onClick={()=>{void query.refetch();void statsQuery.refetch()}} aria-label={t('تازه‌سازی')} title={t('تازه‌سازی')}><RefreshCw size={17} className={query.isFetching?'animate-spin':''}/></button>
       <button type="button" className={selectionMode?'is-active':''} aria-pressed={selectionMode} onClick={()=>{setSelectionMode(value=>!value);setSelected([])}} aria-label={t(selectionMode?'پایان انتخاب گروهی':'انتخاب چندگانه')} title={t(selectionMode?'پایان انتخاب گروهی':'انتخاب چندگانه')}><ListChecks size={18}/></button>
       <button type="button" onClick={()=>setLanguage(value=>value==='fa'?'en':'fa')} aria-label={language==='fa'?'Switch to English':'تغییر زبان به فارسی'} title={language==='fa'?'English':'فارسی'}><Languages size={17}/></button>
       <button type="button" className="is-primary" onClick={openComposer} aria-label={t('یادآور جدید')} title={t('یادآور جدید')}><Plus size={20}/></button>
      </div>
     </div>
     <nav className="reminders-timeline-tabs" role="tablist" aria-label={t('فیلتر یادآورها')} aria-busy={statsQuery.isPending}>
      {TIMELINE_TABS.map(tab=><button key={tab.id} type="button" role="tab" aria-selected={activeTimelineTab===tab.id} onClick={()=>goToSection(tab.section)} className={activeTimelineTab===tab.id?'is-active':''}><span>{t(tab.label)}</span>{timelineCounts[tab.id]!==undefined?<small>{reminderNumber(timelineCounts[tab.id]??0,language)}</small>:statsQuery.isPending?<small className="reminders-count-loading" aria-hidden="true">…</small>:null}</button>)}
     </nav>
     {searchPanelVisible?<div className={'reminders-timeline-search-shell '+(isSearchPage?'is-open':'is-closing')} aria-hidden={!isSearchPage}><div className="reminders-timeline-search"><Search size={18}/><input ref={searchInputRef} id="reminders-page-search" tabIndex={isSearchPage?0:-1} disabled={!isSearchPage} value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}} placeholder={t('نام یادآور، محموله، پرونده یا یادداشت...')} aria-label={t('جست‌وجوی یادآورها')}/>{search&&<button type="button" onClick={()=>{setSearch('');setPage(0);searchInputRef.current?.focus();}} aria-label={t('پاک‌کردن جست‌وجو')}><X size={16}/></button>}<button type="button" onClick={()=>{setSearch('');setPage(0);goToSection('all')}} aria-label={t('بستن جست‌وجو')}><X size={18}/></button></div></div>:<button type="button" onClick={()=>goToSection('search')} className="reminders-timeline-search-launcher"><Search size={17}/><span>{t('جست‌وجو در یادآورها...')}</span><kbd>/</kbd></button>}
     <div className="reminders-timeline-categories" aria-label={t('دسته‌بندی')}>
      {kinds.map(([key,label])=><button key={key} type="button" onClick={()=>goToSection(kind===key?'all':categoryRoute(key))} className={kind===key?'is-active':''}>{t(label)}</button>)}
     </div>
    </header>
    {statsQuery.isError&&<div role="alert" aria-live="assertive" className="reminders-timeline-error"><span>{errorFa(statsQuery.error)}</span><button type="button" onClick={()=>void statsQuery.refetch()}>{t('تلاش دوباره')}</button></div>}
    {query.data?.offlineCached&&<div role="status" className="reminders-timeline-offline">{t('نمایش دادهٔ ذخیره‌شده آفلاین')} · {query.data.cacheUpdatedAt?formatReminderRelative(new Date(query.data.cacheUpdatedAt),language):''}</div>}
    {selectedReminders.length>0&&<div className="reminder-bulk-toolbar reminders-timeline-bulk" role="toolbar" aria-label={t('عملیات گروهی')} aria-busy={bulkAction!==null}>
     <div className="reminders-timeline-bulk-heading"><strong>{reminderNumber(selectedReminders.length,language)} {t('مورد انتخاب شده')}</strong><button type="button" onClick={()=>{setSelected([]);setSelectionMode(false)}} disabled={bulkAction!==null} aria-label={t('پاک‌کردن انتخاب')}><X size={16}/>{t('پاک‌کردن')}</button></div>
     <div className="reminders-timeline-bulk-actions">
      <button type="button" onClick={()=>setSelected(current=>areAllVisibleReminderIdsSelected(current,visibleSelectableIds)?deselectVisibleReminderIds(current,visibleSelectableIds):selectVisibleReminderIds(current,visibleSelectableIds))} disabled={bulkAction!==null||visibleSelectableIds.length===0}>{allVisibleSelected?t('لغو انتخاب صفحه'):t('انتخاب همهٔ صفحه')}</button>
      <button type="button" className="is-complete" onClick={bulkDone} disabled={bulkAction!==null||selectedReminders.every(item=>item.status==='done')}>{bulkAction==='complete'?<RefreshCw size={15} className="animate-spin"/>:<Check size={15}/>} {t('تکمیل موارد')}</button>
      <button type="button" onClick={bulkSnooze} disabled={bulkAction!==null||selectedReminders.every(item=>item.status==='done')}><Clock3 size={15}/>{t('تعویق ۱۰ دقیقه')}</button>
      <button type="button" className="is-danger" onClick={bulkDismiss} disabled={bulkAction!==null}><Trash2 size={15}/>{t('حذف از فهرست')}</button>
     </div>
    </div>}
    {query.isPending&&<div role="status" aria-live="polite" aria-label={t('در حال بارگذاری یادآورها')} className="reminders-timeline-skeletons">{Array.from({length:4},(_,index)=><div key={index}/>)}</div>}
    {query.isError&&<div role="alert" aria-live="assertive" className="reminders-timeline-error"><span>{errorFa(query.error)}</span><button type="button" onClick={()=>void query.refetch()}>{t('بارگذاری دوباره')}</button></div>}
    {!query.isPending&&!query.isError&&groups.length>0&&<div className="reminders-timeline-list">
     {groups.map(group=><section key={group.label} className="reminders-timeline-group">
      <div className="reminders-timeline-group-heading"><strong>{group.label}</strong><span>{reminderNumber(group.rows.length,language)}</span></div>
      <div className="reminders-timeline-items">
       {group.rows.map(r=><article key={r.id} data-reminder-id={r.id} onPointerDown={event=>onCardPointerDown(r.id,event)} onPointerMove={onCardPointerMove} onPointerUp={event=>onCardPointerUp(r,event)} onPointerCancel={onCardPointerCancel} onContextMenu={event=>event.preventDefault()} className={'reminder-card reminders-timeline-card '+(selected.includes(r.id)?'is-selected ':'')+(deepLinkedReminder?.id===r.id?'is-notification-focus ':'')} style={{contentVisibility:'auto',containIntrinsicSize:'0 112px'}}>
        <button type="button" className={'reminders-complete-trigger '+(r.status==='done'?'is-done':'')} onClick={()=>toggleDone(r)} disabled={completeReminder.isPending&&completeReminder.variables?.id===r.id} aria-busy={completeReminder.isPending&&completeReminder.variables?.id===r.id} aria-label={r.status==='done'?t('بازگرداندن'):t('انجام شد')} title={r.status==='done'?t('بازگرداندن'):t('انجام شد')}>{r.status==='done'?<Check size={17}/>:completeReminder.isPending&&completeReminder.variables?.id===r.id?<RefreshCw size={16} className="animate-spin"/>:<span/>}</button>
        <div className="reminders-timeline-card-content">
         <button type="button" onClick={event=>{event.stopPropagation();setExpandedReminderId(id=>id===r.id?null:r.id)}} aria-expanded={expandedReminderId===r.id} className={'reminders-timeline-title '+(r.status==='done'?'is-done':'')}><span data-user-content="true" dir="auto">{r.title}</span><ChevronDown size={16} className={expandedReminderId===r.id?'is-expanded':''}/></button>
         <div className="reminders-timeline-meta">
          <span className="reminders-timeline-due">{r.due_at?<><Clock3 size={13}/>{r.all_day?formatReminderDate(new Date(r.due_at),language):formatReminderRelative(new Date(r.due_at),language)+' · '+formatReminderDateTime(new Date(r.due_at),language)}</>:<><CalendarClock size={13}/>{t('بدون سررسید')}</>}</span>
          <span className={'reminders-timeline-priority is-'+r.priority}>{t(priorityLabel[r.priority])}</span><span>{t(kinds.find(item=>item[0]===r.kind)?.[1]??'سایر')}</span>
          {r.recurrence_rule&&<span><Repeat2 size={12}/>{t('تکرارشونده')}</span>}{r.assignee_id&&r.assignee_id===user?.id&&<span>{t('به من')}</span>}{r.status==='done'&&<span className="is-done-status"><Check size={12}/>{t('انجام‌شده')}</span>}
         </div>
         <div className="reminders-timeline-links">
          {reminderShipmentId(r)&&<button type="button" onClick={event=>{event.stopPropagation();navigate('/operations?shipmentId='+encodeURIComponent(reminderShipmentId(r)!));}} aria-label={t('بازکردن محموله مرتبط')}><Users size={14}/><span>{shipmentDisplayName(reminderShipmentId(r)!)}</span>{shipmentLabels[reminderShipmentId(r)!]?.bill_of_lading_no&&<small>{t('بارنامه')} {shipmentLabels[reminderShipmentId(r)!].bill_of_lading_no}</small>}<ArrowUpRight size={13}/></button>}
          {r.case_id&&r.entity_type!=='cases'&&<button type="button" onClick={event=>{event.stopPropagation();navigate('/cases?caseId='+encodeURIComponent(r.case_id!));}}><ListChecks size={14}/><span>{t('پرونده مرتبط')}</span><ArrowUpRight size={13}/></button>}
          {r.entity_type&&r.entity_type!=='shipments'&&r.entity_type!=='cases'&&reminderEntityHref(r)&&<button type="button" onClick={event=>{event.stopPropagation();const href=reminderEntityHref(r);if(href)navigate(href)}}><ExternalLink size={13}/><span>{t(entityTypeLabel[r.entity_type]??'مورد مرتبط')}</span><ArrowUpRight size={13}/></button>}
         </div>
         {expandedReminderId===r.id&&(r.notes||r.description)&&<div className="reminders-timeline-notes" data-user-content="true" dir="auto">{r.notes||r.description}</div>}
        </div>
        <div className="reminders-timeline-card-actions">
         {selectionMode&&<button type="button" onClick={event=>{event.stopPropagation();toggleSelected(r.id)}} disabled={r.id.startsWith('local-')||bulkAction!==null} className={'reminder-select-trigger '+(selected.includes(r.id)?'is-active':'')} aria-pressed={selected.includes(r.id)} aria-label={t(selected.includes(r.id)?'لغو انتخاب':'انتخاب یادآور')} title={t(selected.includes(r.id)?'لغو انتخاب':'انتخاب یادآور')}>{selected.includes(r.id)?<CheckCircle2 size={17}/>:<Circle size={17}/>}</button>}
         <button type="button" onClick={event=>openCardMenu(r.id,event)} disabled={r.id.startsWith('local-')} className="reminder-overflow-trigger" aria-haspopup="menu" aria-expanded={menuId===r.id} aria-label={t('گزینه‌های یادآور')}><MoreHorizontal size={20}/></button>
        </div>
       </article>)}
      </div>
     </section>)}
    </div>}
    {!query.isPending&&!query.isError&&!groups.length&&<div role="status" aria-live="polite" className="reminders-empty-state reminders-timeline-empty"><span><Bell size={25}/></span><strong>{search.trim()||kind?t('در این جست‌وجو یا دسته‌بندی یادآوری پیدا نشد'):filter==='today'?t('برای امروز یادآوری ثبت نشده است'):filter==='scheduled'?t('یادآوری آینده‌ای وجود ندارد'):filter==='overdue'?t('مورد معوقی برای نمایش وجود ندارد'):filter==='done'?t('یادآور انجام‌شده‌ای پیدا نشد'):t('هنوز یادآوری قابل‌نمایشی وجود ندارد')}</strong><button type="button" onClick={()=>{setSearch('');setKind(null);setPage(0);goToSection('all')}}>{t('نمایش همهٔ یادآورها')}</button></div>}
    {!isHome&&totalPages>1&&<div className="reminders-timeline-pagination"><button disabled={page===0} onClick={()=>setPage(value=>value-1)} aria-label={t('صفحه قبل')}><ChevronRight size={18}/></button><span>{reminderNumber(page+1,language)} {t('از')} {reminderNumber(totalPages,language)}</span><button disabled={page+1>=totalPages} onClick={()=>setPage(value=>value+1)} aria-label={t('صفحه بعد')}><ChevronLeft size={18}/></button></div>}
   </section> : isListsPage ? <section className="reminders-route-screen reminders-index-screen" key={currentSection}>
    <header className="reminders-subpage-heading"><button type="button" onClick={()=>goToSection('home')} aria-label={t('بازگشت')}><ChevronRight size={20}/></button><div><span>{t('یادآورها')}</span><h1>{t('فهرست‌های من')}</h1></div></header>
    <div className="reminders-category-grid">{kinds.map(([k,label])=>{const Icon=CATEGORY_ICON[k];const detail=k==='document'?'اسناد گمرکی و مدارک محموله':k==='shipment'?'پرونده، محموله و پیگیری عملیات':k==='finance'?'پیگیری پرداخت و امور مالی':'کارهای عمومی و شخصی';return <button type="button" key={k} onClick={()=>goToSection(categoryRoute(k))} className="reminders-category-card"><span className={'reminders-category-icon tone-'+k}><Icon size={23}/></span><strong>{t(label)}</strong><p>{t(detail)}</p><span className="reminders-category-open">{t('بازکردن فهرست')}<ChevronLeft size={15}/></span></button>;})}</div>
  </section> : isSettingsPage ? <section className="reminders-route-screen reminders-index-screen" key={currentSection}>
    <header className="reminders-subpage-heading"><button type="button" onClick={()=>goToSection('home')} aria-label={t('بازگشت')}><ChevronRight size={20}/></button><div><span>{t('شخصی‌سازی')}</span><h1>{t('تنظیمات یادآورها')}</h1></div></header>
    <div className="reminders-settings-group"><div className="reminders-settings-group-title">{t('ترجیحات')}</div><button type="button" onClick={()=>setLanguage(x=>x==='fa'?'en':'fa')}><span className="reminders-settings-icon"><Languages size={20}/></span><span><strong>{t('زبان برنامه')}</strong><small>{t('زبان نمایش و قالب تاریخ')}</small></span><b>{language==='fa'?'فارسی':'English'}</b><ChevronLeft size={16}/></button><button type="button" onClick={()=>goToSection('calendar')}><span className="reminders-settings-icon"><CalendarDays size={20}/></span><span><strong>{t('نمای تقویم')}</strong><small>{t('تقویم شمسی و مرور روزانه')}</small></span><ChevronLeft size={16}/></button></div>
    <div className="reminders-settings-group"><div className="reminders-settings-group-title">{t('اعلان‌ها')}</div><button type="button" onClick={()=>void openPush()}><span className="reminders-settings-icon"><Bell size={20}/></span><span><strong>{t('تنظیم اعلان‌ها')}</strong><small>{t('دستگاه‌ها، ساعت‌های سکوت و آزمایش اعلان')}</small></span><ChevronLeft size={16}/></button></div>
    <div className="reminders-settings-note"><Sparkles size={18}/><p>{t('رنگ‌بندی و حالت روشن/تیره از تنظیمات ظاهری اصلی Customs OS پیروی می‌کند. تغییر زبان فوری است و اعلان‌ها از تنظیمات یادآورها مدیریت می‌شوند.')}</p></div>
  </section> : isCalendarPage ? <section className="reminders-route-screen reminders-index-screen" key={currentSection}>
    <header className="reminders-subpage-heading"><button type="button" onClick={()=>goToSection('home')} aria-label={t('بازگشت')}><ChevronRight size={20}/></button><div><span>{t('زمان‌بندی')}</span><h1>{t('تقویم یادآورها')}</h1></div><button type="button" onClick={()=>{openComposer();if(!quickDueAt)setQuickAllDay(true);setShowQuickPicker(true);}} aria-label={t('یادآور با تاریخ جدید')}><Plus size={19}/></button></header>
    <div className="reminders-calendar-month-toolbar"><button type="button" onClick={()=>{const prev=shiftJalaliMonth(calendarMonth,-1);goToCalendarMonth(prev.year,prev.month);}} aria-label={t('ماه قبل')} title={t('ماه قبل')}><ChevronRight size={20}/></button><strong>{calendarMonthTitle}</strong><button type="button" onClick={()=>{const next=shiftJalaliMonth(calendarMonth,1);goToCalendarMonth(next.year,next.month);}} aria-label={t('ماه بعد')} title={t('ماه بعد')}><ChevronLeft size={20}/></button><button type="button" onClick={()=>{const current=toJalali(new Date());goToCalendarMonth(current.year,current.month);}} className="reminders-calendar-today">{t('امروز')}</button></div>
    
    <div className="reminders-calendar-legend text-xs app-muted" aria-label={t('راهنمای تقویم')}>
     <span><i className="is-official"/> {t('تعطیل رسمی')}</span><span><i className="is-weekly"/> {t('جمعه')}</span>
     {hasVerifiedIranHolidayData(calendarMonth.year)?<span>{t('دادهٔ محلی')} {reminderYear(calendarMonth.year,language)} · <a title={IRAN_CALENDAR_SOURCE_NAME} href={IRAN_CALENDAR_SOURCE_URL} target="_blank" rel="noreferrer">{t('منبع رسمی')}</a></span>:<span role="status" className="text-amber-700">{t('دادهٔ تعطیلات این سال هنوز به‌صورت محلی تأیید نشده است.')}</span>}
    </div>
    {calendarQuery.isError&&<div className="reminders-calendar-error"><span>{errorFa(calendarQuery.error)}</span><button type="button" onClick={()=>void calendarQuery.refetch()}>{t('تلاش دوباره')}</button></div>}
    <div className="reminders-calendar-month-grid" role="grid" aria-label={calendarMonthTitle}><div className="reminders-calendar-weekdays" role="row">{WEEK_DAYS.map((day,index)=><span key={day} role="columnheader" aria-label={language==='fa'?day:['Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday','Friday'][index]}><span className="reminders-calendar-weekday-full">{language==='fa'?day:['Sat','Sun','Mon','Tue','Wed','Thu','Fri'][index]}</span><span className="reminders-calendar-weekday-short" aria-hidden="true">{language==='fa'?WEEK_DAY_SHORT_FA[index]:WEEK_DAY_SHORT_EN[index]}</span></span>)}</div><div className="reminders-calendar-days" role="rowgroup">{calendarGridWithIranDays.map(cell=>cell.day===null?<span key={cell.key} className="reminders-calendar-cell is-empty" aria-hidden="true"/>:<button key={cell.key} type="button" role="gridcell" aria-selected={selectedCalendarDay===cell.key} title={cell.iranDay?.holiday?.title??cell.iranDay?.observance??(cell.iranDay?.isFriday?t('جمعه؛ تعطیل هفتگی'):undefined)} aria-label={cell.day+' '+calendarMonthTitle+(cell.iranDay?.holiday?'، '+cell.iranDay.holiday.title:cell.iranDay?.observance?'، '+cell.iranDay.observance:cell.iranDay?.isFriday?'، جمعه؛ تعطیل هفتگی':'')+(cell.count?'، '+reminderNumber(cell.count,language)+' '+t('یادآور'):'')} className={'reminders-calendar-cell '+(cell.isToday?'is-today ':'')+(selectedCalendarDay===cell.key?'is-selected ':'')+(cell.count?'has-reminders ':'')+(cell.iranDay?.isFriday?'is-friday ':'')+(cell.iranDay?.isOfficialHoliday?'is-iran-holiday':'')} onClick={()=>{setSelectedCalendarDay(cell.key);setCalendarDayPopupOpen(true);}} aria-pressed={selectedCalendarDay===cell.key}><span className="reminders-calendar-cell-day">{reminderNumber(cell.day,language)}</span><span className="reminders-calendar-cell-gregorian">{reminderNumber(toGregorian(calendarMonth.year,calendarMonth.month,cell.day).gd,language)}</span>{cell.count>0?<span className="reminders-calendar-cell-count">{reminderNumber(cell.count,language)}</span>:null}{(cell.iranDay?.holiday||cell.iranDay?.isFriday)?<span className={'reminders-calendar-cell-holiday-dot '+(cell.iranDay?.holiday?'is-official':'is-weekly')} aria-hidden="true"/>:null}</button>)}</div></div>
    {calendarQuery.isPending&&<p className="reminders-calendar-loading">{t('در حال بارگذاری شمار یادآورها…')}</p>}
    {calendarDayPopupOpen&&<div className="reminders-calendar-day-overlay" role="presentation" onClick={()=>setCalendarDayPopupOpen(false)}><section className="reminders-calendar-day-dialog" role="dialog" aria-modal="true" aria-label={t('یادآورهای این روز')} onClick={event=>event.stopPropagation()}><button type="button" className="reminders-calendar-day-close" aria-label={t('بستن')} onClick={()=>setCalendarDayPopupOpen(false)}><X size={18}/></button><SelectedCalendarDayPanel selectedKey={selectedCalendarDay} organizationId={profile?.organization_id??null} language={language} onAdd={()=>{setComposerOpen(true);const parts=selectedCalendarDay.split('-').map(Number);setQuickDueAt(zonedJalaliToDate(parts[0],parts[1],parts[2],9,0));setQuickAllDay(true);setQuickDateSource('manual');setShowQuickPicker(true);}} /></section></div>}
    <button type="button" onClick={()=>goToSection('scheduled')} className="reminders-calendar-all-link"><CalendarClock size={18}/>{t('نمایش همهٔ موارد برنامه‌ریزی‌شده')}<ChevronLeft size={16}/></button>
  </section> : (  <section className="reminders-route-screen reminders-list-screen mx-auto max-w-6xl px-2 sm:px-4 pt-2 sm:pt-5">
   <header className="reminders-standalone-header sticky top-0 z-20 rounded-3xl border app-border bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] backdrop-blur-xl px-3 py-3 shadow-sm">
    <div className="flex items-center gap-2"><button type="button" onClick={()=>goToSection('home')} className="reminders-route-back" aria-label={t('بازگشت به خانه')}><ChevronRight size={19}/></button><img src="/pwa/reminders-icon.svg" className="reminders-brand-icon" alt="" /><div className="flex-1 min-w-0"><h1 className="text-2xl sm:text-3xl font-black">{currentSection==='day'&&selectedDayDate?formatReminderDate(selectedDayDate,language):t(SECTION_TITLE[currentSection])}</h1><div className="text-xs app-muted mt-1">{reminderNumber(query.data?.count??0,language)}</div></div><button type="button" onClick={openComposer} className="reminders-header-add" aria-label={t('یادآور جدید')}><Plus size={18}/><span>{t('یادآور جدید')}</span></button><button type="button" onClick={()=>goToSection('search')} className="min-w-11 min-h-11 rounded-xl border app-border bg-[var(--surface-2)]" title={t('جست‌وجو')} aria-label={t('جست‌وجو')}><Search size={18}/></button><button onClick={()=>void openPush()} className="reminders-header-secondary-action min-w-11 min-h-11 rounded-xl border app-border bg-[var(--surface-2)]" title={t('اعلان‌ها')} aria-label={t('تنظیم اعلان‌ها')}><Bell size={18}/></button><button onClick={()=>{void query.refetch();void statsQuery.refetch()}} className="reminders-header-secondary-action min-w-11 min-h-11 rounded-xl border app-border bg-[var(--surface-2)]" title={t('تازه‌سازی')} aria-label={t('تازه‌سازی یادآورها')}><RefreshCw size={17} className={query.isFetching?'animate-spin':''}/></button><button type="button" onClick={()=>setLanguage(x=>x==='fa'?'en':'fa')} className="reminders-language-switch" aria-label={language==='fa'?'Switch to English':'تغییر زبان به فارسی'}>{language==='fa'?'EN':'فا'}<Languages size={15}/></button><button onClick={()=>window.location.assign(window.location.hostname==='reminders.darbandicommercial.ir'?'https://darbandicommercial.ir/':'/')} className="reminders-return-button min-w-11 min-h-11 rounded-xl border app-border bg-[var(--surface-2)]" title={t('بازگشت به سامانه')} aria-label={t('بازگشت به سامانه')}><ExternalLink size={17}/></button></div>
    {isSearchPage?<div className="reminders-page-searchbar mt-3"><Search size={18}/><input id="reminders-page-search" autoFocus value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder={t('نام یادآور، محموله، پرونده یا یادداشت...')} aria-label={t('جست‌وجوی یادآورها')}/>{search&&<button type="button" onClick={()=>{setSearch('');setPage(0)}} aria-label={t('پاک‌کردن جست‌وجو')}><X size={17}/></button>}</div>:<button type="button" onClick={()=>goToSection('search')} className="reminders-search-launcher mt-3"><Search size={17}/><span>{t('جستجو در یادآورها...')}</span><kbd>/</kbd></button>}
    <div className="reminders-status-filters flex gap-2 overflow-x-auto mt-3 pb-1">{(['today','scheduled','overdue','all','done','assigned','undated'] as Filter[]).map(f=><button key={f} onClick={()=>goToSection(f)} className={'shrink-0 min-h-10 rounded-xl px-3 text-xs font-bold '+(filter===f?'bg-[var(--primary)] text-white':'bg-[var(--surface-2)] border app-border')}>{t(f==='scheduled'?'برنامه':f==='assigned'?'به من':f==='undated'?'بی‌زمان':filterLabel[f])}</button>)}</div>
    <div className="reminders-kind-filters flex gap-2 overflow-x-auto mt-2 pb-1">{kinds.map(([k,label])=><button key={k} onClick={()=>goToSection(kind===k?'all':categoryRoute(k))} className={'shrink-0 min-h-9 rounded-full px-3 text-xs '+(kind===k?'bg-[var(--text)] text-[var(--surface)]':'border app-border bg-[var(--surface)]')}>{t(label)}</button>)}</div>
   </header>

   {statsQuery.isError&&<div className="mt-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-sm"><div>{errorFa(statsQuery.error)}</div><button onClick={()=>void statsQuery.refetch()} className="mt-2 min-h-10 rounded-xl border app-border px-3 font-bold">تلاش دوباره</button></div>}

   {selectedReminders.length>0&&<div className="reminder-bulk-toolbar sticky top-[178px] z-10 mt-3 rounded-2xl border app-border bg-[var(--surface)] p-3 shadow-sm" role="toolbar" aria-label={t('عملیات گروهی')} aria-busy={bulkAction!==null}>
    <div className="flex items-center justify-between gap-2">
     <div className="flex min-w-0 items-center gap-2">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border app-border bg-[var(--surface-2)]"><CheckCircle2 size={18}/></span>
      <span className="min-w-0 text-sm font-bold">{reminderNumber(selectedReminders.length,language)} {t(language==='fa'?'مورد انتخاب شده':selectedReminders.length===1?'مورد انتخاب شده':'موارد انتخاب شده')}</span>
      {bulkAction&&<span className="inline-flex shrink-0 items-center gap-1 text-xs app-muted"><RefreshCw size={13} className="animate-spin"/>{t('در حال انجام عملیات…')}</span>}
     </div>
     <button type="button" onClick={()=>setSelected([])} disabled={bulkAction!==null} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl border app-border px-2 sm:px-3 text-xs font-semibold disabled:opacity-50" aria-label={t('پاک‌کردن انتخاب')} title={t('پاک‌کردن انتخاب')}><X size={15}/><span className="hidden sm:inline">{t('پاک‌کردن انتخاب')}</span></button>
    </div>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
     <button type="button" onClick={()=>setSelected(current=>areAllVisibleReminderIdsSelected(current,visibleSelectableIds)?deselectVisibleReminderIds(current,visibleSelectableIds):selectVisibleReminderIds(current,visibleSelectableIds))} disabled={bulkAction!==null||visibleSelectableIds.length===0} aria-pressed={allVisibleSelected} className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border app-border px-3 text-xs font-semibold transition hover:bg-[var(--surface-2)] disabled:opacity-50 sm:col-span-1"><CheckCircle2 size={16}/>{t(allVisibleSelected?'لغو انتخاب موارد این صفحه':'انتخاب همهٔ موارد این صفحه')}</button>
     <button type="button" onClick={bulkDone} disabled={bulkAction!==null||selectedReminders.every(item=>item.status==='done')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{bulkAction==='complete'?<RefreshCw size={15} className="animate-spin"/>:<Check size={16}/>} {t('تکمیل موارد')}</button>
     <button type="button" onClick={bulkSnooze} disabled={bulkAction!==null||selectedReminders.every(item=>item.status==='done')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border app-border px-3 text-xs font-semibold transition hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-50">{bulkAction==='snooze'?<RefreshCw size={15} className="animate-spin"/>:<Clock3 size={16}/>} {t('تعویق ۱۰ دقیقه')}</button>
     <button type="button" onClick={bulkDismiss} disabled={bulkAction!==null} className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3 text-xs font-semibold text-red-600 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1">{bulkAction==='remove'?<RefreshCw size={15} className="animate-spin"/>:<Trash2 size={16}/>} {t('حذف از فهرست')}</button>
    </div>
   </div>}

   {query.isPending&&<div className="space-y-2 mt-3">{Array.from({length:5},(_,i)=><div key={i} className="h-24 rounded-2xl bg-[var(--surface-2)] animate-pulse border app-border"/>)}</div>}
   {query.isError&&<div className="mt-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm"><div>{errorFa(query.error)}</div><button onClick={()=>void query.refetch()} className="mt-2 min-h-10 rounded-xl border app-border px-3 font-bold">بارگذاری دوباره</button></div>}

   <div className="mt-3 space-y-5">
    {groups.map(group=><section key={group.label}><div className="px-2 mb-2 text-sm font-black">{group.label}</div><div className="space-y-2">{group.rows.map(r=><article key={r.id} onPointerDown={event=>onCardPointerDown(r.id,event)} onPointerMove={onCardPointerMove} onPointerUp={event=>onCardPointerUp(r,event)} onPointerCancel={onCardPointerCancel} onContextMenu={event=>event.preventDefault()} className={'reminder-card relative rounded-2xl border app-border bg-[var(--surface)] p-3 transition '+(selected.includes(r.id)?'ring-2 ring-[var(--primary)] ':'')} style={{contentVisibility:'auto',containIntrinsicSize:'0 96px'}}>
      <div className="flex items-start gap-3"><button aria-label={r.status==='done'?'بازگرداندن':'انجام شد'} onClick={()=>toggleDone(r)} disabled={completeReminder.isPending&&completeReminder.variables?.id===r.id} aria-busy={completeReminder.isPending&&completeReminder.variables?.id===r.id} className={'min-w-11 min-h-11 rounded-xl grid place-items-center border app-border disabled:opacity-60 '+(r.status==='done'?'bg-emerald-600 text-white':'bg-[var(--surface-2)]')}>{r.status==='done'?<Check size={18}/>:completeReminder.isPending&&completeReminder.variables?.id===r.id?<RefreshCw size={17} className="animate-spin"/>:<span className="w-5 h-5 rounded-full border-2 border-current"/>}</button>
       <div className="flex-1 min-w-0"><button type="button" onClick={e=>{e.stopPropagation();setExpandedReminderId(id=>id===r.id?null:r.id)}} aria-expanded={expandedReminderId===r.id} className={'w-full flex items-start justify-between gap-2 text-right font-black text-sm leading-6 '+(r.status==='done'?'line-through opacity-60':'')}><span data-user-content="true" dir="auto" className="min-w-0 flex-1 break-words">{r.title}</span><ChevronDown size={15} className={'mt-1 shrink-0 app-muted transition-transform '+(expandedReminderId===r.id?'rotate-180':'')}/></button><div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] app-muted"><span className={!r.due_at?'is-undated':''}>{r.due_at?<><Clock3 size={12} className="inline me-1"/>{r.all_day?formatReminderDate(new Date(r.due_at),language):formatReminderRelative(new Date(r.due_at),language)+' · '+formatReminderDateTime(new Date(r.due_at),language)}</>:<><CalendarClock size={12} className="inline me-1"/>{t('بدون سررسید')}</>}</span>{expandedReminderId===r.id&&<><span>{priorityLabel[r.priority]}</span><span>{kinds.find(x=>x[0]===r.kind)?.[1]??'سایر'}</span>{r.recurrence_rule&&<span><Repeat2 size={12} className="inline me-1"/>{t('تکرارشونده')}</span>}{r.assignee_id&&r.assignee_id===user?.id&&<span>به من</span>}</>}</div>{reminderShipmentId(r)&&<button type="button" onClick={e=>{e.stopPropagation();navigate('/operations?shipmentId='+encodeURIComponent(reminderShipmentId(r)!));}} className="mt-2 flex w-full min-w-0 items-center gap-2 rounded-xl border border-[var(--primary)]/20 bg-[var(--primary)]/5 px-3 py-2 text-right text-xs text-[var(--primary)]" aria-label="بازکردن محموله مرتبط"><Users size={15} className="shrink-0"/><span className="min-w-0 flex-1 break-words font-bold">{shipmentDisplayName(reminderShipmentId(r)!)}</span>{shipmentLabels[reminderShipmentId(r)!]?.display_name&&shipmentLabels[reminderShipmentId(r)!]?.bill_of_lading_no&&<small className="shrink-0 break-all opacity-80">بارنامه: {shipmentLabels[reminderShipmentId(r)!].bill_of_lading_no}</small>}<ArrowUpRight size={14} className="shrink-0"/></button>}{expandedReminderId===r.id&&(r.entity_type&&r.entity_id||r.case_id)&&r.entity_type!=='shipments'&&<button type="button" disabled={!reminderEntityHref(r)} onClick={e=>{e.stopPropagation();const href=reminderEntityHref(r);if(href)navigate(href);}} className="inline-flex items-center gap-1 text-[11px] mt-1 text-[var(--primary)] disabled:opacity-60 disabled:cursor-default" aria-label="رفتن به مورد مرتبط">{r.entity_type?entityTypeLabel[r.entity_type as ReminderEntityType]??'مورد مرتبط':r.case_id&&r.shipment_id?'پرونده و محموله مرتبط':r.case_id?'پرونده مرتبط':'مورد مرتبط'}{reminderEntityHref(r)&&<ArrowUpRight size={12}/>}</button>}{expandedReminderId===r.id&&r.notes&&<div data-user-content="true" dir="auto" className="text-xs app-muted mt-1 line-clamp-2">{r.notes}</div>}</div>
       <button type="button" onClick={e=>{e.stopPropagation();toggleSelected(r.id)}} disabled={r.id.startsWith('local-')||bulkAction!==null} className={'reminder-select-trigger min-w-11 min-h-11 rounded-xl border app-border grid place-items-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] '+(selected.includes(r.id)?'bg-[var(--primary)] text-white border-[var(--primary)]':'bg-[var(--surface-2)] hover:bg-[var(--surface)]')} aria-pressed={selected.includes(r.id)} aria-label={t(selected.includes(r.id)?'لغو انتخاب':'انتخاب یادآور')} title={t(selected.includes(r.id)?'لغو انتخاب':'انتخاب یادآور')}>{selected.includes(r.id)?<CheckCircle2 size={18}/>:<Circle size={18}/>}</button><button type="button" onClick={e=>openCardMenu(r.id,e)} disabled={r.id.startsWith('local-')} className="reminder-overflow-trigger min-w-11 min-h-11 rounded-xl border app-border bg-[var(--surface-2)]" aria-haspopup="menu" aria-expanded={menuId===r.id} aria-label={t('گزینه‌های یادآور')}><MoreHorizontal size={20}/></button>
      </div>
     </article>)}</div></section>)}
   </div>
   {!query.isPending&&!query.isError&&!groups.length&&<div className="reminders-empty-state mt-5 rounded-3xl border app-border bg-[var(--surface)] p-6 sm:p-10 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--surface-2)] border app-border"><Bell size={26} className="app-muted"/></span><div className="mt-3 text-base font-black">{search.trim()||kind?'در این جستجو یا دسته‌بندی یادآوری پیدا نشد':filter==='today'?'برای امروز یادآوری ثبت نشده است':filter==='scheduled'?'یادآوری برنامه‌ریزی‌شده‌ای وجود ندارد':filter==='overdue'?'مورد معوقی برای نمایش وجود ندارد':filter==='done'?'یادآور انجام‌شده‌ای پیدا نشد':filter==='assigned'?'یادآوری واگذارشده‌ای پیدا نشد':'هنوز یادآوری قابل‌نمایشی وجود ندارد'}</div><button type="button" onClick={()=>{setFilter('all');setKind(null);setSearch('');setPage(0)}} className="mt-4 min-h-11 rounded-xl bg-[var(--primary)] px-4 font-bold text-white">نمایش همهٔ یادآورها</button></div>}
   <div className="flex items-center justify-between mt-5 pb-10"><button disabled={page===0} onClick={()=>setPage(x=>x-1)} className="min-h-11 px-3 rounded-xl border app-border disabled:opacity-40"><ChevronRight size={17}/></button><span className="text-xs app-muted">{reminderNumber(page+1,language)} از {reminderNumber(totalPages,language)}</span><button disabled={page+1>=totalPages} onClick={()=>setPage(x=>x+1)} className="min-h-11 px-3 rounded-xl border app-border disabled:opacity-40"><ChevronLeft size={17}/></button></div>
  </section>  )}

  <form onSubmit={submitComposer} onClick={e=>{if(e.target===e.currentTarget)setComposerOpen(false)}} className={"reminders-composebar fixed inset-0 z-[150] "+(composerOpen?"is-open":"")} role="dialog" aria-modal="true" aria-label={t('یادآور جدید')}>
   <div className="reminders-compose-sheet" onClick={e=>e.stopPropagation()}>
    <div className="reminders-compose-heading"><span className="reminders-compose-icon"><Sparkles size={19}/></span><div className="flex-1 min-w-0"><h2>{t('ثبت هوشمند')}</h2></div><button type="button" onClick={()=>setComposerOpen(false)} className="reminder-header-icon" aria-label={t('بستن فرم')}><X size={19}/></button></div>
    <textarea id="reminder-quick-input" rows={2} value={composer} onChange={e=>changeComposer(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setComposerOpen(false)}} placeholder={t('مثلاً: فردا ساعت ۹ صبح پیگیری ترخیص کوتاژ ۱۲۳')} className="reminders-smart-input" enterKeyHint="done"/>{speechMessage&&<div role="status" className="reminders-speech-message">{speechMessage}<button type="button" onClick={()=>setSpeechMessage('')} aria-label="بستن پیام"><X size={14}/></button></div>}
     <details open={Boolean(quickShipmentSearch||quickShipment)} className="mt-2 rounded-xl border app-border bg-[var(--surface-2)] p-2.5"><summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm font-bold"><Users size={16}/><span>اتصال به محموله</span><span className="mr-auto app-muted font-normal truncate max-w-[55%]">{quickShipment?quickShipment.label:'انتخاب محموله (اختیاری)'}</span></summary><div className="mt-2">{quickShipment?<div className="reminders-shipment-selected"><span className="reminders-shipment-selected-icon"><CheckCircle2 size={18}/></span><span className="reminders-shipment-selected-copy" data-user-content="true" dir="auto"><strong className="reminders-shipment-selected-name">{quickShipment.label}</strong>{quickShipment.billOfLadingNo&&<small className="reminders-shipment-selected-bl">شماره بارنامه: {quickShipment.billOfLadingNo}</small>}<small className="reminders-shipment-selected-status">محموله به یادآور متصل است</small></span><button type="button" onClick={()=>{setQuickShipment(null);setQuickShipmentError('');}} className="reminders-shipment-selected-remove" aria-label="حذف پیوند محموله"><X size={15}/></button></div>:<><input value={quickShipmentSearch} onChange={e=>void searchQuickShipments(e.target.value)} placeholder="نام محموله یا شماره بارنامه" aria-label="جستجوی محموله برای یادآور" className="min-h-11 w-full rounded-xl border app-border bg-[var(--surface)] px-3 text-sm outline-none"/>{quickShipmentBusy&&<div className="mt-2 text-xs app-muted">در حال جستجوی محموله…</div>}{quickShipmentResults.length>0&&<div className="mt-2 max-h-56 space-y-2 overflow-y-auto overscroll-contain">{quickShipmentResults.map(x=><button type="button" key={x.id} onClick={()=>{setQuickShipment(x);setQuickShipmentSearch('');setQuickShipmentResults([]);setQuickShipmentError('');}} className="reminders-shipment-search-result"><span className="reminders-shipment-search-result-icon"><Users size={16}/></span><span className="reminders-shipment-search-result-copy" data-user-content="true" dir="auto"><strong className="reminders-shipment-search-result-name">{x.label}</strong>{x.billOfLadingNo&&<small className="reminders-shipment-search-result-bl">شماره بارنامه: {x.billOfLadingNo}</small>}</span><Plus size={17} className="reminders-shipment-search-result-action"/></button>)}</div>}{quickShipmentSearch.trim().length>=2&&!quickShipmentBusy&&!quickShipmentError&&!quickShipmentResults.length&&<div className="mt-2 rounded-xl border app-border px-3 py-3 text-xs app-muted">محموله‌ای با این نام یا شماره بارنامه پیدا نشد.</div>}{quickShipmentError&&<div role="status" className="mt-2 text-xs text-amber-700">{quickShipmentError}</div>}</>}</div></details>
    {preview&&<div className="reminders-smart-preview"><span className="reminders-preview-title"><Sparkles size={14}/>{t('پیش‌نمایش هوشمند')}</span><strong data-user-content="true" dir="auto">{preview.title}</strong><div className="reminders-preview-meta"><span>{t(priorityLabel[preview.priority])}</span><span>{t(kinds.find(x=>x[0]===preview.kind)?.[1]??'سایر')}</span><span><CalendarClock size={13}/>{quickDueAt?(quickAllDay?formatReminderDate(quickDueAt,language):formatReminderDateTime(quickDueAt,language)):t('بدون سررسید')}</span></div></div>}
    <div className="reminders-compose-actions"><button type="button" onClick={()=>{if(!quickDueAt)setQuickAllDay(true);setShowQuickPicker(true);}} className="reminders-date-control"><CalendarDays size={17}/><span>{quickDueAt?formatReminderDateTime(quickDueAt,language):t('افزودن سررسید')}</span><ChevronDown size={14}/></button>{quickDueAt&&<button type="button" onClick={()=>{setQuickDueAt(null);setQuickDateSource(null);setQuickAllDay(true)}} className="reminders-clear-date" aria-label={t('پاک‌کردن تاریخ')}><X size={16}/></button>}<button type="button" onClick={()=>recording?stopDictation():startDictation()} className="reminders-mic-control" aria-label={language==='fa'?(recording?'پایان دیکته صوتی':'شروع دیکته صوتی'):(recording?'Stop voice dictation':'Start voice dictation')} title={language==='fa'?(recording?'برای پایان دوباره لمس کنید':'شروع دیکته صوتی'):(recording?'Tap again to stop':'Start voice dictation')} data-recording={recording?'true':'false'}>{recording?<MicOff size={18}/>:<Mic size={18}/>}</button><button type="submit" disabled={!composer.trim()||create.isPending} className="reminders-submit-button">{create.isPending?<RefreshCw size={17} className="animate-spin"/>:<Send size={17}/>}<span>{create.isPending?t('در حال ثبت…'):t('ثبت یادآور')}</span></button></div>
   </div>
  </form>

  {/* Global AppShell bottom tabs replace the old reminders-only nav; quick-add remains in the page header. */}
  
  {menuReminder&&menuPosition&&<><button type="button" className="reminder-menu-scrim" onClick={closeCardMenu} aria-label={t('بستن')}/><div role="menu" className="reminder-overflow-menu" style={{top:menuPosition.top,left:menuPosition.left,width:menuPosition.width}}>
    <button type="button" role="menuitem" onClick={()=>{snooze(menuReminder,10);closeCardMenu()}}><Clock3 size={17}/><span>{t('۱۰ دقیقه بعد')}</span></button>
    <button type="button" role="menuitem" onClick={()=>{snooze(menuReminder,60);closeCardMenu()}}><Clock3 size={17}/><span>{t('۱ ساعت بعد')}</span></button>
    <button type="button" role="menuitem" onClick={()=>{update.mutate({id:menuReminder.id,patch:{snoozed_until:tomorrow().toISOString(),snooze_count:menuReminder.snooze_count+1}});closeCardMenu()}}><CalendarClock size={17}/><span>{t('فردا ۹ صبح')}</span></button>
    <button type="button" role="menuitem" onClick={()=>{softDelete(menuReminder);closeCardMenu()}} className="is-danger"><Trash2 size={17}/><span>{t('حذف از فهرست')}</span></button>
    <button type="button" role="menuitem" onClick={()=>{setEditor(menuReminder);closeCardMenu()}}><ArrowUpRight size={17}/><span>{t('ویرایش')}</span></button>
   </div></>}

  {editor&&<ReminderEditor reminder={editor} language={language} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);void qc.invalidateQueries({queryKey:['reminders']});void qc.invalidateQueries({queryKey:['reminder-overview']});void qc.invalidateQueries({queryKey:['reminder-calendar']})}} onPicker={()=>setShowPicker(true)}/>}
  {showPicker&&editor&&<JalaliDateTimePicker value={editor.due_at?new Date(editor.due_at):new Date()} language={language} onChange={d=>setEditor({...editor,due_at:d.toISOString()})} allDay={editor.all_day} onAllDayChange={v=>{const j=toJalali(new Date(editor.due_at??Date.now()));setEditor({...editor,all_day:v,...(v?{due_at:zonedJalaliToDate(j.year,j.month,j.day,9,0).toISOString()}:{})})}} onClear={()=>{setEditor({...editor,due_at:null,all_day:false});setShowPicker(false)}} onApply={()=>setShowPicker(false)} onClose={()=>setShowPicker(false)}/>}
  {showQuickPicker&&<JalaliDateTimePicker value={quickDueAt??new Date()} language={language} onChange={d=>{setQuickDueAt(d);setQuickDateSource('manual')}} allDay={quickAllDay} onAllDayChange={setQuickAllDay} onClear={()=>{setQuickDueAt(null);setQuickDateSource(null);setQuickAllDay(true);setShowQuickPicker(false)}} onApply={()=>setShowQuickPicker(false)} onClose={()=>setShowQuickPicker(false)}/>}
  {pushOpen&&<PushSettings allowed={pushAllowed} devices={pushDevices} busy={pushBusy} language={language} onClose={()=>setPushOpen(false)} setBusy={setPushBusy} reloadDevices={async()=>setPushDevices(await listPushDevices())}/>}
  {toast&&<div role="status" aria-live="polite" className="fixed bottom-24 left-3 right-3 md:left-auto md:right-6 md:w-[360px] z-[200] rounded-2xl border app-border bg-[var(--surface)] p-3 shadow-xl flex items-center gap-3"><div className="min-w-0 flex-1 text-sm leading-6">{toast.text}</div>{toast.undo&&<button type="button" onClick={()=>{toast.undo?.();setToast(null)}} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-white"><Undo2 size={14}/>{t('بازگردانی')}</button>}<button type="button" onClick={()=>setToast(null)} aria-label={t('بستن')} className="grid min-w-11 min-h-11 shrink-0 place-items-center rounded-xl border app-border"><X size={15}/></button></div>}
  <button type="button" className="reminders-mobile-fab" onClick={openComposer} aria-label={t('یادآور جدید')} title={t('یادآور جدید')}><Plus size={30}/></button>
 </main></ReminderLocaleTree>
};


const SelectedCalendarDayPanel:React.FC<{selectedKey:string;organizationId:string|null;language:ReminderLanguage;onAdd:()=>void}>=({selectedKey,organizationId,language,onAdd})=>{
 const t=(value:string)=>reminderText(value,language);
 const [year,month,day]=selectedKey.split('-').map(Number);
 const [expandedId,setExpandedId]=useState<string|null>(null);
 const valid=Number.isInteger(year)&&month>=1&&month<=12&&day>=1&&day<=31;
 const dayInfo=useMemo(()=>valid?getIranCalendarDayInfo(year,month,day):null,[valid,year,month,day]);
 const range=useMemo(()=>{if(!valid)return null;const start=zonedJalaliToDate(year,month,day,0,0,0);const next=toJalali(addJalaliDays(zonedJalaliToDate(year,month,day,12,0,0),1));return{start,end:zonedJalaliToDate(next.year,next.month,next.day,0,0,0)};},[valid,year,month,day]);
 const query=useQuery<Reminder[]>({queryKey:['reminder-selected-calendar-day',organizationId,selectedKey],enabled:Boolean(organizationId&&range),staleTime:15000,queryFn:async()=>{if(!organizationId||!range)return[];if(usesD1OperationalModules()){const params=new URLSearchParams({filter:'day',limit:'500',offset:'0',dayStart:range.start.toISOString(),dayEnd:range.end.toISOString()});const payload=await d1OperationalRequest<{rows?:Reminder[]}>('/api/reminders?'+params.toString());return payload.rows??[];}const {data,error}=await supabase.from('operational_reminders').select('*').eq('organization_id',organizationId).is('deleted_at',null).gte('due_at',range.start.toISOString()).lt('due_at',range.end.toISOString()).order('due_at',{ascending:true});if(error)throw error;return (data??[]) as Reminder[];}});
  const linkedIds=useMemo(()=>Array.from(new Set((query.data??[]).map(item=>item.shipment_id).filter((id):id is string=>Boolean(id)))),[query.data]);
  const dayShipmentLabels=useQuery<Record<string,LinkedShipmentSummary>>({queryKey:['reminder-selected-day-shipments',organizationId,linkedIds.join(',')],enabled:Boolean(organizationId&&linkedIds.length),staleTime:60_000,queryFn:async()=>{if(!organizationId||!linkedIds.length)return{};if(usesD1OperationalModules()){const params=new URLSearchParams({ids:linkedIds.slice(0,100).join(',')});const payload=await d1OperationalRequest<{items?:Array<{id:string;display_name:string|null;bill_of_lading_no:string|null}>}>('/api/shipments/labels?'+params.toString());return(payload.items??[]).reduce<Record<string,LinkedShipmentSummary>>((acc,row)=>{acc[row.id]={display_name:row.display_name,bill_of_lading_no:row.bill_of_lading_no};return acc;},{});}const {data,error}=await supabase.from('shipments').select('id,display_name,bill_of_lading_no').eq('organization_id',organizationId).in('id',linkedIds);if(error)throw error;return(data??[]).reduce<Record<string,LinkedShipmentSummary>>((acc,row)=>{const item=row as {id:string;display_name:string|null;bill_of_lading_no:string|null};acc[item.id]={display_name:item.display_name,bill_of_lading_no:item.bill_of_lading_no};return acc;},{});}});
 const displayDate=valid?formatReminderDate(zonedJalaliToDate(year,month,day,12,0,0),language):selectedKey;
 const gregorianDate=valid?toGregorian(year,month,day):null;
 const weekdayLabel:Record<string,string>={Sat:'شنبه',Sun:'یکشنبه',Mon:'دوشنبه',Tue:'سه‌شنبه',Wed:'چهارشنبه',Thu:'پنجشنبه',Fri:'جمعه'};
 return <section className="reminders-selected-day-panel" aria-live="polite">
  <div className="reminders-selected-day-heading"><div><span className="reminders-selected-day-eyebrow"><CalendarDays size={14}/>{t('جزئیات روز انتخاب‌شده')}</span><h2>{displayDate}</h2>{gregorianDate&&<small className="reminders-calendar-selected-gregorian">{reminderNumber(gregorianDate.gd,language)} {(language==='fa'?['','ژانویه','فوریه','مارس','آوریل','مه','ژوئن','ژوئیه','اوت','سپتامبر','اکتبر','نوامبر','دسامبر']:['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[gregorianDate.gm]} {reminderYear(gregorianDate.gy,language)}</small>}<p>{dayInfo?(weekdayLabel[dayInfo.weekday]??dayInfo.weekday):''}</p></div><button type="button" onClick={onAdd}><Plus size={16}/><span>{t('افزودن یادآور')}</span></button></div>
  {(dayInfo?.holiday||dayInfo?.observance||dayInfo?.isFriday)&&<div className="reminders-selected-observance"><span className="reminders-observance-mark"><CalendarClock size={17}/></span><div><strong>{dayInfo.holiday?.title??dayInfo.observance??'جمعه؛ تعطیل هفتگی'}</strong><small>{dayInfo.holiday?'تعطیل رسمی':dayInfo.observance?'مناسبت تقویمی':'تعطیل هفتگی'}{dayInfo.observance&&dayInfo.holiday?' · '+dayInfo.observance:''}</small></div></div>}
  <div className="reminders-selected-day-list"><div className="reminders-selected-day-list-title"><strong>{t('یادآورهای این روز')}</strong><span>{reminderNumber(query.data?.length??0,language)}</span></div>
   {query.isPending?<div className="reminders-selected-day-empty">در حال بارگذاری…</div>:query.isError?<div className="reminders-selected-day-empty" role="status">بارگذاری یادآورهای این روز انجام نشد. اتصال و دسترسی را بررسی کنید.</div>:query.data?.length?query.data.map(item=><button type="button" key={item.id} className={'reminders-selected-day-item '+(expandedId===item.id?'is-expanded':'')} onClick={()=>setExpandedId(id=>id===item.id?null:item.id)} aria-expanded={expandedId===item.id}><span className={'reminders-selected-day-check '+(item.status==='done'?'is-done':'')}>{item.status==='done'?<Check size={14}/>:<Clock3 size={14}/>}</span><span className="reminders-selected-day-copy"><strong>{item.title}</strong><small>{item.due_at?formatReminderDateTime(new Date(item.due_at),language):t('بدون ساعت')} · {item.status==='done'?'انجام‌شده':'باز'}</small>{reminderShipmentId(item)&&<small className="mt-1 inline-flex items-center gap-1 text-[var(--primary)]"><Users size={12}/>{dayShipmentLabels.data?.[reminderShipmentId(item)!]?.display_name?.trim()||dayShipmentLabels.data?.[reminderShipmentId(item)!]?.bill_of_lading_no||'محموله پیوندشده'}{dayShipmentLabels.data?.[reminderShipmentId(item)!]?.display_name&&dayShipmentLabels.data?.[reminderShipmentId(item)!]?.bill_of_lading_no?' · بارنامه '+dayShipmentLabels.data[reminderShipmentId(item)!].bill_of_lading_no:''}</small>}{expandedId===item.id&&<span className="reminders-selected-day-details">{item.notes||item.description||'برای این یادآور توضیح بیشتری ثبت نشده است.'}<span>{t(priorityLabel[item.priority])} · {t(kinds.find(k=>k[0]===item.kind)?.[1]??'سایر')}</span></span>}</span><ChevronDown size={16} className="reminders-selected-day-chevron"/></button>):<div className="reminders-selected-day-empty"><CalendarDays size={21}/><strong>{t('یادآوری برای این روز ثبت نشده است')}</strong><span>{t('می‌توانید از دکمهٔ بالا یادآور تازه‌ای برای همین تاریخ بسازید.')}</span></div>}
  </div>
 </section>;
};

const ReminderEditor:React.FC<{reminder:Reminder;language:ReminderLanguage;onClose:()=>void;onSaved:()=>void;onPicker:()=>void}>=({reminder,language,onClose,onSaved,onPicker})=>{
 const t=(value:string)=>reminderText(value,language);const {profile}=useAuth();
 const [title,setTitle]=useState(reminder.title),[notes,setNotes]=useState(reminder.notes??''),[priority,setPriority]=useState(reminder.priority),[kind,setKind]=useState(reminder.kind),[visibility,setVisibility]=useState(reminder.visibility),[recurrence,setRecurrence]=useState(reminder.recurrence_rule??''),[offsets,setOffsets]=useState<number[]>(reminder.alarm_offsets_min?.length?reminder.alarm_offsets_min:[0]),[tagText,setTagText]=useState(reminder.tags.join(' ')),[items,setItems]=useState<Array<{id:string;title:string;is_done:boolean}>>([]),[check,setCheck]=useState(''),[saving,setSaving]=useState(false),[formError,setFormError]=useState(''),[checklistBusy,setChecklistBusy]=useState(false),[checklistError,setChecklistError]=useState(''),[assigneeId,setAssigneeId]=useState(reminder.assignee_id??''),[people,setPeople]=useState<Array<{id:string;full_name:string;role:string}>>([]),[entitySearch,setEntitySearch]=useState(''),[entity,setEntity]=useState<ReminderEntitySelection|null>(()=>reminder.entity_type&&reminder.entity_id?{type:reminder.entity_type,id:reminder.entity_id,label:'موجودیت پیوندشده',caseId:reminder.case_id,shipmentId:reminder.shipment_id}:reminder.shipment_id?{type:'shipments',id:reminder.shipment_id,label:'محموله مرتبط',caseId:reminder.case_id,shipmentId:reminder.shipment_id}:reminder.case_id?{type:'cases',id:reminder.case_id,label:'پرونده مرتبط',caseId:reminder.case_id,shipmentId:null}:null),[entityResults,setEntityResults]=useState<ReminderEntitySelection[]>([]),[entityError,setEntityError]=useState(''),[entityCleared,setEntityCleared]=useState(false);
 useEffect(()=>{let active=true;void(async()=>{try{if(usesD1OperationalModules()){const people=await d1OperationalRequest<{people?:Array<{id:string;full_name:string|null;role:string}>}>('/api/reminders/assignees');if(active)setPeople((people.people??[]).map(p=>({id:p.id,full_name:p.full_name||'کاربر',role:p.role})));}else{const {data}=await supabase.from('profiles').select('id,full_name,role').eq('is_active',true).neq('role','client').order('full_name');if(active)setPeople((data??[]) as Array<{id:string;full_name:string;role:string}>);}}catch{/* Keep the editor usable if the optional assignee directory is unavailable. */}})();if(!reminder.id)return()=>{active=false;};void(async()=>{try{if(usesD1OperationalModules()){const result=await d1OperationalRequest<{items?:Array<{id:string;title:string;is_done:boolean|number}>}>('/api/reminders/'+encodeURIComponent(reminder.id)+'/checklist');if(active)setItems((result.items??[]).map(item=>({...item,is_done:Boolean(item.is_done)})));}else{const {data}=await supabase.from('reminder_checklist_items').select('id,title,is_done').eq('reminder_id',reminder.id).order('position');if(active)setItems((data??[]) as Array<{id:string;title:string;is_done:boolean}>);}}catch(error){if(active)setChecklistError(errorFa(error));}})();return()=>{active=false;};},[reminder.id]);
 const save=async()=>{
  const titleError=validateReminderTitle(title);
  if(titleError){setFormError(titleError);return;}
  if(!reminder.id){setFormError('یادآور هنوز شناسهٔ ذخیره‌شده ندارد؛ ابتدا آن را ثبت کنید.');return;}
  setSaving(true);setFormError('');
  try{
   const patch={title:title.trim(),notes:notes.trim()||null,due_at:reminder.due_at,all_day:reminder.all_day,timezone:reminder.timezone||'Asia/Tehran',priority,kind,visibility,assignee_id:assigneeId||null,entity_type:entity?.type??null,entity_id:entity?.id??null,...(entity?{case_id:entity.type==='cases'?entity.id:(entity.caseId!==undefined?entity.caseId:reminder.case_id),shipment_id:entity.type==='shipments'?entity.id:(entity.shipmentId!==undefined?entity.shipmentId:reminder.shipment_id)}:entityCleared?{case_id:null,shipment_id:null}:{}),alarm_offsets_min:offsets,recurrence_rule:recurrence.trim()?recurrence.trim():null,tags:parseReminderTags(tagText)};
   if(usesD1OperationalModules())await d1OperationalRequest('/api/reminders/'+encodeURIComponent(reminder.id),{method:'PATCH',body:d1JsonBody(patch)});
   else{const {data,error}=await supabase.from('operational_reminders').update(patch).eq('id',reminder.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('یادآور تغییر نکرد');}
   onSaved();
  }catch(error){setFormError(errorFa(error));}
  finally{setSaving(false);}
 };
 const addCheck=async()=>{
  if(!check.trim()||!reminder.id||checklistBusy)return;
  setChecklistBusy(true);setChecklistError('');
  try{
   let created:{id:string;title:string;is_done:boolean};
   if(usesD1OperationalModules()){const result=await d1OperationalRequest<{item:{id:string;title:string;is_done:boolean|number}}>('/api/reminders/'+encodeURIComponent(reminder.id)+'/checklist',{method:'POST',body:d1JsonBody({title:check.trim()})});created={...result.item,is_done:Boolean(result.item.is_done)};}
   else{const {data,error}=await supabase.from('reminder_checklist_items').insert({reminder_id:reminder.id,title:check.trim(),position:items.length}).select('id,title,is_done').single();if(error)throw error;if(!data)throw new Error('مورد چک‌لیست ذخیره نشد');created=data as {id:string;title:string;is_done:boolean};}
   setItems(current=>[...current,created]);setCheck('');
  }catch(error){setChecklistError(errorFa(error));}
  finally{setChecklistBusy(false);}
 };
 const toggleCheck=async(item:{id:string;title:string;is_done:boolean})=>{
  if(checklistBusy)return;
  const previous=item.is_done,next=!previous;
  setChecklistBusy(true);setChecklistError('');setItems(current=>current.map(i=>i.id===item.id?{...i,is_done:next}:i));
  try{
   if(usesD1OperationalModules())await d1OperationalRequest('/api/reminders/'+encodeURIComponent(reminder.id)+'/checklist/'+encodeURIComponent(item.id),{method:'PATCH',body:d1JsonBody({is_done:next})});
   else{const {data,error}=await supabase.from('reminder_checklist_items').update({is_done:next}).eq('id',item.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('یادآور تغییر نکرد');}
  }catch(error){setItems(current=>current.map(i=>i.id===item.id?{...i,is_done:previous}:i));setChecklistError(errorFa(error));}
  finally{setChecklistBusy(false);}
 };
 const removeCheck=async(id:string)=>{
  if(checklistBusy)return;
  const previousItems=items;
  if(!previousItems.some(item=>item.id===id))return;
  setChecklistBusy(true);setChecklistError('');setItems(current=>current.filter(item=>item.id!==id));
  try{
   if(usesD1OperationalModules())await d1OperationalRequest('/api/reminders/'+encodeURIComponent(reminder.id)+'/checklist/'+encodeURIComponent(id),{method:'DELETE'});
   else{const {data,error}=await supabase.from('reminder_checklist_items').delete().eq('id',id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('یادآور تغییر نکرد');}
  }catch(error){setItems(previousItems);setChecklistError(errorFa(error));}
  finally{setChecklistBusy(false);}
 };
 const recurrenceMode=recurrenceFrequency(recurrence);
 const recurrenceModeLabel:Record<ReminderRecurrenceFrequency,string>={none:'تکرار برای این یادآور خاموش است',daily:'تکرار هر روز فعال است',weekly:'تکرار هر هفته فعال است',monthly:'تکرار هر ماه فعال است',yearly:'تکرار هر سال فعال است'};
 const searchEntities=async(raw:string)=>{
  setEntitySearch(raw);setEntityError('');
  const q=raw.trim().replace(/[,()%_*]/g,' ').replace(/\s+/g,' ').trim();
  if(q.length<2){setEntityResults([]);return;}
  if(!profile?.organization_id){setEntityResults([]);setEntityError('سازمان فعال برای جستجوی موارد مرتبط پیدا نشد.');return;}
  try{
   if(usesD1OperationalModules()){
    const payload=await d1OperationalRequest<{items?:Array<{type:ReminderEntityType;id:string;label:string;caseId:string|null;shipmentId:string|null}>}>('/api/reminders/search-entities?q='+encodeURIComponent(q));
    setEntityResults((payload.items??[]).map(item=>({type:item.type,id:item.id,label:item.label,caseId:item.caseId,shipmentId:item.shipmentId})));
    return;
   }
   const org=profile.organization_id,pattern=(fields:string[])=>fields.map(f=>f+'.ilike.%'+q+'%').join(',');
   const [s,c,cd,sd,docs,inv,cl]=await Promise.all([
    supabase.from('shipments').select('id,display_name,bill_of_lading_no,case_id').eq('organization_id',org).or(pattern(['display_name','bill_of_lading_no'])).limit(4),
    supabase.from('cases').select('id,display_name,case_number,registration_order_no,proforma_no').eq('organization_id',org).or(pattern(['display_name','case_number','registration_order_no','proforma_no'])).limit(4),
    supabase.from('customs_documents').select('id,display_name,original_name,document_number,case_id,shipment_id').eq('organization_id',org).or(pattern(['display_name','original_name','document_number'])).limit(4),
    supabase.from('shipment_documents').select('id,document_name,original_file_name,shipment_id').eq('organization_id',org).or(pattern(['document_name','original_file_name'])).limit(4),
    supabase.from('documents').select('id,file_name,doc_type,case_id').eq('organization_id',org).ilike('file_name','%'+q+'%').limit(4),
    supabase.from('finance_invoices').select('id,invoice_no,client_id').eq('organization_id',org).ilike('invoice_no','%'+q+'%').limit(4),
    supabase.from('clients').select('id,name,economic_code,national_id').eq('organization_id',org).or(pattern(['name','economic_code','national_id'])).limit(4)
   ]);
   const results:ReminderEntitySelection[]=[];let failed=false;
   if(s.error)failed=true;else for(const x of (s.data??[]) as Array<{id:string;display_name:string|null;bill_of_lading_no:string|null;case_id:string|null}>)results.push({type:'shipments',id:x.id,label:x.display_name??x.bill_of_lading_no??'محموله',caseId:x.case_id,shipmentId:x.id});
   if(c.error)failed=true;else for(const x of (c.data??[]) as Array<{id:string;display_name:string|null;case_number:string|null;registration_order_no:string|null;proforma_no:string|null}>)results.push({type:'cases',id:x.id,label:x.display_name??(x.case_number?'پرونده '+x.case_number:x.registration_order_no?'ثبت سفارش '+x.registration_order_no:x.proforma_no?'پروفورما '+x.proforma_no:'پرونده'),caseId:x.id,shipmentId:null});
   if(cd.error)failed=true;else for(const x of (cd.data??[]) as Array<{id:string;display_name:string|null;original_name:string|null;document_number:string|null;case_id:string|null;shipment_id:string|null}>)results.push({type:'customs_documents',id:x.id,label:x.display_name??x.original_name??x.document_number??'سند گمرکی',caseId:x.case_id,shipmentId:x.shipment_id});
   if(sd.error)failed=true;else for(const x of (sd.data??[]) as Array<{id:string;document_name:string|null;original_file_name:string|null;shipment_id:string|null}>)results.push({type:'shipment_documents',id:x.id,label:x.document_name??x.original_file_name??'سند محموله',caseId:null,shipmentId:x.shipment_id});
   if(docs.error)failed=true;else for(const x of (docs.data??[]) as Array<{id:string;file_name:string;doc_type:string|null;case_id:string|null}>)results.push({type:'documents',id:x.id,label:x.file_name||x.doc_type||'سند پرونده',caseId:x.case_id,shipmentId:null});
   if(inv.error)failed=true;else for(const x of (inv.data??[]) as Array<{id:string;invoice_no:string|null;client_id:string|null}>)results.push({type:'finance_invoices',id:x.id,label:x.invoice_no?'فاکتور '+x.invoice_no:'فاکتور مالی',caseId:null,shipmentId:null});
   if(cl.error)failed=true;else for(const x of (cl.data??[]) as Array<{id:string;name:string;economic_code:string|null;national_id:string|null}>)results.push({type:'clients',id:x.id,label:x.name,caseId:null,shipmentId:null});
   setEntityResults(results);
   if(failed)setEntityError('برخی انواع مورد مرتبط به‌دلیل محدودیت دسترسی یا خطای جستجو نمایش داده نشدند.');
  }catch{setEntityResults([]);setEntityError('جستجوی موارد مرتبط انجام نشد؛ اتصال و دسترسی را بررسی کنید.');}
 };
 return <ReminderLocaleTree language={language}><div className="fixed inset-0 z-[160] bg-black/55 flex items-end md:items-center justify-center" dir={language==='fa'?'rtl':'ltr'}><div className="w-full md:max-w-lg max-h-[94vh] overflow-auto rounded-t-[28px] md:rounded-[28px] border app-border bg-[var(--surface)] p-4 pb-[calc(18px+env(safe-area-inset-bottom))] shadow-2xl"><div className="flex items-center justify-between gap-3 mb-3"><div><b className="text-lg">ویرایش یادآور</b><div className="text-xs app-muted mt-1">{reminder.due_at?(reminder.all_day?formatReminderDate(new Date(reminder.due_at),language):formatReminderDateTime(new Date(reminder.due_at),language)):t('بدون سررسید')}</div></div><button onClick={onClose} disabled={saving} aria-label="بستن ویرایش" className="min-w-11 min-h-11 rounded-xl border app-border disabled:opacity-50"><X size={17}/></button></div>
  <div className="space-y-3">
   <input value={title} onChange={e=>setTitle(e.target.value)} aria-label="عنوان یادآور" placeholder="عنوان یادآور" maxLength={180} className="w-full min-h-12 rounded-xl border app-border bg-[var(--surface-2)] px-3 outline-none"/><textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="یادداشت" className="w-full min-h-24 rounded-xl border app-border bg-[var(--surface-2)] p-3 outline-none"/>
   <button onClick={onPicker} className="w-full min-h-12 rounded-xl border app-border bg-[var(--surface-2)] text-right px-3 flex items-center gap-2"><CalendarDays size={16}/><span className="flex-1">{reminder.due_at?(reminder.all_day?formatReminderDate(new Date(reminder.due_at),language):formatReminderDateTime(new Date(reminder.due_at),language)):t('بدون سررسید')}</span><span className="text-xs app-muted">تغییر</span></button>
   <details className="rounded-2xl border app-border p-3"><summary className="min-h-11 flex items-center justify-between gap-3 cursor-pointer select-none font-bold text-sm"><span>تنظیمات بیشتر</span><span className="text-xs font-normal app-muted">اختیاری</span></summary><div className="mt-3 space-y-3">
   <div className="grid grid-cols-2 gap-2"><label className="text-xs font-bold">اولویت<select value={priority} onChange={e=>setPriority(e.target.value as ReminderPriority)} className="min-h-12 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="low">کم</option><option value="normal">عادی</option><option value="high">زیاد</option><option value="urgent">فوری</option></select></label><label className="text-xs font-bold">دسته<select value={kind} onChange={e=>setKind(e.target.value as ReminderKind)} className="min-h-12 rounded-xl border app-border bg-[var(--surface-2)] px-3">{kinds.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div><label className="block text-xs font-bold mt-3">مسئول<select value={assigneeId} onChange={e=>setAssigneeId(e.target.value)} className="w-full mt-1 min-h-12 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="">من</option>{people.map(p=><option key={p.id} value={p.id} data-user-content="true" dir="auto">{p.full_name} · {p.role}</option>)}</select></label><div className="rounded-xl border app-border p-3"><div className="text-xs font-bold mb-2 flex items-center gap-1"><Bell size={14}/>هشدارها</div><div className="flex flex-wrap gap-2">{[[0,'سر وقت'],[10,'۱۰ دقیقه قبل'],[60,'۱ ساعت قبل'],[1440,'۱ روز قبل']].map(([v,l])=>{const n=Number(v);const on=offsets.includes(n);return <button key={n} onClick={()=>setOffsets(x=>on?x.filter(i=>i!==n):[...x,n].sort((a,b)=>a-b))} className={'min-h-9 px-3 rounded-full text-xs '+(on?'bg-[var(--primary)] text-white':'border app-border')}>{l}</button>})}</div></div>
   <div className="grid grid-cols-2 gap-2">
    <button type="button" aria-pressed={recurrenceMode==='daily'} onClick={()=>setRecurrence(recurrenceRuleFor('daily')??'')} className={'min-h-11 rounded-xl border app-border flex items-center justify-center gap-1 '+(recurrenceMode==='daily'?'bg-[var(--primary)] text-white border-transparent':'')}><Repeat2 size={15}/>هر روز</button>
    <button type="button" aria-pressed={recurrenceMode==='weekly'} onClick={()=>setRecurrence(recurrenceRuleFor('weekly')??'')} className={'min-h-11 rounded-xl border app-border flex items-center justify-center gap-1 '+(recurrenceMode==='weekly'?'bg-[var(--primary)] text-white border-transparent':'')}><Repeat2 size={15}/>هر هفته</button>
    <button type="button" aria-pressed={recurrenceMode==='monthly'} onClick={()=>setRecurrence(recurrenceRuleFor('monthly')??'')} className={'min-h-11 rounded-xl border app-border '+(recurrenceMode==='monthly'?'bg-[var(--primary)] text-white border-transparent':'')}>هر ماه</button>
    <button type="button" aria-pressed={recurrenceMode==='yearly'} onClick={()=>setRecurrence(recurrenceRuleFor('yearly')??'')} className={'min-h-11 rounded-xl border app-border '+(recurrenceMode==='yearly'?'bg-[var(--primary)] text-white border-transparent':'')}>هر سال</button>
    <button type="button" aria-pressed={recurrenceMode==='none'} onClick={()=>setRecurrence(recurrenceRuleFor('none')??'')} className={'col-span-2 min-h-10 rounded-xl border app-border text-sm '+(recurrenceMode==='none'?'bg-[var(--surface-2)] font-bold':'')}>بدون تکرار</button>
   </div>
   <div className="text-xs app-muted mt-2" aria-live="polite">{recurrenceModeLabel[recurrenceMode]}</div>
   <div className="rounded-xl border app-border p-3">
    <div className="text-xs font-bold mb-2">پیوند به محموله، پرونده یا سند</div>
    <input value={entitySearch} onChange={e=>void searchEntities(e.target.value)} placeholder="شماره بارنامه، پرونده، سند، فاکتور یا صاحب کالا" className="w-full min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"/>
    {entity&&<div className="text-[11px] mt-2 text-[var(--primary)]">{entityTypeLabel[entity.type]} انتخاب‌شده: <span data-user-content="true" dir="auto">{entity.label}</span><button onClick={()=>{setEntity(null);setEntityCleared(true)}} className="mr-2 underline">حذف پیوند</button></div>}
    {entityError&&<div role="status" className="text-[11px] mt-2 text-amber-700">{entityError}</div>}
    {entityResults.length>0&&<div className="mt-2 space-y-1">{entityResults.map(x=><button key={x.type+x.id} onClick={()=>{setEntity(x);setEntityCleared(false);setEntitySearch('');setEntityResults([]);setEntityError('')}} className="w-full min-h-10 rounded-lg border app-border px-3 text-right text-xs"><span className="font-bold">{entityTypeLabel[x.type]}</span><span className="mx-2 app-muted">·</span><span data-user-content="true" dir="auto">{x.label}</span></button>)}</div>}
   </div><input value={tagText} onChange={e=>setTagText(e.target.value)} placeholder="برچسب‌ها با فاصله یا ویرگول جدا شوند" aria-label="برچسب‌های یادآور" className="w-full min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"/>
   <div className="rounded-xl border app-border p-3">
    <div className="text-xs font-bold flex items-center gap-1"><ListChecks size={14}/>چک‌لیست<span className="mr-auto text-[11px] app-muted">{items.filter(item=>item.is_done).length} از {items.length}</span></div>
    {items.map(item=><div key={item.id} className="flex items-center gap-2 mt-2">
     <button type="button" disabled={checklistBusy} aria-label={item.is_done?'علامت‌گذاری به‌عنوان انجام‌نشده':'علامت‌گذاری به‌عنوان انجام‌شده'} aria-pressed={item.is_done} onClick={()=>void toggleCheck(item)} className={'min-w-9 min-h-9 rounded-lg border app-border disabled:opacity-50 '+(item.is_done?'bg-emerald-600 text-white':'')}>{item.is_done?<Check size={15}/>:''}</button>
     <span data-user-content="true" dir="auto" className={'text-xs flex-1 '+(item.is_done?'line-through opacity-50':'')}>{item.title}</span>
     <button type="button" disabled={checklistBusy} aria-label="حذف مورد چک‌لیست" onClick={()=>void removeCheck(item.id)} className="min-w-9 min-h-9 disabled:opacity-50"><Trash2 size={14}/></button>
    </div>)}
    <div className="flex gap-2 mt-3"><input value={check} disabled={checklistBusy} onChange={e=>setCheck(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void addCheck()}}} aria-label="مورد جدید چک‌لیست" placeholder="مورد جدید" className="flex-1 min-h-10 rounded-lg border app-border bg-[var(--surface-2)] px-3 disabled:opacity-50"/><button type="button" disabled={checklistBusy||!check.trim()} onClick={()=>void addCheck()} aria-label="افزودن مورد چک‌لیست" className="min-w-10 min-h-10 rounded-lg bg-[var(--primary)] text-white disabled:opacity-50">{checklistBusy?<RefreshCw size={15} className="animate-spin"/>:<Plus size={15}/>}</button></div>
    {checklistError&&<div role="alert" className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-xs">{checklistError}</div>}
   </div>
   </div></details>
   {formError&&<div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm">{formError}</div>}<div className="grid grid-cols-2 gap-2"><button type="button" onClick={save} disabled={saving} className="min-h-12 rounded-xl bg-[var(--primary)] text-white font-black disabled:opacity-60">{saving?'در حال ذخیره…':'ذخیره تغییرات'}</button><button type="button" onClick={onClose} disabled={saving} className="min-h-12 rounded-xl border app-border disabled:opacity-50">انصراف</button></div>
  </div>
 </div></div></ReminderLocaleTree>;
};

const PushSettings:React.FC<{allowed:boolean;devices:Array<{id:string;platform:string|null;user_agent:string|null;last_seen_at:string;is_active:boolean;failure_count:number}>;busy:boolean;language:ReminderLanguage;onClose:()=>void;setBusy:(v:boolean)=>void;reloadDevices:()=>Promise<void>}>=({allowed,devices,busy,language,onClose,setBusy,reloadDevices})=>{
 const t=(value:string)=>reminderText(value,language);
 const [permission,setPermission]=useState<NotificationPermission>(typeof Notification==='undefined'?'default':Notification.permission);
 const [pushEnabled,setPushEnabled]=useState(false);
 const [hide,setHide]=useState(false),[quietStart,setQuietStart]=useState('22:00'),[quietEnd,setQuietEnd]=useState('07:00'),[savedQuietStart,setSavedQuietStart]=useState('22:00'),[savedQuietEnd,setSavedQuietEnd]=useState('07:00');
 const pushActive=pushEnabled&&permission==='granted';
 useEffect(()=>{let active=true;void(async()=>{try{let data:{push_enabled?:boolean|number;hide_content?:boolean|number;quiet_start?:string|null;quiet_end?:string|null}|null=null;if(usesD1OperationalModules()){const result=await d1OperationalRequest<{preferences?:typeof data}>('/api/reminders/preferences');data=result.preferences??null;}else{const current=(await supabase.auth.getUser()).data.user;if(!current)return;const result=await supabase.from('notification_preferences').select('push_enabled,hide_content,quiet_start,quiet_end').eq('user_id',current.id).maybeSingle();if(result.error)return;data=result.data;}if(!active)return;setPushEnabled(Boolean(data?.push_enabled));setHide(Boolean(data?.hide_content));const start=typeof data?.quiet_start==='string'?data.quiet_start.slice(0,5):'22:00';const end=typeof data?.quiet_end==='string'?data.quiet_end.slice(0,5):'07:00';setQuietStart(start);setSavedQuietStart(start);setQuietEnd(end);setSavedQuietEnd(end);}catch{/* Preferences remain editable with their safe defaults if unavailable. */}})();return()=>{active=false;}},[]);
 const saveQuiet=async(field:'quiet_start'|'quiet_end',value:string)=>{try{await setNotificationPreferences({timezone:'Asia/Tehran',[field]:value+':00'});if(field==='quiet_start')setSavedQuietStart(value);else setSavedQuietEnd(value);}catch{if(field==='quiet_start')setQuietStart(savedQuietStart);else setQuietEnd(savedQuietEnd);alert('ذخیره ساعات سکوت انجام نشد؛ اتصال و دسترسی حساب را بررسی کنید.')}};
 const toggle=async()=>{setBusy(true);try{if(pushActive){await disablePush();setPushEnabled(false);setPermission('default');}else{const r=await enablePush();const enabled=r.status==='granted';setPermission(enabled?'granted':r.status as NotificationPermission);setPushEnabled(enabled);}}catch(e){alert(errorFa(e));}finally{setBusy(false);void reloadDevices();}};
 const test=async()=>{setBusy(true);try{await testPush();}catch(e){alert(errorFa(e));}finally{setBusy(false);}};
 const saveHide=async(v:boolean)=>{const previous=hide;setHide(v);try{await setNotificationPreferences({hide_content:v})}catch{setHide(previous);alert('ذخیره تنظیم اعلان انجام نشد.')}};
 return <ReminderLocaleTree language={language}><div className="fixed inset-0 z-[180] bg-black/55 flex items-end md:items-center justify-center" dir={language==='fa'?'rtl':'ltr'}><div className="w-full md:max-w-lg max-h-[90vh] overflow-auto rounded-t-[28px] md:rounded-[28px] border app-border bg-[var(--surface)] p-4 pb-[calc(18px+env(safe-area-inset-bottom))]"><div className="flex items-center justify-between"><div><b className="text-lg">اعلان‌ها</b><div className="text-xs app-muted mt-1">اعلان واقعی دستگاه‌های شما</div></div><button onClick={onClose} className="min-w-11 min-h-11 border app-border rounded-xl"><X size={17}/></button></div>
  {!allowed?<div className="mt-4 rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-sm">برای حساب صاحب کالا اعلان داخلی فعال نمی‌شود.</div>:<><div className="mt-4 rounded-2xl border app-border p-3"><div className="flex items-center gap-3"><div className="flex-1"><div className="font-bold text-sm">وضعیت اعلان</div><div className="text-xs app-muted mt-1">{pushActive?'فعال':'فعال نیست'}</div></div><button disabled={busy} onClick={()=>void toggle()} className={'min-h-11 px-4 rounded-xl font-bold '+(pushActive?'border app-border':'bg-[var(--primary)] text-white')}>{pushActive?'غیرفعال‌سازی':'فعال‌سازی'}</button></div><button disabled={busy||!pushActive} onClick={()=>void test()} className="w-full min-h-11 rounded-xl border app-border mt-2 disabled:opacity-40">ارسال اعلان آزمایشی</button></div>
   <label className="flex items-center gap-3 mt-3 p-3 rounded-2xl border app-border"><input type="checkbox" checked={hide} onChange={e=>void saveHide(e.target.checked)} className="w-5 h-5"/><span><b className="block text-sm">پنهان کردن متن اعلان</b><span className="text-xs app-muted">به‌جای عنوان، متن عمومی نمایش داده می‌شود.</span></span></label><div className="mt-3 rounded-2xl border app-border p-3"><b className="text-sm">ساعات سکوت · به وقت تهران</b><p className="text-xs app-muted mt-1">به‌جز اعلان‌های فوری، در این بازه اعلان ارسال نمی‌شود.</p><div className="grid grid-cols-2 gap-3 mt-3"><label className="text-xs app-muted">شروع<input type="time" value={quietStart} onChange={e=>setQuietStart(e.target.value)} onBlur={()=>{if(quietStart&&quietStart!==savedQuietStart)void saveQuiet('quiet_start',quietStart)}} className="block w-full min-h-11 mt-1 rounded-xl border app-border bg-[var(--surface-2)] px-3 text-sm"/></label><label className="text-xs app-muted">پایان<input type="time" value={quietEnd} onChange={e=>setQuietEnd(e.target.value)} onBlur={()=>{if(quietEnd&&quietEnd!==savedQuietEnd)void saveQuiet('quiet_end',quietEnd)}} className="block w-full min-h-11 mt-1 rounded-xl border app-border bg-[var(--surface-2)] px-3 text-sm"/></label></div></div>
   <div className="mt-4"><div className="font-bold text-sm mb-2 flex items-center gap-1"><Users size={15}/>دستگاه‌ها</div>{devices.length?devices.map(d=><div key={d.id} className="rounded-xl border app-border p-3 mb-2"><div className="text-sm font-bold">{d.platform==='ios'?'آیفون':d.platform==='android'?'اندروید':'رایانه'}</div><div className="text-[11px] app-muted mt-1">{new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'medium',timeZone:'Asia/Tehran'}).format(new Date(d.last_seen_at))}</div></div>):<div className="text-xs app-muted border app-border rounded-xl p-4">هنوز دستگاهی ثبت نشده است.</div>}</div></>}
 </div></div></ReminderLocaleTree>;
};
