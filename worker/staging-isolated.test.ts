import { describe, expect, it } from 'vitest';
import { handleIsolatedStagingRequest } from './staging-isolated';

type Profile = {
  id:string;organization_id:string;role:string;client_id:string|null;
  full_name:string;phone:string|null;is_active:boolean;
};
type UploadedDocument = {
  pathname:string;
  fileName:string|null;
  contentType:string|null;
  size:number;
  idempotencyKey:string|null;
  cookie:string|null;
  bytes:Uint8Array;
  backupSecretHeader:string|null;
};
const baseProfile:Profile={
  id:'owner-a',organization_id:'org-a',role:'owner',client_id:null,
  full_name:'Owner',phone:null,is_active:true,
};
const makeEnv=(authenticated=true,role='owner')=>{
  const forwarded:string[]=[];
  const authCookies:string[]=[];
  const uploads:UploadedDocument[]=[];
  const queries:string[]=[];
  const env={
    MIGRATION_ENVIRONMENT:'staging',
    PRODUCTION_DATA_IMPORTED:'false',
    D1_BACKUP_ENCRYPTION_KEY:'test-only-key-for-encrypted-backup-bridge-64-bytes',
    MIGRATION_DB:{
      prepare(sql:string){
        let values:unknown[]=[];
        const statement={
          bind(...next:unknown[]){values=next;return statement;},
          async first(){
            queries.push(sql);
            if(sql.includes('COUNT(*) AS count FROM profiles'))return {count:3};
            return null;
          },
          async all(){
            queries.push(sql);
            if(sql.includes('FROM file_manager_folders'))return {results:[{id:'root-folder-id'}]};
            if(sql.includes('FROM sqlite_master')){
              return {results:[{
                type:'table',name:'backup_fixture',tbl_name:'backup_fixture',
                sql:'CREATE TABLE backup_fixture (id TEXT PRIMARY KEY, label TEXT)',
              }]};
            }
            if(sql.startsWith('SELECT * FROM "backup_fixture"')){
              return {results:[{id:'row-1',label:'customs-data-fixture'}]};
            }
            return {results:[]};
          },
          async run(){queries.push(sql);return {meta:{changes:0}};},
        };
        return statement;
      },
      async batch(){return [];},
    },
    LEGACY_STAGING:{
      async fetch(request:Request){
        const url=new URL(request.url);
        if(url.pathname==='/api/auth/session'){
          authCookies.push(request.headers.get('cookie')||'');
          return Response.json(authenticated
            ? {authenticated:true,profile:{...baseProfile,role}}
            : {authenticated:false});
        }
        forwarded.push(url.pathname);
        if(url.pathname==='/api/file-manager/uploads'){
          const headers=request.headers;
          uploads.push({
            pathname:url.pathname,
            fileName:headers.get('x-file-name'),
            contentType:headers.get('content-type'),
            size:Number(headers.get('x-file-size')||0),
            idempotencyKey:headers.get('idempotency-key'),
            cookie:headers.get('cookie'),
            bytes:new Uint8Array(await request.arrayBuffer()),
            backupSecretHeader:headers.get('D1_BACKUP_ENCRYPTION_KEY'),
          });
          return Response.json({
            ok:true,fileAssetId:'telegram-asset-id',externalMessageId:'telegram-message-id',
            sizeBytes:Number(headers.get('x-file-size')||0),uploadJobId:'upload-job-id',
          },{status:201});
        }
        return Response.json({ok:true,forwarded:url.pathname});
      },
    },
    ASSETS:{
      async fetch(request:Request){return new Response('asset:'+new URL(request.url).pathname);}
    },
    __forwarded:forwarded,
    __authCookies:authCookies,
    __uploads:uploads,
    __queries:queries,
  };
  return env as unknown as Parameters<typeof handleIsolatedStagingRequest>[1] & {
    __forwarded:string[];
    __authCookies:string[];
    __uploads:UploadedDocument[];
    __queries:string[];
  };
};
const request=(path:string,init:RequestInit={})=>new Request('https://customs-os-migration-staging-isolated.mohsen-darbandi.workers.dev'+path,{
  ...init,
  headers:{origin:'https://customs-os-migration-staging-isolated.mohsen-darbandi.workers.dev',...(init.headers||{})},
});

describe('isolated Cloudflare staging gateway',()=>{
  it('serves an isolated workers.dev health document without changing production routes',async()=>{
    const env=makeEnv();
    const response=await handleIsolatedStagingRequest(request('/health'),env);
    const body=await response.json() as {ok:boolean;workerIsolation:string;service:string};
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.workerIsolation).toBe('workers.dev-only');
    expect(body.service).toBe('customs-os-migration-staging-isolated');
  });

  it('forwards authentication to the legacy Worker and preserves the session cookie',async()=>{
    const env=makeEnv();
    const response=await handleIsolatedStagingRequest(request('/api/auth/session',{headers:{cookie:'__Host-cos-session=abc'}}),env);
    const body=await response.json() as {authenticated:boolean;profile:Profile};
    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect(env.__forwarded).toHaveLength(0);
    expect(env.__authCookies[0]).toContain('__Host-cos-session=abc');
  });

  it('returns 401 from new D1 routes when the legacy auth session is absent',async()=>{
    const env=makeEnv(false);
    const response=await handleIsolatedStagingRequest(request('/api/declarations?shipmentId=shipment-a'),env);
    expect(response.status).toBe(401);
    expect(env.__forwarded).toHaveLength(0);
  });

  it('allows broker and warehouse sessions to reach D1 role checks rather than rejecting them at the gateway',async()=>{
    for(const role of ['broker','warehouse','accountant','client']){
      const env=makeEnv(true,role);
      const response=await handleIsolatedStagingRequest(request('/api/declarations'),env);
      const body=await response.json() as {error?:string};
      expect(response.status,role).not.toBe(401);
      expect(body.error,role).toBe('SHIPMENT_ID_REQUIRED');
      expect(env.__forwarded,role).toHaveLength(0);
    }
  });

  it('dispatches declaration routes to the isolated D1 handler after authenticating the session',async()=>{
    const env=makeEnv(true);
    const response=await handleIsolatedStagingRequest(request('/api/declarations'),env);
    const body=await response.json() as {ok:boolean;error:string};
    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error).toBe('SHIPMENT_ID_REQUIRED');
    expect(env.__forwarded).toHaveLength(0);
  });

  it('routes authenticated chat API requests to the isolated D1 handler',async()=>{
    const env=makeEnv();
    const cookie='__Host-customs_os_session='+'a'.repeat(64);
    const response=await handleIsolatedStagingRequest(request('/api/chat/users',{headers:{cookie}}),env);
    const body=await response.json() as {ok:boolean;users:Array<unknown>};
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.users).toEqual([]);
    expect(env.__forwarded).toHaveLength(0);
    expect(env.__authCookies[0]).toContain(cookie);
    expect(env.__queries.some((sql)=>sql.includes('FROM profiles')&&sql.includes('organization_id=?'))).toBe(true);
  });

  it('rejects chat API requests without a valid legacy staging session',async()=>{
    const env=makeEnv(false);
    const response=await handleIsolatedStagingRequest(request('/api/chat/users'),env);
    expect(response.status).toBe(401);
    expect(env.__forwarded).toHaveLength(0);
  });

  it('keeps already-migrated File Manager APIs on the existing staging service binding',async()=>{
    const env=makeEnv();
    const response=await handleIsolatedStagingRequest(request('/api/file-manager/archive-status'),env);
    const body=await response.json() as {ok:boolean;forwarded:string};
    expect(response.status).toBe(200);
    expect(body.forwarded).toBe('/api/file-manager/archive-status');
    expect(env.__forwarded).toEqual(['/api/file-manager/archive-status']);
  });

  it('sends an encrypted D1 backup to the existing Telegram upload service and requires an archive receipt',async()=>{
    const env=makeEnv(true,'owner');
    const response=await handleIsolatedStagingRequest(
      request('/api/file-manager/uploads/db-backup',{method:'POST',headers:{cookie:'__Host-cos-session=owner-session'}}),
      env,
    );
    const body=await response.json() as {
      ok:boolean;backup:{
        fileName:string;sizeBytes:number;sha256:string;telegramMessageId:string;
        fileAssetId:string;rowCount:number;encrypted:boolean;binaryStorage:string;
      };
    };
    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.backup.encrypted).toBe(true);
    expect(body.backup.binaryStorage).toBe('telegram');
    expect(body.backup.telegramMessageId).toBe('telegram-message-id');
    expect(body.backup.fileAssetId).toBe('telegram-asset-id');
    expect(body.backup.rowCount).toBe(1);
    expect(env.__uploads).toHaveLength(1);
    const uploaded=env.__uploads[0];
    expect(uploaded.pathname).toBe('/api/file-manager/uploads');
    expect(uploaded.fileName).toContain('CustomsOS-D1-');
    expect(uploaded.fileName).toContain('.cosdb');
    expect(uploaded.contentType).toBe('application/octet-stream');
    expect(uploaded.size).toBe(uploaded.bytes.byteLength);
    expect(uploaded.size).toBeLessThan(20*1024*1024);
    expect(uploaded.idempotencyKey).toMatch(/^d1-backup-[a-f0-9]{64}$/);
    expect(uploaded.cookie).toContain('__Host-cos-session=owner-session');
    expect(uploaded.backupSecretHeader).toBeNull();
    expect(new TextDecoder().decode(uploaded.bytes.slice(0,8))).toBe('COSD1BK1');
    expect(env.__forwarded).toEqual(['/api/file-manager/uploads']);
    expect(env.__authCookies).toHaveLength(1);
  });

  it('does not send a database backup for unauthenticated or non-admin sessions',async()=>{
    const anonymous=makeEnv(false,'owner');
    const anonymousResponse=await handleIsolatedStagingRequest(
      request('/api/file-manager/uploads/db-backup',{method:'POST'}),anonymous,
    );
    expect(anonymousResponse.status).toBe(401);
    expect(anonymous.__uploads).toHaveLength(0);

    const broker=makeEnv(true,'broker');
    const brokerResponse=await handleIsolatedStagingRequest(
      request('/api/file-manager/uploads/db-backup',{method:'POST'}),broker,
    );
    expect(brokerResponse.status).toBe(403);
    expect(broker.__uploads).toHaveLength(0);
  });

  it('does not proxy a backup when the encryption key is absent',async()=>{
    const env=makeEnv();
    (env as unknown as {D1_BACKUP_ENCRYPTION_KEY?:string}).D1_BACKUP_ENCRYPTION_KEY=undefined;
    const response=await handleIsolatedStagingRequest(
      request('/api/file-manager/uploads/db-backup',{method:'POST'}),env,
    );
    expect(response.status).toBe(503);
    expect(env.__uploads).toHaveLength(0);
  });

  it('serves browser SPA assets from the isolated Worker assets binding',async()=>{
    const env=makeEnv();
    const response=await handleIsolatedStagingRequest(request('/file-manager'),env);
    expect(await response.text()).toBe('asset:/file-manager');
  });
});
