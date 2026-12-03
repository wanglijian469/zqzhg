import {useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {Link, useNavigate, useParams, useSearchParams} from 'react-router-dom';
import {api, APIError, body} from './api';
import {uploadCloudFile} from './oss-upload';
import {usePlatformAccess} from './platform-access';
import {Product3DViewer} from './product-3d-public';
import {useProduct3DText, type Product3DTextKey} from './product-3d-text';
import {imageLimitBytes, useRuntimeConfig} from './runtime-config';
import type {Item, Page} from './types';
import {display, Loading, Modal, Pager, useLanguage, useLoad} from './ui';

type Role='admin'|'merchant';
type Pack={id:number;name:string;name_en:string;initial_cents:number;renewal_cents:number;days:number;enabled:boolean};
type Order={id:number;product_id:number;vendor_id:number;product_name:string;vendor_name:string;package_name:string;package_name_en:string;amount_cents?:number;cost_cents?:number;days:number;kind:'initial'|'renewal';status:Product3DTextKey;payment_status:Product3DTextKey;current_version_id:number;paid_by?:number;paid_at?:string;paid_cents?:number;payment_reference?:string;refunded_by?:number;refunded_at?:string;refunded_cents?:number;refund_reference?:string};
type Detail={order:Order;versions:{id:number;created_at:string}[]|null;photos:{id:number;position:number}[];actions:{id:number;action:Product3DTextKey;to_status:Product3DTextKey;note:string;created_at:string}[];entitlement:{version_id:number;ends_at:string;merchant_paused:boolean;platform_offline:boolean}};
type OrderPage={items:Order[];page:number;page_size:number;total:number};
type Mode='apply'|'orders'|'detail';

const states:Product3DTextKey[]=['pending_payment','paid','in_production','awaiting_merchant','awaiting_publish','completed','cancelled'];
const payments:Product3DTextKey[]=['unpaid','paid','refunded'];
const root=(role:Role)=>`/${role}/product-3d`;
const money=(cents:number)=>`¥${(cents/100).toFixed(2)}`;
const localDate=(value:string,lang:string)=>new Date(value).toLocaleString(lang==='en'?'en-GB':'zh-CN',{timeZone:'Asia/Shanghai'});
function yuan(value:string){return /^\d{1,9}(\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):NaN}
function errorKey(error:unknown):Product3DTextKey {
 if(!(error instanceof APIError))return 'failed';
 switch(error.code){
  case 'product_3d_conflict':return 'conflict';
  case 'product_3d_invalid_request':return 'invalid';
  case 'product_3d_invalid_glb':return 'invalidModel';
  case 'storage_quota_exceeded':return 'quota';
  case 'product_3d_storage_unavailable':case 'oss_unverified':return 'storage';
  case 'file_too_large':case 'unsupported_file':case 'invalid_image':case 'invalid_file_type':return 'uploadError';
  default:return 'failed';
 }
}
function useOperation(){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<Product3DTextKey>();
 const locked=useRef(false);
 const ids=useRef(new Map<string,string>());
 const requestId=(data:unknown)=>{
  const key=JSON.stringify(data);
  if(!ids.current.has(key))ids.current.set(key,crypto.randomUUID());
  return ids.current.get(key)!;
 };
 const complete=(data:unknown)=>ids.current.delete(JSON.stringify(data));
 const run=async(work:()=>Promise<void>)=>{
  if(locked.current)return;
  locked.current=true;setBusy(true);setError(undefined);
  try{await work()}catch(e){setError(errorKey(e))}finally{locked.current=false;setBusy(false)}
 };
 return {busy,error,setError,requestId,complete,run};
}
function Problem({code,retry}:{code?:Product3DTextKey;retry?:()=>void}){
 const t=useProduct3DText();
 return code?<p className="notice error" role="alert">{t(code)} {retry&&<button className="text-link" onClick={retry}>{t('retry')}</button>}</p>:null;
}

export default function Product3DOrders({role,mode='orders'}:{role:Role;mode?:Mode}){
 const t=useProduct3DText();
 const enabled=useRuntimeConfig().capabilities?.product_3d===true;
 if(!enabled)return <p className="notice">{t('unavailable')}</p>;
 return <div className="product-3d-page">
  {role==='merchant'&&<h1>{t(mode==='apply'?'apply':'title')}</h1>}
  {mode==='detail'?<OrderDetail role={role}/>:mode==='apply'?<Application/>:<OrderList role={role}/>}
 </div>;
}

function Panel({role,children}:{role:Role;children:ReactNode}){return <section className={role==='admin'?'admin-card':'workspace-panel'}>{children}</section>}

function OrderList({role}:{role:Role}){
 const t=useProduct3DText();const {lang}=useLanguage();const {can}=usePlatformAccess();
 const [params,setParams]=useSearchParams();
 const [q,setQ]=useState(params.get('q')||'');
 const list=useLoad<OrderPage>(`${root(role)}/orders?${params}`,role);
 const filter=(key:string,value:string)=>setParams(previous=>{
  const next=new URLSearchParams(previous);if(key!=='page')next.delete('page');if(value)next.set(key,value);else next.delete(key);return next;
 });
 return <>
  <Panel role={role}>
   {role==='merchant'&&<Link className="button" to={`${root(role)}/apply`}>{t('apply')}</Link>}
   <form className="product-3d-filters" onSubmit={e=>{e.preventDefault();filter('q',q.trim())}}>
    <label>{t('search')}<input maxLength={100} value={q} onChange={e=>setQ(e.target.value)}/></label>
    <label>{t('state')}<select value={params.get('status')||''} onChange={e=>filter('status',e.target.value)}><option value="">{t('all')}</option>{states.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></label>
    <label>{t('payment')}<select value={params.get('payment_status')||''} onChange={e=>filter('payment_status',e.target.value)}><option value="">{t('all')}</option>{payments.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></label>
    <div className="product-3d-actions"><button className="button" type="submit">{t('filter')}</button></div>
   </form>
   {list.error?<Problem code="failed" retry={list.reload}/>:!list.data?<Loading/>:<>
    {!list.data.items.length&&<p>{t('empty')}</p>}
    <ul className="product-3d-list">{list.data.items.map(o=><li key={o.id}>
     <strong>#{o.id} · {o.product_name}</strong>
     <p>{o.vendor_name} · {lang==='en'&&o.package_name_en||o.package_name} · {t(o.kind)}</p>
     <p>{t(o.status)} · {t(o.payment_status)} {o.amount_cents!==undefined&&`· ${money(o.amount_cents)}`}</p>
     <Link className="text-link" to={`${root(role)}/orders/${o.id}`}>{t('detail')}</Link>
    </li>)}</ul>
    <Pager page={list.data.page} size={list.data.page_size} total={list.data.total} onPage={page=>filter('page',String(page))}/>
   </>}
  </Panel>
  {role==='admin'&&can('product_3d.finance')&&<Packages/>}
 </>;
}

function Application(){
 const t=useProduct3DText();const {lang}=useLanguage();const navigate=useNavigate();const [params]=useSearchParams();
 const productParam=Number(params.get('product_id')||0);
 const renewal=params.get('kind')==='renewal';
 const [q,setQ]=useState('');const [search,setSearch]=useState('');const [page,setPage]=useState(1);
 const [product,setProduct]=useState(productParam);const [pack,setPack]=useState(0);
 const [photos,setPhotos]=useState<File[]>([]);const [consent,setConsent]=useState(false);
 const [progress,setProgress]=useState('');
 const loaded=useRef(new Map<File,number>());
 const abort=useRef<AbortController|null>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 const products=useLoad<Page>(`/merchant/contents?kind=product&page_size=20&page=${page}&q=${encodeURIComponent(search)}`,'merchant',!productParam);
 const selected=useLoad<Item>(`/merchant/contents/${product}`, 'merchant', product>0);
 const packages=useLoad<{items:Pack[]}>(`${root('merchant')}/packages`,'merchant');
 const op=useOperation();
 const send=(e:FormEvent)=>{
  e.preventDefault();if(!product||!pack||(!renewal&&(!photos.length||!consent)))return;
  void op.run(async()=>{
   abort.current=new AbortController();
   const photo_ids:number[]=[];
   try {
    for(const [i,file] of photos.entries()){
     let id=loaded.current.get(file);
     if(!id){
      id=await uploadCloudFile(file,'product_3d_photo','','merchant',abort.current.signal,p=>setProgress(`${i+1}/${photos.length} · ${p}%`),'',{scope:'product_3d_product',id:product});
      loaded.current.set(file,id);
     }
     photo_ids.push(id);
    }
    const payload={product_id:product,package_id:pack,kind:renewal?'renewal':'initial',photo_ids,consent};
    const order=await api<Order>(`${root('merchant')}/orders`,{method:'POST',body:body({...payload,request_id:op.requestId(payload)})},'merchant');
    navigate(`${root('merchant')}/orders/${order.id}`,{replace:true});
   }finally{setProgress('')}
  });
 };
 return <Panel role="merchant">
  <Link className="text-link" to={root('merchant')}>{t('back')}</Link>
  {renewal?<p>{t('renewHint')}</p>:<p>{t('instructions')}</p>}
  {!productParam&&<>
   <form className="product-3d-filters" onSubmit={e=>{e.preventDefault();setSearch(q);setPage(1)}}>
    <label>{t('productSearch')}<input value={q} onChange={e=>setQ(e.target.value)} disabled={op.busy}/></label><div className="product-3d-actions"><button type="submit">{t('filter')}</button></div>
   </form>
   <label>{t('product')} <select disabled={op.busy} value={products.data?.items.some(i=>i.id===product)?product:0} onChange={e=>{setProduct(Number(e.target.value));setPhotos([]);loaded.current.clear()}}>
    <option value="0">{t('select')}</option>{products.data?.items.map(item=><option key={item.id} value={item.id}>{display(item.data,lang,'name')}</option>)}
   </select></label>
   {products.data&&<Pager page={products.data.page} size={products.data.page_size} total={products.data.total} onPage={setPage}/>}
   {products.error&&<Problem code="failed" retry={products.reload}/>}
  </>}
  {selected.data&&<p><strong>{t('selected')} · {display(selected.data.data,lang,'name')}</strong> <Link to="/merchant/products">{t('changeProduct')}</Link></p>}
  {selected.error&&<Problem code="failed" retry={selected.reload}/>}
  {!product&&<p>{t('noProduct')}</p>}
  {packages.error?<Problem code="failed" retry={packages.reload}/>:!packages.data?<Loading/>:!packages.data.items.length?<p>{t('noPackages')}</p>:<form className="product-3d-form" onSubmit={send}>
   <label>{t('packages')}<select required value={pack||''} disabled={op.busy} onChange={e=>setPack(Number(e.target.value))}>
    <option value="">{t('select')}</option>{packages.data.items.map(p=><option key={p.id} value={p.id}>{lang==='en'&&p.name_en||p.name} · {money(renewal?p.renewal_cents:p.initial_cents)} · {t('duration')} {p.days}</option>)}
   </select></label>
   {!renewal&&<>
    <label>{t('photos')}<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={op.busy} onChange={e=>{
     const next=[...photos,...Array.from(e.target.files||[])];e.target.value='';
     if(next.length>12||next.some(f=>f.size>Math.min(imageLimitBytes(),10*1024**2)||f.size===0)){op.setError('uploadError');return}
     setPhotos(next);op.setError(undefined);
    }}/><small>{t('photoLimit')}</small></label>
    <ul className="product-3d-list">{photos.map((f,i)=><li key={`${f.name}-${i}`}>{f.name} <button className="text-link" type="button" disabled={op.busy} onClick={()=>{setPhotos(photos.filter((_,index)=>index!==i));loaded.current.delete(f)}}>{t('remove')}</button></li>)}</ul>
    <label className="product-3d-check"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('consent')}</label>
   </>}
   <button className="button" disabled={op.busy||!selected.data||!pack||(!renewal&&(!photos.length||!consent))}>{t('send')}</button>
   {progress&&<p role="status">{t('upload')} {progress}</p>}
  </form>}
  <Problem code={op.error}/>
 </Panel>;
}

function OrderDetail({role}:{role:Role}){
 const {id}=useParams();const {lang}=useLanguage();const t=useProduct3DText();const {can}=usePlatformAccess();
 const path=`${root(role)}/orders/${id}`;
 const detail=useLoad<Detail>(path,role);
 const op=useOperation();
 const [choice,setChoice]=useState<Product3DTextKey>();const [note,setNote]=useState('');const [reference,setReference]=useState('');const [amount,setAmount]=useState('');
 const [version,setVersion]=useState<number>();const [photo,setPhoto]=useState('');
 if(detail.error)return <Problem code="failed" retry={detail.reload}/>;
 if(!detail.data)return <Loading/>;
 const {order:o,entitlement:h,versions,photos,actions}=detail.data;
 const allowed:Product3DTextKey[]=[];
 const finance=role==='admin'&&can('product_3d.finance');
 const operate=role==='admin'&&can('product_3d.operate');
 const publish=role==='admin'&&can('product_3d.publish');
 const merchant=role==='merchant';
 if(o.status==='pending_payment'){if(merchant||operate)allowed.push('cancel');if(finance)allowed.push('pay')}
 if(finance&&o.payment_status==='paid'&&o.status!=='completed')allowed.push('refund');
 if(finance&&o.payment_status!=='unpaid')allowed.push('cost');
 if(operate&&o.status==='paid')allowed.push('start');
 if(merchant&&o.status==='awaiting_merchant')allowed.push('confirm','request_changes');
 if(publish&&o.status==='awaiting_publish')allowed.push('publish','reject');
 if(o.status==='completed'&&h.version_id){if(merchant)allowed.push(h.merchant_paused?'resume':'pause');if(publish)allowed.push(h.platform_offline?'restore':'offline')}
 const apply=(action:Product3DTextKey,fields:Record<string,unknown>={})=>op.run(async()=>{
  const payload={action,version_id:o.current_version_id,...fields};
  await api(`${path}/actions`,{method:'POST',body:body({...payload,request_id:op.requestId(payload)})},role);
  op.complete(payload);
  setChoice(undefined);setVersion(undefined);detail.reload();
 });
 const monetary=choice==='pay'||choice==='refund'||choice==='cost';
 const receipt=choice==='pay'||choice==='refund';
 const feedback=choice==='request_changes'||choice==='reject';
 return <>
  <Panel role={role}>
   <Link className="text-link" to={root(role)}>{t('back')}</Link>
   <h2>#{o.id} · {o.product_name}</h2><p>{o.vendor_name} · {lang==='en'&&o.package_name_en||o.package_name}</p>
   <dl><dt>{t('state')}</dt><dd>{t(o.status)}</dd><dt>{t('payment')}</dt><dd>{t(o.payment_status)}</dd>
   {o.amount_cents!==undefined&&<><dt>{t('money')}</dt><dd>{money(o.amount_cents)}</dd></>}
   {finance&&o.cost_cents!==undefined&&<><dt>{t('cost')}</dt><dd>{money(o.cost_cents)}</dd></>}
   <dt>{t('duration')}</dt><dd>{o.days}</dd>
   {h.version_id>0&&<><dt>{t('expiry')}</dt><dd>{localDate(h.ends_at,lang)} · {t(new Date(h.ends_at).valueOf()<=Date.now()?'expired':'active')}{h.merchant_paused&&` · ${t('onHold')}`}{h.platform_offline&&` · ${t('removed')}`}</dd></>}
   </dl>
   {finance&&(o.paid_at||o.refunded_at)&&<section><h3>{t('receipts')}</h3>
    {o.paid_at&&<p>{t('receiptTime')} {localDate(o.paid_at,lang)} · {money(o.paid_cents||0)} · {t('operator')} #{o.paid_by} · {o.payment_reference}</p>}
    {o.refunded_at&&<p>{t('refundTime')} {localDate(o.refunded_at,lang)} · {money(o.refunded_cents||0)} · {t('operator')} #{o.refunded_by} · {o.refund_reference}</p>}
   </section>}
   {merchant&&o.status==='pending_payment'&&<p className="notice">{t('payHint')}</p>}
   <div className="product-3d-actions">
    {allowed.map(a=><button type="button" key={a} disabled={op.busy} onClick={()=>{
     setChoice(a);setNote('');setReference('');op.setError(undefined);
     setAmount(a==='cost'?((o.cost_cents||0)/100).toFixed(2):o.amount_cents===undefined?'':(o.amount_cents/100).toFixed(2));
    }}>{t(a==='cost'?'costInput':a)}</button>)}
    {merchant&&h.version_id>0&&o.status==='completed'&&<Link className="button" to={`${root(role)}/apply?product_id=${o.product_id}&kind=renewal`}>{t('renew')}</Link>}
   </div>
   {!choice&&<Problem code={op.error}/>}
  </Panel>
  {photos.length>0&&<Panel role={role}>
   <h3>{t('photos')}</h3><ul className="product-3d-list">{photos.map(p=><li key={p.id}>#{p.position+1} <button type="button" onClick={()=>void op.run(async()=>setPhoto((await api<{url:string}>(`${path}/photos/${p.id}`,{},role)).url))}>{t('preview')}</button> <button type="button" onClick={()=>void op.run(async()=>{const r=await api<{url:string}>(`${path}/photos/${p.id}?download=1`,{},role);const link=document.createElement('a');link.href=r.url;link.referrerPolicy='no-referrer';link.click()})}>{t('download')}</button></li>)}</ul>
   {photo&&<img className="product-3d-photo" src={photo} alt={t('photos')} referrerPolicy="no-referrer"/>}
  </Panel>}
  {(merchant||operate||publish)&&!!versions?.length&&<Panel role={role}>
   <h3>{t('versions')}</h3>
   <div className="product-3d-actions">{versions.map(v=><button type="button" key={v.id} aria-pressed={version===v.id} onClick={()=>setVersion(current=>current===v.id?undefined:v.id)}>#{v.id} · {t('preview')}</button>)}</div>
   {version&&<Product3DViewer key={version} path={`${path}/versions/${version}`} role={role}/>}
  </Panel>}
  {operate&&o.status==='in_production'&&<UploadVersion order={o} path={path} submit={(model,cover)=>apply('submit_version',{model_id:model,cover_id:cover})}/>}
  {!!actions.length&&<Panel role={role}><h3>{t('timeline')}</h3><ul className="product-3d-list">{actions.map(a=><li key={a.id}>{localDate(a.created_at,lang)} · {t(a.action)} → {t(a.to_status)}{a.note&&<p>{a.note}</p>}</li>)}</ul></Panel>}
  {choice&&<Modal close={()=>{if(!op.busy)setChoice(undefined)}} closeDisabled={op.busy} labelledBy="product-3d-action-title">
   <h2 id="product-3d-action-title">{t(choice==='cost'?'costInput':choice)}</h2>
   <form className="product-3d-form" onSubmit={e=>{
    e.preventDefault();const cents=yuan(amount);
    if(monetary&&!Number.isFinite(cents)){op.setError('invalid');return}
    void apply(choice,monetary?{amount_cents:cents,reference}:feedback?{note}:{});
   }}>
    {o.current_version_id>0&&['publish','reject','confirm','request_changes'].includes(choice)&&<p>{t('versions')} #{o.current_version_id}</p>}
    {monetary&&<label>{t(choice==='cost'?'costInput':'amountInput')}<input inputMode="decimal" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>}
    {receipt&&<label>{t('reference')}<input required maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/></label>}
    {feedback&&<label>{t('note')}<textarea required maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>}
    <Problem code={op.error}/><button className="button" disabled={op.busy}>{t('save')}</button>
   </form>
  </Modal>}
 </>;
}

function UploadVersion({order,path,submit}:{order:Order;path:string;submit:(model:number,cover:number)=>Promise<void>}){
 const t=useProduct3DText();const op=useOperation();
 const [model,setModel]=useState(0);const [cover,setCover]=useState(0);const [preview,setPreview]=useState(false);const [progress,setProgress]=useState('');
 const abort=useRef<AbortController|null>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 const upload=(file:File,kind:'model'|'cover')=>void op.run(async()=>{
  abort.current=new AbortController();
  try{
   const id=await uploadCloudFile(file,`product_3d_${kind}`,'','admin',abort.current.signal,p=>setProgress(`${t(kind)} · ${p}%`),'',{scope:'product_3d_order',id:order.id});
   if(kind==='model'){setModel(id);setPreview(true)}else setCover(id);
  }finally{setProgress('')}
 });
 return <Panel role="admin">
  <h3>{t('submit_version')}</h3><p>{t('glbHelp')}</p>
  <div className="product-3d-form">
   <label>{t('model')}<input type="file" accept=".glb,model/gltf-binary" disabled={op.busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)upload(f,'model')}}/>{model>0&&t('uploadReady')}</label>
   <label>{t('cover')}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={op.busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)upload(f,'cover')}}/>{cover>0&&t('uploadReady')}</label>
   <p>{t('useCapture')}</p>
   {!!model&&<button type="button" className="text-link" aria-expanded={preview} onClick={()=>setPreview(!preview)}>{t('preview')}</button>}
   {preview&&!!model&&<Product3DViewer key={model} path={`${path}/uploaded/${model}`} role="admin" onCapture={op.busy?undefined:file=>upload(file,'cover')}/>}
   {progress&&<p role="status">{progress}</p>}
   <Problem code={op.error}/>
   <button type="button" className="button" disabled={!model||!cover||op.busy} onClick={()=>void op.run(()=>submit(model,cover))}>{t('submit_version')}</button>
  </div>
 </Panel>;
}

function Packages(){
 const t=useProduct3DText();const op=useOperation();
 const path=`${root('admin')}/packages`;
 const packages=useLoad<{items:Pack[]}>(path,'admin');
 const [editing,setEditing]=useState<Pack>();const [initial,setInitial]=useState('');const [renewal,setRenewal]=useState('');
 const edit=(p:Pack)=>{setEditing(p);setInitial(p.initial_cents?(p.initial_cents/100).toFixed(2):'');setRenewal(p.renewal_cents?(p.renewal_cents/100).toFixed(2):'');op.setError(undefined)};
 return <Panel role="admin">
  <h2>{t('packages')}</h2>
  <button type="button" onClick={()=>edit({id:0,name:'',name_en:'',initial_cents:0,renewal_cents:0,days:30,enabled:false})}>{t('newPackage')}</button>
  {packages.error?<Problem code="failed" retry={packages.reload}/>:!packages.data?<Loading/>:<ul className="product-3d-list">{packages.data.items.map(p=><li key={p.id}>{p.name} · {t('duration')} {p.days} · {t('initial')} {money(p.initial_cents)} · {t('renewal')} {money(p.renewal_cents)} <button className="text-link" type="button" onClick={()=>edit(p)}>{t('editPackage')}</button></li>)}</ul>}
  {editing&&<Modal close={()=>{if(!op.busy)setEditing(undefined)}} closeDisabled={op.busy} labelledBy="product-3d-package-title">
   <h2 id="product-3d-package-title">{t(editing.id?'editPackage':'newPackage')}</h2>
   <form className="product-3d-form" onSubmit={e=>{
    e.preventDefault();const initial_cents=yuan(initial),renewal_cents=yuan(renewal);
    if(!(initial_cents>0&&renewal_cents>0)){op.setError('invalid');return}
    const {id,...p}=editing;
    void op.run(async()=>{await api(id?`${path}/${id}`:path,{method:id?'PUT':'POST',body:body({...p,initial_cents,renewal_cents})},'admin');setEditing(undefined);packages.reload()});
   }}>
    <label>{t('packageName')}<input required maxLength={100} value={editing.name} onChange={e=>setEditing({...editing,name:e.target.value})}/></label>
    <label>{t('packageNameEN')}<input maxLength={100} value={editing.name_en} onChange={e=>setEditing({...editing,name_en:e.target.value})}/></label>
    <label>{t('initialPrice')}<input required inputMode="decimal" value={initial} onChange={e=>setInitial(e.target.value)}/></label>
    <label>{t('renewalPrice')}<input required inputMode="decimal" value={renewal} onChange={e=>setRenewal(e.target.value)}/></label>
    <label>{t('duration')}<input required type="number" min="1" max="3650" value={editing.days} onChange={e=>setEditing({...editing,days:Number(e.target.value)})}/></label>
    <label className="product-3d-check"><input type="checkbox" checked={editing.enabled} onChange={e=>setEditing({...editing,enabled:e.target.checked})}/>{t('enabled')}</label>
    <Problem code={op.error}/><button className="button" disabled={op.busy}>{t('save')}</button>
   </form>
  </Modal>}
 </Panel>;
}
