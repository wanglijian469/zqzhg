import {formatReferencePrice} from './reference-price';
import {Product3DReview} from './product-3d-review';
import {Product3DPublic} from './product-3d-public';
import {cleanProductText,legacyParametersVisible} from './product-presentation';
import {ProductSpecifications,PublicProductParameters,publicProductParametersID} from './product-specifications';
import {ProductQualityPanel} from './product-quality';
import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,ArrowUpRight,Building2,Check,ChevronLeft,ChevronRight,ImageIcon,Search,X} from 'lucide-react';
import {api,token,publicRetrySeconds} from './api';
import {mediaURL} from './runtime-config';
import {OptimizedMediaImage,useViewportMatch,type MediaImageProps} from './media-image';
import type {Data,Item,Lang,Taxonomy} from './types';
import {useHall} from './halls';
import {PublicPhone} from './public-mobile';
import {vendorPath} from './showroom-share';
import {AnnotatedGallery,companyGallery} from './company-portal';
import {ProfilePreview} from './company-profile';
import {TaxonomySummary} from './taxonomy-summary';
import {BrowsePage} from './browse-page';
import {useWorkspaceBack} from './mobile-workspace';
export const Language = createContext({lang: 'zh' as Lang, toggle: () => {}, t: (key: string) => key});
export function useLanguage(){return useContext(Language);}
type ConfirmationOptions={title?:string;cancelLabel?:string;tone?:'primary'|'danger'};
export const Confirmation = createContext<(message:string,confirmLabel?:string,options?:ConfirmationOptions)=>Promise<boolean>>(async()=>false);
export function ConfirmationProvider({children}:{children:React.ReactNode}){
 const {t}=useLanguage();const [request,setRequest]=useState<{message:string;confirmLabel?:string;options?:ConfirmationOptions;resolve:(answer:boolean)=>void}>();
 const answer=(accepted:boolean)=>{request?.resolve(accepted);setRequest(undefined)};
 return <Confirmation.Provider value={(message,confirmLabel,options)=>new Promise(resolve=>setRequest({message,confirmLabel,options,resolve}))}>{children}{request&&<Modal className="confirmation-modal" labelledBy="confirmation-title" close={()=>answer(false)}><h2 id="confirmation-title">{request.options?.title||t('confirmActionTitle')}</h2><p className="confirmation-message">{request.message}</p><div className="confirmation-actions"><button className="button secondary" onClick={()=>answer(false)}>{request.options?.cancelLabel||t('cancel')}</button><button className={`button ${request.options?.tone==='primary'?'confirmation-primary':'danger'}`} onClick={()=>answer(true)}>{request.confirmLabel||t('offline')}</button></div></Modal>}</Confirmation.Provider>;
}
export function useLoad<T>(path:string,role?:'admin'|'merchant',enabled=true){
 const [version,setVersion]=useState(0);const session=role?token(role):'';const requestKey=JSON.stringify([path,role,session,version,enabled]);
 const [result,setResult]=useState<{key:string;data?:T;error?:string}>();
 useEffect(()=>{if(!enabled)return;let active=true;const controller=new AbortController();const current=()=>active&&(!role||token(role)===session);api<T>(path,{signal:controller.signal},role).then(data=>{if(current())setResult({key:requestKey,data})}).catch(e=>{if(current())setResult({key:requestKey,error:e.code||'internal_error'})});return()=>{active=false;controller.abort()};},[path,role,session,requestKey,enabled]);
 // Route changes render before effects run; only expose the current request's response.
 const current=result?.key===requestKey?result:undefined;
 return {data:current?.data,error:current?.error||'',reload:()=>setVersion(v=>v+1)};
}
export function ErrorState({code,retry}:{code:string;retry?:()=>void}){const {t}=useLanguage();const [wait,setWait]=useState(0);useEffect(()=>{if(code!=='public_rate_limited'){setWait(0);return}const tick=()=>setWait(publicRetrySeconds());tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer)},[code]);return <div className="notice error" role="alert"><p>{t(code)}</p>{wait>0&&<p role="status">{t('retryAfterSeconds')}：{wait}</p>}{retry&&<button className="button secondary" disabled={wait>0} onClick={retry}>{t('retry')}</button>}</div>}
export function Loading(){const {t}=useLanguage();return <div className="loading"><span className="spinner"/>{t('loading')}</div>}
function Empty({search=false,kind='vendor'}:{search?:boolean;kind?:'vendor'|'product'}){const {t}=useLanguage();return <div className="empty"><span className="empty-icon">{search?<Search size={28}/>:<Building2 size={28}/>}</span><h3>{t(kind==='product'?'noProductResults':search?'noResults':'emptyTitle')}</h3><p>{t(kind==='product'?'noProductResultsDesc':search?'noResultsDesc':'emptyDesc')}</p><Link className="text-link" to={kind==='product'?'/browse/products':search?'/browse':'/join'}>{t(search?'clear':'join')}<ArrowRight size={16}/></Link></div>}
export function SectionTitle({title,subtitle,to}:{title:string;subtitle?:string;to?:string}){const {t}=useLanguage();return <div className="section-title"><div><h2>{t(title)}</h2>{subtitle&&<p>{t(subtitle)}</p>}</div>{to&&<Link to={to} className="text-link">{t('all')}<ArrowUpRight size={17}/></Link>}</div>}
export function reviewText(note:string){return note.replace(/^(本地采集导入 V\d+) SHA256:[a-f0-9]{64}$/, '$1')}
export function display(data:Data,lang:Lang,field:'name'|'description'){return lang==='en'&&data[`${field}_en`]?data[`${field}_en`]:data[field]}
export function MediaImage(props:MediaImageProps){
 const {t}=useLanguage();return <OptimizedMediaImage {...props} unavailableLabel={t('imageUnavailable')}/>;
}
function ProductReferencePrice({data,label=false}:{data:Data;label?:boolean}){
 const {t}=useLanguage();
 return <p className="product-reference-price">{label&&<span>{t('referencePrice')}</span>}<strong>{formatReferencePrice(data.reference_price,t('priceNegotiable'))}</strong></p>;
}
export function ItemCard({item,returnTo}:{item:Item;returnTo?:string}){const {lang,t}=useLanguage();return <Link className={"item-card "+item.kind} to={item.kind==='vendor'?vendorPath(item):'/products/'+item.id} state={returnTo?{returnTo}:undefined}><div className={'card-image '+(!item.data.media_ids?.length?'no-image':'')}>{item.data.media_ids?.[0]?<MediaImage id={item.data.media_ids[0]} alt={display(item.data,lang,'name')}/>:<Building2 size={34}/>}<span className="card-arrow"><ArrowUpRight size={18}/></span></div><div className="card-content"><div className="eyebrow">{item.kind==='vendor'?item.data.region_name:t('description')}</div><h3>{display(item.data,lang,'name')}{item.demonstration&&<small className="badge">{lang==='zh'?'演示':'Demo'}</small>}</h3>{item.kind==='vendor'&&item.data.main_products&&<p>{item.data.main_products}</p>}{item.kind==='product'&&<ProductReferencePrice data={item.data}/>}</div></Link>}
export function Pager({page,total,size,onPage}:{page:number;total:number;size:number;onPage:(page:number)=>void}){const {t}=useLanguage();if(total<=size)return null;return <div className="pager"><button disabled={page<=1} onClick={()=>onPage(page-1)}><ChevronLeft size={17}/>{t('previous')}</button><span>{page} / {Math.ceil(total/size)}</span><button disabled={page*size>=total} onClick={()=>onPage(page+1)}>{t('next')}<ChevronRight size={17}/></button></div>}
export function ProductCard({item,returnTo,categories}:{item:Item;returnTo:string;categories?:Taxonomy['categories']}){
 const {lang,t}=useLanguage();const {href}=useHall();const name=display(item.data,lang,'name');const detail=href('/products/'+item.id);const model=item.data.model||item.data.parameters?.match(/(?:^|\n)\s*(?:型号|model)\s*[:：]\s*([^\n]+)/i)?.[1];const category=item.vendor_product_category||categories?.find(c=>c.id===(item.data.product_category_id||item.data.category_id));
 return <article className="item-card product"><Link to={detail} state={{returnTo}} aria-label={t('viewProduct')+' '+name}><div className={'card-image '+(!item.data.media_ids?.length?'no-image':'')}>{item.data.media_ids?.[0]?<MediaImage id={item.data.media_ids[0]} alt={name}/>:<ImageIcon size={34}/>}<span className="card-arrow"><ArrowUpRight size={18}/></span></div></Link><div className="card-content">{category&&<div className="product-category">{lang==='en'&&category.name_en?category.name_en:category.name}</div>}<Link to={detail} state={{returnTo}}><h3 title={name}>{name}</h3></Link><ProductReferencePrice data={item.data}/>{model&&<p className="product-model">{t('model')} · {model}</p>}{item.vendor&&<Link className="product-vendor" to={href(vendorPath(item.vendor))} state={{returnTo}}><Building2 size={13}/><span>{lang==='en'&&item.vendor.name_en?item.vendor.name_en:item.vendor.name}</span></Link>}<Link className="product-details-link" to={detail} state={{returnTo}}>{t('viewProduct')}<ArrowUpRight size={14}/></Link></div></article>;
}
function Browse({kind='vendor'}:{kind?:'vendor'|'product'}){return <BrowsePage kind={kind}/>}
export function Contact({data}:{data:Data}){const {t}=useLanguage();const [copied,setCopied]=useState(false);const [error,setError]=useState('');if(!data.phone&&!data.wechat)return null;return <div className="contact-box"><span className="eyebrow">{t('contact')}</span>{data.phone&&<PublicPhone className="button" value={data.phone} withCopy/>}{data.wechat&&<button data-analytics-contact="wechat" className="button secondary" onClick={()=>navigator.clipboard.writeText(data.wechat).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000)}).catch(()=>setError(data.wechat))}>{copied?<Check size={17}/>:null}{copied?t('copied'):t('copy')+' · '+data.wechat}</button>}{error&&<p>{error}</p>}</div>}
export function Gallery({ids,role,productLayout=false,alt=''}:{ids:number[]|null;alt?:string;role?:'admin'|'merchant';productLayout?:boolean}){const {t}=useLanguage();const [active,setActive]=useState<number>();const [selected,setSelected]=useState(0);const mobile=useViewportMatch('(max-width: 650px)');const trigger=useRef<HTMLElement|null>(null);useEffect(()=>{setSelected(0);setActive(undefined)},[ids]);useEffect(()=>{if(active===undefined||!ids?.length)return;trigger.current=document.activeElement as HTMLElement;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setActive(undefined);if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setActive(current=>ids[(ids.indexOf(current!)+(e.key==='ArrowRight'?1:ids.length-1))%ids.length])}};document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);trigger.current?.focus({preventScroll:true})}},[active!==undefined,ids]);if(!ids?.length)return null;return <>{productLayout&&mobile&&<div className="mobile-product-gallery"><button className="product-main-photo" onClick={()=>setActive(ids[Math.min(selected,ids.length-1)])} aria-label={t('gallery')}><MediaImage id={ids[Math.min(selected,ids.length-1)]} alt={alt||t('gallery')} role={role} preset="detail" priority/></button>{ids.length>1&&<div className="product-thumbnails">{ids.map((id,index)=><button key={id} aria-label={t('mwThumbnail')+' '+(index+1)} aria-pressed={selected===index} onClick={()=>setSelected(index)}><MediaImage id={id} role={role} preset="thumbnail" alt={t('mwThumbnail')+' '+(index+1)}/></button>)}</div>}</div>}{(!productLayout||!mobile)&&<div className={'gallery '+(productLayout?'has-mobile-gallery':'')}>{ids.map((id,index)=><button key={id} onClick={()=>setActive(id)} aria-label={t('gallery')}><MediaImage id={id} role={role} preset={productLayout?'detail':undefined} priority={productLayout&&index===0} alt={alt||t('gallery')}/></button>)}</div>}{active&&<div className="lightbox" role="dialog" aria-modal="true" onClick={()=>setActive(undefined)}><button autoFocus className="lightbox-close icon-button" onClick={()=>setActive(undefined)} aria-label={t('close')}><X/></button><MediaImage id={active} thumb={false} priority role={role} alt={alt||t('gallery')}/><div className="lightbox-nav" onClick={e=>e.stopPropagation()}><button aria-label={t('previous')} onClick={()=>setActive(ids[(ids.indexOf(active)-1+ids.length)%ids.length])}><ChevronLeft/></button><span>{ids.indexOf(active)+1} / {ids.length}</span><button aria-label={t('next')} onClick={()=>setActive(ids[(ids.indexOf(active)+1)%ids.length])}><ChevronRight/></button></div></div>}</>}
export function ContentInfo({item,role}:{item:Item;role?:'admin'|'merchant'}) {
 const {lang,t}=useLanguage();
 const data=item.data;
 const product=item.kind==='product';
 const name=display(data,lang,'name');
 const description=display(data,lang,'description');
 const desc=role?description:cleanProductText(description);
 const taxonomy=useLoad<Taxonomy>(role?'/'+role+'/taxonomy?category_kind=all':'/public/taxonomy?category_kind=all',role);
 const category=taxonomy.data?.categories.find(c=>c.id===data.category_id);
 return <>
  {role==='admin'&&product&&<ProductQualityPanel data={data} review/>}
  <div className="content-heading">
   <span className="eyebrow">{data.region_name}</span><h1>{name}</h1>
   {product&&data.model&&<p>{t('model')} · {data.model}</p>}
   {product&&<ProductReferencePrice data={data} label/>}
   {data.main_products&&<p>{t('mainProducts')} · {data.main_products}</p>}
  </div>
  {category&&!item.vendor_product_category&&<p className="muted">{t('category')} · {lang==='en'&&category.name_en?category.name_en:category.name}</p>}
  <TaxonomySummary item={item} categories={taxonomy.data?.categories||[]} belts={taxonomy.data?.industrial_belts||[]}/>
  {!product?<AnnotatedGallery items={companyGallery(data)} role={role}/>:role?<Gallery ids={data.media_ids} role={role} alt={name}/>:
   <Product3DPublic key={item.id} productId={item.id} data={data} fallback={<Gallery ids={data.media_ids} productLayout alt={name}/>}/>}
  {role==='admin'&&<Product3DReview key={item.revision_id} item={item}/>}
  {desc&&<section className="text-section"><h2>{t(product?'description':'about')}</h2><p>{desc}</p></section>}
  {product&&!role?<PublicProductParameters data={data} id={publicProductParametersID}/>:<>
   {data.parameters&&(role||legacyParametersVisible(data.parameters,data.product_details))&&<section className="text-section"><h2>{t('parameters')}</h2><p>{role?data.parameters:cleanProductText(data.parameters)}</p></section>}
   {product&&<ProductSpecifications details={data.product_details} role={role}/>}
  </>}
  {data.address&&<p>{data.address}</p>}
  {!product&&<ProfilePreview data={data} role={role}/>}
 </>;
}
export function Modal({children,close,closeDisabled=false,className='',labelledBy}:{children:React.ReactNode;close:()=>void;closeDisabled?:boolean;className?:string;labelledBy?:string}){const {t}=useLanguage();const ref=useRef<HTMLDivElement>(null);const closeRef=useRef(close);closeRef.current=close;useWorkspaceBack(()=>{if(!closeDisabled)closeRef.current();return true});useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const root=ref.current;root?.querySelector<HTMLElement>('button,input,select,textarea')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();closeRef.current()}if(e.key==='Tab'){const nodes=Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a')||[]);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};root?.addEventListener('keydown',key);return()=>{root?.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus()}},[]);return <div className="modal-backdrop" onClick={close}><div ref={ref} className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={e=>e.stopPropagation()}><button className="modal-close icon-button" disabled={closeDisabled} onClick={close} aria-label={t('close')}><X/></button>{children}</div></div>}
export function ReviewHistory({id,role}:{id:number;role:'merchant'|'admin'}){const {t}=useLanguage();const {data,error}=useLoad<{id:number;action:string;note:string;created_at:string}[]>(`/${role}/contents/${id}/history`,role);return <div className="history"><h3>{t('history')}</h3>{error?<ErrorState code={error}/>:data?.length?data.map(log=><p key={log.id}><span>{new Date(log.created_at).toLocaleString()}</span><b>{t(log.action==='submit'?'submitAction':log.action)}</b>{log.note&&<span>{log.note==='offline'?t('offline'):reviewText(log.note)}</span>}</p>):<p>{t('noHistory')}</p>}</div>}
