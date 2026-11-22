import {apiURL,loadRuntime,runtimeConfig} from './runtime-config';
import {recordPublicResponse} from './analytics';
import {requireMerchantAgreements} from './merchant-agreement-gate';
let publicRetryUntil=0;
export const publicRetrySeconds=()=>Math.max(0,Math.ceil((publicRetryUntil-Date.now())/1000));
export class APIError extends Error { constructor(public code: string, public fields:import("./form-guide").FieldIssue[]=[]) { super(code); } }
export function token(role: 'admin' | 'merchant') { return sessionStorage.getItem('zqzt.' + role) || ''; }
const merchantAgreementAction = /^\/merchant\/(?:(?:contents|resources)\/\d+\/submit|ai-import\/tasks(?:\/\d+\/(?:(?:company|products)\/submit|batches\/\d+\/retry))?)(?:\?|$)/;

export async function api<T>(path: string, options: RequestInit = {}, role?: 'admin' | 'merchant'): Promise<T> {
 const guarded = role === 'merchant' && options.method === 'POST' && merchantAgreementAction.test(path);
 const session = guarded ? token('merchant') : '';
 if (!session) return request<T>(path, options, role);
 await requireMerchantAgreements();
 if (token('merchant') !== session) throw new APIError('sessionExpired');
 try {
  return await request<T>(path, options, role);
 } catch (error) {
  if (!(error instanceof APIError) || error.code !== 'agreement_required' || token('merchant') !== session) throw error;
  await requireMerchantAgreements();
  if (token('merchant') !== session) throw new APIError('sessionExpired');
  return request<T>(path, options, role);
 }
}

async function request<T>(path: string, options: RequestInit, role?: 'admin' | 'merchant'): Promise<T> {
 await loadRuntime();
 if(role&&runtimeConfig().capabilities?.oss_direct_upload&&options.body instanceof FormData&&/^\/(merchant|admin)\/(?:media|(?:contents|resources)\/\d+\/media)$/.test(path)){
  const file=options.body.get('file');if(file instanceof File){try{const {uploadCloudFile}=await import('./oss-upload');const id=await uploadCloudFile(file,'image',String(options.body.get('purpose')||'unknown'),role,options.signal||new AbortController().signal,()=>{},path);return {id} as T}catch(e){if(role!=='admin'||(e as APIError).code!=='forbidden')throw e}}
 }
 const protectedRead=(!options.method||options.method==='GET')&&/^\/public\/(?:industry-map|vendors|products|showrooms|resources|home|favorites\/resolve)(?:\/|\?|$)/.test(path);
 if(!role&&protectedRead&&publicRetrySeconds()>0)throw new APIError('public_rate_limited');
 const headers = new Headers(options.headers); if (!(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
 if (role && token(role)) headers.set('Authorization', 'Bearer ' + token(role));
 let res: Response; try {res = await fetch(apiURL(path), {credentials:'same-origin',...options, headers, signal: options.signal || AbortSignal.timeout(30000)});} catch {throw new APIError('network_error');}
 if (!res.ok) {if(!role&&protectedRead&&res.status===429){const delay=Number(res.headers.get('Retry-After')||60);publicRetryUntil=Date.now()+Math.min(3600,Math.max(1,Number.isFinite(delay)?delay:60))*1000;} if(role==='admin'&&res.status===401)window.dispatchEvent(new Event('zqzt.admin.expired'));if(role==='merchant'&&res.status===401)window.dispatchEvent(new Event('zqzt.merchant.expired'));const body = await res.json().catch(() => ({})); throw new APIError(!role&&protectedRead&&res.status===429?'public_rate_limited':body.error?.code || 'internal_error',body.error?.fields||[]);} const result=await res.json();if(!role)recordPublicResponse(path,result);return result;
}
export const body = (data: unknown) => JSON.stringify(data);
