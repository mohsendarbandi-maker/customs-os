import { describe, expect, it } from 'vitest';
import { handleIsolatedStagingRequest } from './staging-isolated';

type Profile = {
  id:string;organization_id:string;role:string;client_id:string|null;
  full_name:string;phone:string|null;is_active:boolean;
};
const profile:Profile={
  id:'owner-a',organization_id:'org-a',role:'owner',client_id:null,
  full_name:'Owner',phone:null,is_active:true,
};
const makeEnv=(authenticated=true)=>{
  const forwarded:string[]=[];
  const authCookies:string[]=[];
  const env={
    MIGRATION_ENVIRONMENT:'staging',
    PRODUCTION_DATA_IMPORTED:'false',
    MIGRATION_DB:{
      prepare(sql:string){
        return {
          bind(){return this;},
          async first(){return sql.includes('COUNT(*)')?{count:3}:null;},
          async all(){return {results:[]};},
          async run(){return {meta:{changes:0}};},
        };
      },
      async batch(){return [];},
    },
    LEGACY_STAGING:{
      async fetch(request:Request){
        const url=new URL(request.url);
        if(url.pathname==='/api/auth/session'){
          authCookies.push(request.headers.get('cookie')||'');
          return Response.json(authenticated?{authenticated:true,profile}:{authenticated:false});
        }
        forwarded.push(url.pathname);
        return Response.json({ok:true,forwarded:url.pathname});
      },
    },
    ASSETS:{
      async fetch(request:Request){return new Response('asset:'+new URL(request.url).pathname);}
    },
    __forwarded:forwarded,
    __authCookies:authCookies,
  };
  return env as unknown as Parameters<typeof handleIsolatedStagingRequest>[1] & {
    __forwarded:string[];__authCookies:string[];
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

  it('dispatches declaration routes to the isolated D1 handler after authenticating the session',async()=>{
    const env=makeEnv(true);
    const response=await handleIsolatedStagingRequest(request('/api/declarations'),env);
    const body=await response.json() as {ok:boolean;error:string};
    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error).toBe('SHIPMENT_ID_REQUIRED');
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

  it('serves browser SPA assets from the isolated Worker assets binding',async()=>{
    const env=makeEnv();
    const response=await handleIsolatedStagingRequest(request('/file-manager'),env);
    expect(await response.text()).toBe('asset:/file-manager');
  });
});
