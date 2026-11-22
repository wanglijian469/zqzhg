// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api} from './api';
import {configureRuntime} from './runtime-config';
const documents=['terms','privacy','showroom-agreement'].map((key,index)=>({id:index+1,key,version:2,digest:key+'-v2'}));
beforeEach(()=>{sessionStorage.setItem('zqzt.merchant','test-owner');configureRuntime({version:1,site:{name:'',name_en:'',web_url:'',api_url:'',media_url:''},uploads:{image_mib:10,video_mib:200,pdf_mib:50,default_quota_bytes:200000000}})});
afterEach(()=>{vi.unstubAllGlobals();sessionStorage.clear()});
it('checks accepted versions and submits without new acceptance when they match',async()=>{
 const fetcher=vi.fn(async(url:string,_options?:RequestInit)=>Response.json(url.endsWith('/merchant/verification')
  ? {documents,acceptances:documents.map(doc=>({document_id:doc.id,digest:doc.digest}))} : {ok:true}));
 vi.stubGlobal('fetch',fetcher);
 await api('/merchant/contents/4/submit',{method:'POST',body:JSON.stringify({revision_id:9})},'merchant');
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual(['/api/v1/merchant/verification','/api/v1/merchant/contents/4/submit']);
 expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({revision_id:9});
});
it('does not add acceptance to an ordinary draft save',async()=>{const fetcher=vi.fn(async()=>new Response('{}'));vi.stubGlobal('fetch',fetcher);await api('/merchant/contents/4/draft',{method:'PUT',body:JSON.stringify({revision_id:9,data:{name:'草稿'}})},'merchant');expect(fetcher).toHaveBeenCalledTimes(1)});
