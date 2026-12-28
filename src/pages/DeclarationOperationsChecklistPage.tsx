import React,{useCallback,useEffect,useMemo,useState}from'react';
import{AlertTriangle,ArrowLeft,Check,Loader2,Plus,RotateCcw,Save,Trash2}from'lucide-react';
import{Link,useSearchParams}from'react-router-dom';
import{CustomsDeclarationWorkflow}from'../components/CustomsDeclarationWorkflow';
import{ShipmentShipPassControl}from'../components/ShipmentShipPassControl';
import{CustomsStageDocumentAI}from'../components/CustomsStageDocumentAI';
import{CUSTOMS_OPERATION_SECTIONS,type CustomsOperationSection}from'../lib/customsDocumentAI';
import{CustomsExportWorkflow}from'../components/CustomsExportWorkflow';
import{CustomsTemporaryImportWorkflow}from'../components/CustomsTemporaryImportWorkflow';
import{CustomsTransitReimportWorkflow}from'../components/CustomsTransitReimportWorkflow';
import { CustomsOtherRegimeWorkflow } from '../components/CustomsOtherRegimeWorkflow';
import{supabase}from'../lib/supabase';
import{isCloudflareD1AuthHost}from'../lib/recoveryHost';
import{cloudflareDeclarationExitApi}from'../lib/cloudflareDeclarationExit';
import{useAuth}from'../context/AuthContext';
import {ShipmentStageCosts} from '../features/finance/ShipmentStageCosts';
import { resolveDeclarationRelationIds } from '../lib/declarationWorkflowContext';
import { deriveCustomsChecklistCompletion } from '../lib/customsChecklistStatus';

type Decl={id:string;shipment_id:string|null;case_id:string|null;kottaj_number:string;declaration_date:string;customs_path:string|null;payment_reference:string|null;total_duties_irr:number|null;declaration_file_name:string|null;customs_office_id?:string|null;customs_regime?:string|null};
type Item={id:string;item_key:string;item_label:string;completed:boolean;note:string|null;sort_order:number;source:string;is_active:boolean;workflowManaged:boolean};
type DeclarationContext={shipmentName:string;billOfLading:string;caseNumber:string;clientName:string};

const PATH_LABELS:Record<string,string>={green:'سبز',yellow:'زرد',red:'قرمز'};
const materializeChecklistItems=(rows:any[],workflow:Record<string,unknown>|null,customsPath:string|null):Item[]=>
 rows.filter(x=>x.is_active).map(x=>{
  const derived=deriveCustomsChecklistCompletion(x,workflow,customsPath);
  return {...x,completed:derived===null?Boolean(x.completed):derived,workflowManaged:derived!==null} as Item;
 });


const digits=(v:string)=>String(v||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const normalizeHs=(v:string)=>digits(v).replace(/\D/g,'');

export const DeclarationOperationsChecklistPage:React.FC=()=>{
 const{profile}=useAuth();
 const useCloudflare=isCloudflareD1AuthHost();
 const[params]=useSearchParams();
 const declarationId=params.get('declarationId')||'';
 const[decl,setDecl]=useState<Decl|null>(null);const[officeSummary,setOfficeSummary]=useState('');
 const[declarationContext,setDeclarationContext]=useState<DeclarationContext>({shipmentName:'',billOfLading:'',caseNumber:'',clientName:''});
 const[items,setItems]=useState<Item[]>([]);
 const[hs,setHs]=useState('');
 const[draftNote,setDraftNote]=useState<Record<string,string>>({});
 const[noteOpen,setNoteOpen]=useState<Record<string,boolean>>({});
 const[newItem,setNewItem]=useState('');
 const[addOpen,setAddOpen]=useState(false);
 const[busy,setBusy]=useState(false);
 const[savingItems,setSavingItems]=useState<Record<string,boolean>>({});
 const[error,setError]=useState('');
 const[message,setMessage]=useState('');
 const[aiDocumentSection,setAiDocumentSection]=useState<CustomsOperationSection>('evaluation');

 const canEdit=['owner','admin','broker','warehouse'].includes(profile?.role||'');

 const load=useCallback(async()=>{
  if(!declarationId)return;
  setBusy(true);setError('');setMessage('');
   if(useCloudflare){
    try{
     const result=await cloudflareDeclarationExitApi.get(declarationId);
     const d=result.declaration;
     const workflowState=(result.workflow||null) as Record<string,unknown>|null;
     const declarationData:Decl={
      id:d.id,shipment_id:d.shipment_id||null,case_id:typeof d.case_id==='string'?d.case_id:null,
      kottaj_number:String(d.kottaj_number||''),declaration_date:String(d.declaration_date||''),
      customs_path:d.customs_path||null,payment_reference:typeof d.payment_reference==='string'?d.payment_reference:null,
      total_duties_irr:d.total_duties_irr==null?null:Number(d.total_duties_irr),
      declaration_file_name:typeof d.declaration_file_name==='string'?d.declaration_file_name:null,
      customs_office_id:typeof d.customs_office_id==='string'?d.customs_office_id:null,customs_regime:d.customs_regime||undefined,
     };
     setDecl(declarationData);
     setOfficeSummary([d.customs_office_code,d.customs_office_name].filter(Boolean).join(' · ')+(d.customs_office_city?' — '+d.customs_office_city:''));
     setDeclarationContext({shipmentName:String(d.shipment_name||''),billOfLading:String(d.bill_of_lading_no||''),caseNumber:String(d.case_number||d.case_id||''),clientName:String(d.client_name||'')});
     setHs(normalizeHs(String(d.tariff_code||'')));
     setItems(materializeChecklistItems(result.checklistItems||[],workflowState,d.customs_path||null));
     for(const item of result.checklistItems||[]){if(item.note)setDraftNote(p=>({...p,[item.id]:item.note||''}))}
    }catch(e:any){setError(e?.message||'دریافت چک‌لیست عملیات گمرکی از D1 انجام نشد')}
    finally{setBusy(false)}
    return;
   }
   
  try{
   const{data:d,error:de}=await supabase.from('customs_declarations').select('id,shipment_id,case_id,kottaj_number,declaration_date,customs_path,payment_reference,total_duties_irr,declaration_file_name,customs_office_id,customs_regime').eq('id',declarationId).maybeSingle();
   if(de)throw de;if(!d)throw new Error('اظهارنامه پیدا نشد.');
   setDecl(d as Decl);
   setDeclarationContext({ shipmentName: '', billOfLading: '', caseNumber: '', clientName: '' });
   let shipmentContext: { display_name?: string | null; bill_of_lading_no?: string | null; client_id?: string | null; case_id?: string | null } | null = null;
   if (d.shipment_id) {
    const { data: shipmentData, error: shipmentError } = await supabase.from('shipments')
     .select('display_name,bill_of_lading_no,client_id,case_id').eq('id', d.shipment_id).maybeSingle();
    if (shipmentError) throw shipmentError;
    shipmentContext = shipmentData;
   }
   const declarationRelations = resolveDeclarationRelationIds({ declarationCaseId: d.case_id, shipmentCaseId: shipmentContext?.case_id });
   const relatedCaseId = declarationRelations.caseId;
   let caseContext: { case_number?: string | null; client_id?: string | null } | null = null;
   if (relatedCaseId) {
    const { data: caseData, error: caseError } = await supabase.from('cases')
     .select('case_number,client_id').eq('id', relatedCaseId).maybeSingle();
    if (caseError) throw caseError;
    caseContext = caseData;
   }
   const relatedClientId = resolveDeclarationRelationIds({
    declarationCaseId: d.case_id,
    shipmentCaseId: shipmentContext?.case_id,
    shipmentClientId: shipmentContext?.client_id,
    caseClientId: caseContext?.client_id,
   }).clientId;
   let clientName = '';
   if (relatedClientId && profile?.organization_id) {
    const { data: clientData, error: clientError } = await supabase.from('clients')
     .select('name').eq('id', relatedClientId).eq('organization_id', profile.organization_id).maybeSingle();
    if (clientError) throw clientError;
    clientName = String(clientData?.name || '');
   }
   setDeclarationContext({
    shipmentName: String(shipmentContext?.display_name || ''),
    billOfLading: String(shipmentContext?.bill_of_lading_no || ''),
    caseNumber: String(caseContext?.case_number || ''),
    clientName,
   });
   if(d.customs_office_id){const{data:office,error:officeError}=await supabase.from('customs_offices').select('code,name,city').eq('id',d.customs_office_id).maybeSingle();if(officeError)throw officeError;setOfficeSummary(office?`${office.code} · ${office.name} — ${office.city}`:'گمرک ثبت‌شده')}else setOfficeSummary('');

   const[{data:sc},{data:c},{data:ro}]=await Promise.all([
    d.shipment_id?supabase.from('shipment_customs_data').select('tariff_code').eq('shipment_id',d.shipment_id).maybeSingle():Promise.resolve({data:null} as any),
    d.case_id?supabase.from('cases').select('tariff_code').eq('id',d.case_id).maybeSingle():Promise.resolve({data:null} as any),
    d.case_id?supabase.from('registration_orders').select('tariff_code').eq('case_id',d.case_id).order('updated_at',{ascending:false}).limit(1).maybeSingle():Promise.resolve({data:null} as any)
   ]);
   const resolvedHs=normalizeHs(String(sc?.tariff_code||c?.tariff_code||ro?.tariff_code||''));
   setHs(resolvedHs);

   let workflowState:Record<string,unknown>|null=null;
   if(d.customs_regime==='import_definitive'&&profile?.organization_id){
    const{data:workflowRow,error:workflowError}=await supabase.from('customs_declaration_workflow')
     .select('evaluation_state,expertise_state,cashier_state,loading_permit_state')
     .eq('organization_id',profile.organization_id).eq('declaration_id',declarationId).maybeSingle();
    if(workflowError)throw workflowError;
    workflowState=workflowRow as Record<string,unknown>|null;
   }

   const{data:allRows,error:ce}=await supabase.from('declaration_checklist_items').select('id,item_key,item_label,completed,note,sort_order,source,is_active').eq('declaration_id',declarationId).order('sort_order').order('created_at');
   if(ce)throw ce;

   if(!allRows?.length&&canEdit){
    const{error:ie}=await supabase.rpc('initialize_declaration_checklist',{p_declaration_id:declarationId});
    if(ie)throw ie;
    const{data:re,error:rer}=await supabase.from('declaration_checklist_items').select('id,item_key,item_label,completed,note,sort_order,source,is_active').eq('declaration_id',declarationId).order('sort_order').order('created_at');
    if(rer)throw rer;
    setItems(materializeChecklistItems(re||[],workflowState,d.customs_path||null));
    for(const x of re||[]){if(x.note)setDraftNote(p=>({...p,[x.id]:x.note||''}))}
   }else{
    setItems(materializeChecklistItems(allRows||[],workflowState,d.customs_path||null));
    for(const x of allRows||[]){if(x.note)setDraftNote(p=>({...p,[x.id]:x.note||''}))}
   }

  }catch(e:any){setError(e?.message||'دریافت چک‌لیست عملیات گمرکی انجام نشد')}
  finally{setBusy(false)}
 },[canEdit,declarationId,profile?.organization_id,useCloudflare]);

 useEffect(()=>{void load()},[load]);
 useEffect(()=>{
  const refresh=()=>{void load()};
  window.addEventListener('customs-workflow-updated',refresh);
  window.addEventListener('focus',refresh);
  return()=>{
   window.removeEventListener('customs-workflow-updated',refresh);
   window.removeEventListener('focus',refresh);
  };
 },[load]);

 const pending=useMemo(()=>items.filter(x=>!x.completed),[items]);
 const completed=items.length-pending.length;

 const toggle=async(item:Item)=>{
  if(!canEdit||(!useCloudflare&&item.workflowManaged)||savingItems[item.id])return;
  const next=!item.completed;
  setSavingItems(p=>({...p,[item.id]:true}));
  setItems(p=>p.map(x=>x.id===item.id?{...x,completed:next}:x));
  setError('');setMessage('');
  if(useCloudflare){
    try{
      await cloudflareDeclarationExitApi.updateChecklistItem(declarationId,item.id,{
        completed:next,
        ...(item.workflowManaged?{source:'manual' as const}:{}),
      });
      setItems(p=>p.map(x=>x.id===item.id?{
        ...x,completed:next,
        ...(item.workflowManaged?{source:'manual',workflowManaged:false}:{})
      }:x));
    }catch(e:any){
      setItems(p=>p.map(x=>x.id===item.id?{...x,completed:item.completed,source:item.source,workflowManaged:item.workflowManaged}:x));
      setError(e?.message||'ثبت وضعیت چک‌لیست انجام نشد');
    }finally{
      setSavingItems(p=>{const next={...p};delete next[item.id];return next});
    }
    return;
  }
  const{error:e}=await supabase.rpc('update_declaration_checklist_item',{p_item_id:item.id,p_completed:next});
  if(e){
    setItems(p=>p.map(x=>x.id===item.id?{...x,completed:item.completed}:x));
    setError(e.message);
  }
  setSavingItems(p=>{const next={...p};delete next[item.id];return next});
 };

 const resetWorkflowStatus=async(item:Item)=>{
  if(!canEdit||!useCloudflare||item.source!=='manual'||item.item_key!==item.item_label||savingItems[item.id])return;
  setSavingItems(p=>({...p,[item.id]:true}));
  setError('');setMessage('');
  try{
    await cloudflareDeclarationExitApi.updateChecklistItem(declarationId,item.id,{source:'system'});
    await load();
    setMessage('وضعیت این مورد دوباره از گردش‌کار گمرکی خوانده می‌شود.');
  }catch(e:any){
    setError(e?.message||'بازگردانی وضعیت خودکار انجام نشد');
  }finally{
    setSavingItems(p=>{const next={...p};delete next[item.id];return next});
  }
 };

 const saveNote=async(item:Item)=>{
  if(!canEdit)return;
  const note=(draftNote[item.id]??item.note??'').trim();
  if(useCloudflare){
    try{await cloudflareDeclarationExitApi.updateChecklistItem(declarationId,item.id,{note:note||null});setItems(p=>p.map(x=>x.id===item.id?{...x,note:note||null}:x));setDraftNote(p=>({...p,[item.id]:note}));setMessage(note?'توضیح مورد ذخیره شد.':'توضیح مورد پاک شد.')}
    catch(e:any){setError(e?.message||'ذخیره توضیح انجام نشد')}
    return;
   }
   const{error:e}=await supabase.rpc('set_declaration_checklist_note',{p_item_id:item.id,p_note:note});
  if(e){setError(e.message);return}
  setItems(p=>p.map(x=>x.id===item.id?{...x,note:note||null}:x));
  setDraftNote(p=>({...p,[item.id]:note}));
  setMessage(note?'توضیح مورد ذخیره شد.':'توضیح مورد پاک شد.');
 };

 const addItem=async()=>{
  if(!canEdit)return;
  const label=newItem.trim();
  if(label.length<2){setError('عنوان مورد جدید را وارد کنید.');return}
  setBusy(true);setError('');setMessage('');
  try{
   const nextOrder=Math.max(0,...items.map(x=>x.sort_order||0))+10;
   if(useCloudflare){await cloudflareDeclarationExitApi.addChecklistItem(declarationId,label,nextOrder);setNewItem('');setAddOpen(false);setMessage('مورد جدید به چک‌لیست این اظهارنامه اضافه شد.');await load();return;}
    const{error:e}=await supabase.rpc('add_declaration_checklist_item',{p_declaration_id:declarationId,p_item_label:label,p_sort_order:nextOrder});
   if(e)throw e;
   setNewItem('');setAddOpen(false);setMessage('مورد جدید به چک‌لیست این اظهارنامه اضافه شد.');await load();
  }catch(e:any){setError(e?.message||'افزودن مورد جدید انجام نشد')}finally{setBusy(false)}
 };

 const removeItem=async(item:Item)=>{
  if(!canEdit||item.workflowManaged)return;
  if(useCloudflare){try{await cloudflareDeclarationExitApi.updateChecklistItem(declarationId,item.id,{is_active:false});setItems(p=>p.filter(x=>x.id!==item.id));setMessage('این مورد از چک‌لیست همین اظهارنامه حذف شد.')}catch(e:any){setError(e?.message||'حذف مورد انجام نشد')}return;}
   const{error:e}=await supabase.rpc('set_declaration_checklist_item_active',{p_item_id:item.id,p_active:false});
  if(e){setError(e.message);return}
  setItems(p=>p.filter(x=>x.id!==item.id));setMessage('این مورد از چک‌لیست همین اظهارنامه حذف شد.');
 };

 const complete=async()=>{
  if(!canEdit)return;
  setBusy(true);setError('');setMessage('');
  try{
   const remaining=pending.map(x=>x.note?`${x.item_label} — توضیح: ${x.note}`:x.item_label);
   if(useCloudflare){
     const result=await cloudflareDeclarationExitApi.advance(declarationId);
     setMessage(result.partial_allowed&&result.remaining_items.length?'مرحله ۵ باز شد؛ موارد ناقص ثبت شدند: '+result.remaining_items.join('، '):'چک‌لیست کامل شد؛ ورود به درب خروج.');
     window.location.assign(`/operations?tab=exit&declarationId=${encodeURIComponent(declarationId)}`);return;
    }
    const{error:e}=await supabase.rpc('advance_declaration_to_exit_stage',{p_declaration_id:declarationId,p_remaining_items:remaining});
   if(e)throw e;
   window.location.assign(`/operations?tab=exit&declarationId=${encodeURIComponent(declarationId)}`);
  }catch(e:any){setError(e?.message||'انتقال به مرحله درب خروج انجام نشد')}finally{setBusy(false)}
 };

 if(!declarationId)return <main dir="rtl" className="native-workflow-screen p-6"><div className="max-w-xl mx-auto rounded-2xl border app-border bg-[var(--surface)] p-6"><h1 className="font-black text-xl">اظهارنامه انتخاب نشده</h1><p className="text-sm app-muted mt-2">ابتدا اظهارنامه را ثبت کنید.</p><Link to={params.get('shipmentId')?`/operations?tab=declaration&shipmentId=${encodeURIComponent(params.get('shipmentId')||'')}`:'/operations'} className="inline-block mt-4 rounded-xl bg-[var(--primary)] text-white px-4 py-2">ثبت اظهار</Link></div></main>;

 return <main dir="rtl" className="min-h-screen p-4 md:p-8" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-5xl mx-auto space-y-5">
  <header className="flex flex-wrap items-center justify-between gap-3">
   <div><div className="text-xs app-muted">مرحله ۴</div><h1 className="text-2xl font-black mt-1">عملیات گمرکی</h1><p className="text-xs app-muted mt-1">موارد سیستمی از وضعیت عملیات گمرکی خوانده می‌شوند؛ موارد دستی این چک‌لیست مستقل باقی می‌مانند.</p></div>
   <Link to={`/operations?tab=declaration&shipmentId=${encodeURIComponent(decl?.shipment_id||'')}`} className="px-4 py-2 rounded-xl border app-border bg-[var(--surface)] text-sm"><ArrowLeft className="inline ml-1" size={15}/>بازگشت به ثبت اظهار</Link>
  </header>

  {error&&<div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}
  {message&&<div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300">{message}</div>}

  {decl&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4 md:p-5"><div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-sm">
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">کوتاژ</span><div className="font-black mt-1 ltr-num">{decl.kottaj_number||'—'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">گمرک محل اظهار</span><div className="font-bold mt-1">{officeSummary||'ثبت نشده'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">رویه گمرکی</span><div className="font-bold mt-1">{decl.customs_regime==='import_definitive'?'واردات قطعی':decl.customs_regime==='export_definitive'?'صادرات قطعی':decl.customs_regime==='temporary_export'?'صادرات موقت':decl.customs_regime==='import_temporary'?'ورود موقت':decl.customs_regime==='temporary_processing'?'ورود موقت برای پردازش':decl.customs_regime==='external_transit'?'ترانزیت خارجی':decl.customs_regime==='internal_transit'?'ترانزیت داخلی':decl.customs_regime==='re_export'?'مرجوعی / اعاده به خارج':decl.customs_regime==='re_import'?'ورود مجدد':decl.customs_regime==='cabotage'?'کابوتاژ':decl.customs_regime==='customs_warehouse'?'ورود به انبار گمرکی':decl.customs_regime==='free_zone'?'رویه منطقه آزاد':decl.customs_regime==='other'?'سایر رویه‌ها':'ثبت نشده'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">تاریخ اظهار</span><div className="font-bold mt-1">{decl.declaration_date?new Date(decl.declaration_date).toLocaleDateString('fa-IR'):'—'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">HS Code</span><div className="font-black mt-1 ltr-num">{hs||'ثبت نشده'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">مسیر</span><div className="font-bold mt-1">{decl.customs_path?PATH_LABELS[decl.customs_path]||decl.customs_path:'—'}</div></div>
   <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><span className="app-muted block">وضعیت چک‌لیست</span><div className="font-black mt-1">{completed} از {items.length}</div></div>
  </div></section>}

  {decl&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><h2 className="font-black text-sm mb-3">ارتباطات پرونده</h2><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
   <div className="rounded-xl border app-border p-3"><span className="block text-xs app-muted">محموله</span><b className="block mt-1 break-words">{declarationContext.shipmentName||'بدون عنوان ثبت‌شده'}</b></div>
   <div className="rounded-xl border app-border p-3"><span className="block text-xs app-muted">شماره بارنامه</span><b className="block mt-1 break-words ltr-num">{declarationContext.billOfLading||'ثبت نشده'}</b></div>
   <div className="rounded-xl border app-border p-3"><span className="block text-xs app-muted">پرونده</span><b className="block mt-1 break-words">{declarationContext.caseNumber||'متصل نشده'}</b></div>
   <div className="rounded-xl border app-border p-3"><span className="block text-xs app-muted">صاحب کالا</span><b className="block mt-1 break-words">{declarationContext.clientName||'قابل نمایش نیست'}</b></div>
  </div></section>}

  {useCloudflare&&decl?.shipment_id&&<ShipmentShipPassControl shipmentId={decl.shipment_id}/>}
  {decl?.customs_regime==='import_definitive'&&<CustomsDeclarationWorkflow declarationId={decl.id} organizationId={profile?.organization_id||''} userId={profile?.id} customsRegime={decl.customs_regime||''} customsPath={decl.customs_path||''} editable={canEdit}/>}
  {decl&&['export_definitive','temporary_export'].includes(decl.customs_regime||'')&&<CustomsExportWorkflow declarationId={decl.id} organizationId={profile?.organization_id||''} userId={profile?.id} customsRegime={decl.customs_regime||''} editable={canEdit}/>}
  {decl&&['import_temporary','temporary_processing'].includes(decl.customs_regime||'')&&<CustomsTemporaryImportWorkflow declarationId={decl.id} organizationId={profile?.organization_id||''} userId={profile?.id} customsRegime={decl.customs_regime||''} editable={canEdit}/>}
  {!useCloudflare&&decl&&['external_transit','internal_transit','re_import','re_export'].includes(decl.customs_regime||'')&&<CustomsTransitReimportWorkflow declarationId={decl.id} organizationId={profile?.organization_id||''} userId={profile?.id} customsRegime={decl.customs_regime||''} editable={canEdit}/>}
  {!useCloudflare&&decl&&['cabotage','customs_warehouse','free_zone','other'].includes(decl.customs_regime||'')&&<CustomsOtherRegimeWorkflow declarationId={decl.id} organizationId={profile?.organization_id||''} userId={profile?.id} customsRegime={decl.customs_regime||'other'} editable={canEdit}/>}

  {!useCloudflare&&decl&&decl.customs_regime!=='import_definitive'&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4 sm:p-5 space-y-3">
   <div><h2 className="font-black">مرکز اسناد هوشمند عملیات گمرکی</h2><p className="mt-1 text-xs app-muted">برای هر باکس، فایل مربوط را جداگانه انتخاب و استخراج را اجرا کنید. نتایج به همان اظهارنامه و باکس اختصاصی ذخیره می‌شوند.</p></div>
   <div className="flex flex-wrap gap-2">{Object.entries(CUSTOMS_OPERATION_SECTIONS).map(([key,config])=><button type="button" key={key} onClick={()=>setAiDocumentSection(key as CustomsOperationSection)} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(aiDocumentSection===key?'border-[var(--primary)] bg-[var(--primary)] text-white':'app-border bg-[var(--surface-2)]')}>{config.label}</button>)}</div>
   {!useCloudflare&&<CustomsStageDocumentAI declarationId={decl.id} shipmentId={decl.shipment_id||''} organizationId={profile?.organization_id||''} section={aiDocumentSection} editable={canEdit}/>}
  </section>}

  <section className="rounded-2xl border app-border bg-[var(--surface)] overflow-hidden">
   <div className="p-5 border-b app-border flex flex-wrap items-center justify-between gap-3">
    <div><h2 className="font-black">چک‌لیست عملیات گمرکی</h2><div className="text-xs app-muted mt-1">پاس کشتی در کارت بالای صفحه تأیید می‌شود و وضعیت آن با مرحله ۱ یکسان است؛ وضعیت موارد وابسته به گردش‌کار از همان اطلاعات ذخیره‌شده خوانده می‌شود.</div></div>
    <div className="flex items-center gap-2"><span className="text-xs app-muted">{completed} از {items.length} تکمیل</span>{canEdit&&<button type="button" onClick={()=>setAddOpen(v=>!v)} className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] text-white px-3 py-2 text-xs font-bold"><Plus size={15}/> افزودن مورد</button>}</div>
   </div>

   {addOpen&&<div className="p-4 border-b app-border bg-[var(--surface-2)]"><div className="flex gap-2"><input value={newItem} onChange={e=>setNewItem(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void addItem()}} placeholder="مثلاً: کنترل مجوز قرنطینه یا دریافت تأییدیه سهمیه" className="flex-1 rounded-xl border app-border bg-[var(--surface)] px-3 py-2.5 text-sm"/><button type="button" disabled={busy} onClick={()=>void addItem()} className="rounded-xl bg-[var(--primary)] text-white px-4 py-2.5 text-sm font-bold"><Save size={15} className="inline ml-1"/>ثبت</button></div><div className="text-[11px] app-muted mt-2">این مورد فقط به همین اظهارنامه اضافه می‌شود و به چک‌لیست همین اظهارنامه افزوده می‌شود.</div></div>}

   {busy&&!items.length?<div className="py-12 text-center app-muted"><Loader2 className="animate-spin mx-auto"/></div>:items.length===0?<div className="p-8 text-center app-muted text-sm">هنوز مورد فعالی در این چک‌لیست نیست. یک مورد اضافه کنید.</div>:items.map((item,i)=>{
    const open=!!noteOpen[item.id];
    const note=draftNote[item.id]??item.note??'';
    const manualOverride=item.source==='manual'&&item.item_key===item.item_label;
    const userAdded=item.source==='manual'&&!manualOverride;
    return <div key={item.id} className="border-b app-border last:border-b-0">
      <div className="flex items-start gap-2 p-3 md:p-4">
       <button type="button" onClick={()=>void toggle(item)} disabled={!canEdit||(!useCloudflare&&item.workflowManaged)||!!savingItems[item.id]} aria-pressed={item.completed} aria-label={`${item.completed?'برداشتن تیک':'تکمیل'} ${item.item_label||item.item_key}`} className={`mt-0.5 w-7 h-7 rounded-lg border grid place-items-center shrink-0 ${item.completed?'bg-emerald-500 border-emerald-500 text-white':'app-border'} ${!canEdit?'opacity-70':''}`}>{savingItems[item.id]?<Loader2 size={14} className="animate-spin"/>:item.completed&&<Check size={16}/>}</button>
       <div className="flex-1 min-w-0"><div className="flex flex-wrap items-center gap-2"><span className={`text-sm font-semibold ${item.completed?'line-through opacity-70':''}`}>{i+1}. {item.item_label||item.item_key}</span>{userAdded&&<span className="rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-[10px] font-bold">افزوده‌شده</span>}{manualOverride&&<span className="rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-bold">وضعیت دستی</span>}{item.workflowManaged&&<span className="rounded-full bg-[var(--primary)]/10 text-[var(--primary)] px-2 py-0.5 text-[10px] font-bold">وضعیت از عملیات</span>}</div>{item.note&&<div className="mt-1 text-xs app-muted">توضیح: {item.note}</div>}</div>
       {canEdit&&<div className="flex items-center gap-1 shrink-0"><button type="button" onClick={()=>setNoteOpen(p=>({...p,[item.id]:!open}))} className="w-8 h-8 rounded-lg border app-border grid place-items-center" title="افزودن توضیح"><span className="font-black text-base">{open?'−':'+'}</span></button>{manualOverride&&<button type="button" onClick={()=>void resetWorkflowStatus(item)} disabled={!!savingItems[item.id]} className="w-8 h-8 rounded-lg border app-border grid place-items-center app-muted disabled:opacity-40" title="بازگشت به وضعیت خودکار گردش‌کار"><RotateCcw size={14}/></button>}{!item.workflowManaged&&!manualOverride&&<button type="button" onClick={()=>void removeItem(item)} className="w-8 h-8 rounded-lg border app-border grid place-items-center text-red-500" title="حذف از این اظهارنامه"><Trash2 size={14}/></button>}</div>}
      </div>
      {open&&canEdit&&<div className="px-3 pb-4 md:px-14"><div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"><div className="text-xs font-bold mb-2">توضیح / دلیل ناقص ماندن مورد</div><textarea value={note} onChange={e=>setDraftNote(p=>({...p,[item.id]:e.target.value}))} rows={2} placeholder="مثلاً: منتظر تأیید کارشناس یا دریافت نامه هستیم..." className="w-full rounded-xl border app-border bg-[var(--surface)] p-3 text-sm"/><button type="button" onClick={()=>void saveNote(item)} className="mt-2 rounded-xl bg-[var(--primary)] text-white px-3 py-2 text-xs font-bold"><Save size={14} className="inline ml-1"/>ذخیره توضیح</button></div></div>}
    </div>;
   })}
   <div className="p-5"><button disabled={busy||!canEdit} onClick={()=>void complete()} className="rounded-xl bg-[var(--primary)] text-white px-6 py-3 font-bold disabled:opacity-40">{busy?<><Loader2 className="inline ml-2 animate-spin" size={16}/>در حال انتقال...</>:pending.length===0?'تکمیل عملیات گمرکی و ورود به مرحله ۵ · درب خروج':'ورود به مرحله ۵ با ثبت هشدار موارد ناقص'}</button>{pending.length>0&&<div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs"><div className="font-bold mb-2 flex items-center gap-2"><AlertTriangle size={14}/> موارد ناقص قبل از خروج</div>{pending.map(x=><div key={x.id} className="py-1">{x.item_label}{x.note?` — ${x.note}`:''}</div>)}</div>}</div>
  {decl?.shipment_id&&!useCloudflare&&<ShipmentStageCosts stage="STAGE_4_CUSTOMS_OPERATIONS" shipmentId={decl.shipment_id}/> }
</section>
 </div></main>;
};
