import React,{lazy,Suspense} from 'react';
import { LoginPage } from './pages/LoginPage';
import { isCloudflareMode, isCloudflareMigrationStagingHost } from './lib/recoveryHost';
import { StagingWorkspacePage } from './pages/StagingWorkspacePage';
import { DesktopHomePage } from './pages/DesktopHomePage';
import { BrowserRouter,Routes,Route,Navigate,useSearchParams,useLocation } from 'react-router-dom';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider,UserRole,useAuth } from './context/AuthContext';
import { AppearanceProvider } from './context/AppearanceContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppShell } from './components/AppShell';
import { SessionLifecycle } from './components/SessionLifecycle';
import { SettingsPersistenceBridge } from './components/SettingsPersistenceBridge';
import { QueryCachePersistence } from './components/QueryCachePersistence';
// Keep lazy route failures inside the error boundary. A chunk failure must never
// trigger a silent page reload: the user may have an unsaved customs form or chat draft.
// The root error boundary checks for a fresh service worker and offers an explicit refresh.
const lazyPage=<T extends React.ComponentType<any>>(loader:()=>Promise<{default:T}>)=>lazy(loader);
// Critical boot routes are statically imported so a missing lazy chunk can never white-screen login/home.
 
const ClientRegistryPage=lazyPage(()=>import('./pages/ClientRegistryPage').then(m=>({default:m.ClientRegistryPage})));
const ClientDocumentManagerPage=lazyPage(()=>import('./pages/ClientDocumentManagerPage').then(m=>({default:m.ClientDocumentManagerPage})));
const VesselSearchPage=lazyPage(()=>import('./pages/VesselSearchPage').then(m=>({default:m.VesselSearchPage})));
const DeclarationRegistrationPage=lazyPage(()=>import('./pages/DeclarationRegistrationPage').then(m=>({default:m.DeclarationRegistrationPage})));
const DeclarationOperationsChecklistPage=lazyPage(()=>import('./pages/DeclarationOperationsChecklistPage').then(m=>({default:m.DeclarationOperationsChecklistPage})));
const ShipmentStartPage=lazyPage(()=>import('./pages/ShipmentFirstPage').then(m=>({default:m.ShipmentFirstPage})));
const RegistrationOrdersPage=lazyPage(()=>import('./pages/RegistrationOrdersPage').then(m=>({default:m.RegistrationOrdersPage})));
const PreDeclarationPage=lazyPage(()=>import('./pages/PreDeclarationPage').then(m=>({default:m.PreDeclarationPage})));
const PermitRulesPage=lazyPage(()=>import('./pages/PermitRulesPage').then(m=>({default:m.PermitRulesPage})));
const FinancePage=lazyPage(()=>import('./pages/FinancePage').then(m=>({default:m.FinancePage})));
const FinanceShipmentPage=lazyPage(()=>import('./pages/FinanceShipmentPage').then(m=>({default:m.FinanceShipmentPage})));
const PaymentRequestPrintPage=lazyPage(()=>import('./pages/PaymentRequestPrintPage').then(m=>({default:m.PaymentRequestPrintPage})));
const ExitPage=lazyPage(()=>import('./pages/ExitPage').then(m=>({default:m.ExitPage})));
const CaseHistoryPage=lazyPage(()=>import('./pages/CaseHistoryPage').then(m=>({default:m.CaseHistoryPage})));
const CaseStagePage=lazyPage(()=>import('./pages/CaseStagePage').then(m=>({default:m.CaseStagePage})));
const CaseRegistryPage=lazyPage(()=>import('./pages/CaseRegistryPage').then(m=>({default:m.CaseRegistryPage})));
const SettingsEnterprisePage=lazyPage(()=>import('./pages/SettingsEnterprisePage').then(m=>({default:m.SettingsEnterprisePage})));
const AdvancedSettingsPage=lazyPage(()=>import('./pages/AdvancedSettingsPage').then(m=>({default:m.AdvancedSettingsPage})));
const RemindersPage=lazyPage(()=>import('./pages/RemindersPage').then(m=>({default:m.RemindersPage})));
const KnowledgeCenterV2Page=lazyPage(()=>import('./pages/KnowledgeCenterV2Page').then(m=>({default:m.KnowledgeCenterV2Page})));
const CustomsDocumentManagerPage=lazyPage(()=>import('./pages/CustomsDocumentManagerPage').then(m=>({default:m.CustomsDocumentManagerPage})));
const FileManagerPage=lazyPage(()=>import('./pages/FileManagerPage').then(m=>({default:m.FileManagerPage})));
const ShareImportPage=lazyPage(()=>import('./pages/ShareImportPage').then(m=>({default:m.ShareImportPage})));
const ShipmentShowcasePage=lazyPage(()=>import('./pages/ShipmentShowcasePage').then(m=>({default:m.ShipmentShowcasePage})));
const ShipmentReportsPage=lazyPage(()=>import('./pages/ShipmentReportsPage').then(m=>({default:m.ShipmentReportsPage})));
const CustomsPendingReportPage=lazyPage(()=>import('./pages/CustomsPendingReportPage').then(m=>({default:m.CustomsPendingReportPage})));
const OfficeAutomationPage=lazyPage(()=>import('./pages/OfficeAutomationPage').then(m=>({default:m.OfficeAutomationPage})));
const PdfStudioPage=lazyPage(()=>import('./pages/PdfStudioPage').then(m=>({default:m.PdfStudioPage})));
const CustomsOfficesPage=lazyPage(()=>import('./pages/CustomsOfficesPage').then(m=>({default:m.CustomsOfficesPage})));
const CaseAlertsPage=lazyPage(()=>import('./pages/CaseAlertsPage').then(m=>({default:m.CaseAlertsPage})));
const ControlCenterWithAlertsPage=lazyPage(()=>import('./pages/ControlCenterWithAlertsPage').then(m=>({default:m.ControlCenterWithAlertsPage})));
const EnterpriseERPPage=lazyPage(()=>import('./pages/EnterpriseERPPage').then(m=>({default:m.EnterpriseERPPage})));
const MaritimePage=lazyPage(()=>import('./pages/MaritimePage').then(m=>({default:m.MaritimePage})));
const CaspianMaritimePage=lazyPage(()=>import('./pages/CaspianMaritimePage').then(m=>({default:m.CaspianMaritimePage})));
const CustomsAccountingVoucherPage=lazyPage(()=>import('./pages/CustomsAccountingVoucherPage').then(m=>({default:m.CustomsAccountingVoucherPage})));
const CustomsAccountingVoucherPrintPage=lazyPage(()=>import('./pages/CustomsAccountingVoucherPrintPage').then(m=>({default:m.CustomsAccountingVoucherPrintPage})));
const ChatPage=lazyPage(()=>import('./features/chat/ChatPage').then(m=>({default:m.ChatPage})));
const OrgConnectionsPage=lazyPage(()=>import('./pages/OrgConnectionsPage').then(m=>({default:m.OrgConnectionsPage})));
const MessengerIntegrationsPage=lazyPage(()=>import('./pages/MessengerIntegrationsPage').then(m=>({default:m.MessengerIntegrationsPage})));
import{PwaLifecycle}from'./features/reminders/PwaLifecycle';

const qc=new QueryClient({defaultOptions:{queries:{staleTime:2*60*1000,gcTime:24*60*60*1000,refetchOnWindowFocus:false,refetchOnReconnect:true,retry:1}}});const operational:UserRole[]=['owner','admin','broker','warehouse','client'];const staff:UserRole[]=['owner','admin','broker','accountant','warehouse'];const management:UserRole[]=['owner','admin','broker'];const finance:UserRole[]=['owner','admin','accountant'];const admins=new Set(['organization','users','roles','integrations','webhooks','storage','backup','audit','advanced']);
function Ops(){const[p]=useSearchParams();const t=p.get('tab'),shipmentId=p.get('shipmentId'),declarationId=p.get('declarationId');if(isCloudflareMode()&&t)return <CloudflareTransferPage pathname="/operations"/>;if(t==='pre-declaration')return shipmentId?<PreDeclarationPage/>:<Navigate to="/operations" replace/>;if(t==='declaration')return shipmentId?<DeclarationRegistrationPage/>:<Navigate to="/operations" replace/>;if(t==='stage5')return declarationId?<DeclarationOperationsChecklistPage/>:<Navigate to={shipmentId?`/operations?tab=declaration&shipmentId=${encodeURIComponent(shipmentId)}`:'/operations'} replace/>;if(t==='exit')return declarationId?<ExitPage/>:<Navigate to={shipmentId?`/operations?tab=declaration&shipmentId=${encodeURIComponent(shipmentId)}`:'/operations'} replace/>;return <ShipmentStartPage/>}
function LegacyMaritimeRedirect(){return <VesselSearchPage/>}function LegacyDocumentsExtractRedirect(){const[p]=useSearchParams();const q=p.toString();return <Navigate to={`/documents${q?`?${q}`:''}`} replace/>}function LegacyExitRedirect(){const[p]=useSearchParams();const q=p.toString();return <Navigate to={`/operations?tab=exit${q?`&${q}`:''}`} replace/>}function HomeRoute(){return <ProtectedRoute>{isCloudflareMode() ? <StagingWorkspacePage/> : <DesktopHomePage/>}</ProtectedRoute>}
function Settings(){const{profile}=useAuth();const l=useLocation();const s=l.pathname.replace('/settings','').replace(/^\//,'').split('/')[0];if(s==='advanced'&&profile?.role!=='owner')return <Navigate to="/settings" replace/>;if(s==='advanced')return <AdvancedSettingsPage/>;if(admins.has(s)&&!['owner','admin'].includes(profile?.role||''))return <Navigate to="/settings" replace/>;return <SettingsEnterprisePage/>}
const CLOUDFLARE_D1_READY_ROUTES = new Set([
  '/',
  '/login',
  '/reminders/login',
  '/clients',
  '/cases',
  '/history',
  '/registration-orders',
  '/reminders',
  '/operations',
  '/shipment-showcase',
  '/file-manager',
  '/marine-conditions',
  '/vessel-search',
  '/settings/security',
]);
const CLOUDFLARE_D1_READY_PREFIXES = [
  '/clients/',
  '/cases/',
  '/registration-orders/',
  '/file-manager/',
];

function isCloudflareD1RouteReady(pathname: string): boolean {
  // These API routes are currently deployed only on the isolated migration
  // Worker. The production "customs" Worker has not yet been bound to D1 or
  // given these routes, so never expose D1-backed pages there as if they worked.
  if (!isCloudflareMigrationStagingHost()) return false;

  return CLOUDFLARE_D1_READY_ROUTES.has(pathname) ||
    CLOUDFLARE_D1_READY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function CloudflareTransferPage({ pathname }: { pathname: string }) {
  const labels: Array<[string, string]> = [
    ['/login', 'ورود و احراز هویت'],
    ['/reminders/login', 'ورود به یادآورها'],
    ['/', 'فضای کاری اصلی'],

    ['/operations', 'عملیات گمرکی'],
    ['/finance', 'مالی و حسابداری'],
    ['/erp', 'ERP و مدیریت یکپارچه'],
    ['/chat', 'چت سازمانی'],
    ['/reminders', 'یادآورها'],
    ['/documents', 'اسناد گمرکی'],
    ['/knowledge', 'دانشنامه'],
    ['/maritime', 'کشتیرانی'],
    ['/client-documents', 'اسناد صاحبان کالا'],
    ['/customs-offices', 'گمرک‌ها'],
    ['/customs-pending', 'گزارش امور گمرکی'],
    ['/exit', 'کنترل خروج گمرکی'],
    ['/stage', 'مراحل پرونده'],
    ['/case-documents', 'اسناد پرونده'],
    ['/pdf-studio', 'استودیوی PDF'],
    ['/permit-rules', 'قواعد و مجوزهای گمرکی'],
    ['/settings', 'تنظیمات'],
    ['/shipment', 'گزارش‌های محموله'],
    ['/shipment-reports', 'گزارش‌های محموله'],
    ['/share', 'انتقال و اشتراک‌گذاری'],
    ['/alerts', 'هشدارها'],
    ['/control', 'مرکز کنترل'],
    ['/office', 'اتوماسیون اداری'],
  ];
  const moduleName = labels.find(([prefix]) =>
    pathname === prefix || pathname.startsWith(prefix + '/')
  )?.[1] || 'این بخش';

  return (
    <main dir="rtl" className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-5">
      <section className="w-full max-w-xl rounded-2xl border app-border bg-[var(--surface)] p-6 md:p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary)]/10 text-[var(--primary)]">
          <span className="text-2xl" aria-hidden="true">↻</span>
        </div>
        <div className="text-[10px] font-black tracking-widest app-muted">CUSTOMS OS · CLOUDFLARE D1</div>
        <h1 className="mt-3 text-xl md:text-2xl font-black">{moduleName} در حال انتقال است</h1>
        <p className="mt-3 text-sm leading-7 app-muted">
          API و فرآیند کامل این بخش هنوز در Cloudflare D1 آماده و تأیید نشده است.
          تا تکمیل جایگزین، این صفحه به‌جای اجرای درخواست‌های قدیمی نمایش داده می‌شود.
        </p>
        <button type="button" onClick={() => window.history.back()} className="mt-6 inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-bold text-white">
          بازگشت
        </button>
      </section>
    </main>
  );
}

function CloudflareModeRouteBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  if (isCloudflareMode() && !isCloudflareD1RouteReady(location.pathname)) {
    return <CloudflareTransferPage pathname={location.pathname} />;
  }
  return <>{children}</>;
}

export default function App(){return <><QueryClientProvider client={qc}><AuthProvider><SessionLifecycle/><QueryCachePersistence><AppearanceProvider><SettingsPersistenceBridge/><BrowserRouter><PwaLifecycle/><AppShell><Suspense fallback={<div dir="rtl" className="min-h-screen grid place-items-center bg-[var(--bg)] text-[var(--text)]"><div className="text-sm font-bold">در حال بارگذاری بخش…</div></div>}><CloudflareModeRouteBoundary><Routes><Route path="/login" element={<LoginPage/>}/><Route path="/" element={<HomeRoute/>}/><Route path="/erp" element={<ProtectedRoute allowedRoles={['owner','admin','accountant','broker']}><EnterpriseERPPage/></ProtectedRoute>}/><Route path="/clients" element={<ProtectedRoute allowedRoles={management}><ClientRegistryPage/></ProtectedRoute>}/><Route path="/client-documents" element={<ProtectedRoute allowedRoles={management}><ClientDocumentManagerPage/></ProtectedRoute>}/><Route path="/cases" element={<ProtectedRoute allowedRoles={operational}><CaseRegistryPage/></ProtectedRoute>}/><Route path="/registration-orders" element={<ProtectedRoute allowedRoles={management}><RegistrationOrdersPage/></ProtectedRoute>}/><Route path="/maritime" element={<ProtectedRoute allowedRoles={management}><MaritimePage/></ProtectedRoute>}/><Route path="/marine-conditions" element={<ProtectedRoute allowedRoles={staff}><CaspianMaritimePage/></ProtectedRoute>}/><Route path="/customs-offices" element={<ProtectedRoute allowedRoles={management}><CustomsOfficesPage/></ProtectedRoute>}/><Route path="/vessel-search" element={<ProtectedRoute allowedRoles={staff}><VesselSearchPage/></ProtectedRoute>}/><Route path="/operations" element={<ProtectedRoute allowedRoles={operational}><Ops/></ProtectedRoute>}/><Route path="/customs-pending" element={<ProtectedRoute allowedRoles={staff}><CustomsPendingReportPage/></ProtectedRoute>}/><Route path="/permit-rules" element={<ProtectedRoute allowedRoles={management}><PermitRulesPage/></ProtectedRoute>}/><Route path="/finance/accounting-vouchers/print" element={<ProtectedRoute allowedRoles={['owner','admin','accountant','client']}><CustomsAccountingVoucherPrintPage/></ProtectedRoute>}/><Route path="/finance/accounting-vouchers/:id" element={<ProtectedRoute allowedRoles={['owner','admin','accountant','client']}><CustomsAccountingVoucherPage/></ProtectedRoute>}/><Route path="/finance/accounting-vouchers" element={<ProtectedRoute allowedRoles={['owner','admin','accountant','client']}><CustomsAccountingVoucherPage/></ProtectedRoute>}/><Route path="/finance/shipments/:id" element={<ProtectedRoute allowedRoles={staff}><FinanceShipmentPage/></ProtectedRoute>}/><Route path="/finance/payment-requests/print" element={<ProtectedRoute allowedRoles={finance}><PaymentRequestPrintPage/></ProtectedRoute>}/><Route path="/finance" element={<ProtectedRoute allowedRoles={finance}><FinancePage/></ProtectedRoute>}/><Route path="/exit" element={<ProtectedRoute allowedRoles={['owner','admin','broker','warehouse']}><LegacyExitRedirect/></ProtectedRoute>}/><Route path="/control" element={<ProtectedRoute allowedRoles={management}><ControlCenterWithAlertsPage/></ProtectedRoute>}/><Route path="/case-documents" element={<ProtectedRoute allowedRoles={operational}><Navigate to="/documents" replace/></ProtectedRoute>}/><Route path="/history" element={<ProtectedRoute allowedRoles={staff}><CaseHistoryPage/></ProtectedRoute>}/><Route path="/stage" element={<ProtectedRoute allowedRoles={management}><CaseStagePage/></ProtectedRoute>}/><Route path="/documents/extract" element={<ProtectedRoute allowedRoles={operational}><LegacyDocumentsExtractRedirect/></ProtectedRoute>}/><Route path="/file-manager" element={<ProtectedRoute allowedRoles={["owner","admin","broker","accountant","warehouse","client"]}><FileManagerPage/></ProtectedRoute>}/><Route path="/share-import" element={<ProtectedRoute allowedRoles={operational}><ShareImportPage/></ProtectedRoute>}/><Route path="/share-inbox" element={<ProtectedRoute allowedRoles={operational}><ShareImportPage/></ProtectedRoute>}/><Route path="/shipment-showcase" element={<ProtectedRoute allowedRoles={operational}><ShipmentShowcasePage/></ProtectedRoute>}/><Route path="/shipment-reports" element={<ProtectedRoute allowedRoles={staff}><ShipmentReportsPage/></ProtectedRoute>}/><Route path="/office" element={<ProtectedRoute allowedRoles={["owner","admin","broker","accountant","warehouse","client"]}><OfficeAutomationPage/></ProtectedRoute>}/><Route path="/pdf-studio" element={<ProtectedRoute allowedRoles={["owner","admin","broker","accountant","warehouse","client"]}><PdfStudioPage/></ProtectedRoute>}/><Route path="/documents" element={<ProtectedRoute allowedRoles={operational}><CustomsDocumentManagerPage/></ProtectedRoute>}/><Route path="/knowledge" element={<ProtectedRoute allowedRoles={management}><KnowledgeCenterV2Page/></ProtectedRoute>}/><Route path="/chat" element={<ProtectedRoute><ChatPage/></ProtectedRoute>}/><Route path="/settings/connections" element={<ProtectedRoute allowedRoles={['owner','admin']}><OrgConnectionsPage/></ProtectedRoute>}/><Route path="/settings/messengers" element={<ProtectedRoute allowedRoles={['owner','admin']}><MessengerIntegrationsPage/></ProtectedRoute>}/><Route path="/reminders/login" element={<LoginPage/>}/><Route path="/reminders/share" element={<ProtectedRoute><RemindersPage/></ProtectedRoute>}/><Route path="/reminders/*" element={<ProtectedRoute><RemindersPage/></ProtectedRoute>}/><Route path="/alerts" element={<ProtectedRoute allowedRoles={operational}><CaseAlertsPage/></ProtectedRoute>}/><Route path="/more" element={<ProtectedRoute><div className="native-more-route" /></ProtectedRoute>}/><Route path="/settings/advanced" element={<ProtectedRoute allowedRoles={["owner"]}><AdvancedSettingsPage/></ProtectedRoute>}/><Route path="/settings/*" element={<ProtectedRoute><Settings/></ProtectedRoute>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></CloudflareModeRouteBoundary></Suspense></AppShell></BrowserRouter></AppearanceProvider></QueryCachePersistence></AuthProvider></QueryClientProvider></>}
