import {useEffect,useRef} from 'react';
import {Link,useLocation,useNavigate,useSearchParams} from 'react-router-dom';
import {hallHref,useHall} from './halls';
import {Product3DShowcaseView} from './product-3d-public';
import {useProduct3DText} from './product-3d-text';
import type {Item,Page} from './types';
import {display,ErrorState,Gallery,Loading,Pager,useLanguage,useLoad} from './ui';

const pageSize=24;

export function Showroom3D({vendor,onCount}:{vendor:Item;onCount:(count:number)=>void}) {
 const {lang}=useLanguage();
 const t=useProduct3DText();
 const {halls,href}=useHall();
 const location=useLocation();
 const navigate=useNavigate();
 const [params]=useSearchParams();
 const requestedPage=Number(params.get('3d_page'));
 const page=Number.isSafeInteger(requestedPage)&&requestedPage>0?requestedPage:1;
 const query=new URLSearchParams({vendor_id:String(vendor.id),has_3d:'1',page:String(page),page_size:String(pageSize)});
 const ownHall=halls.find(hall=>hall.id===vendor.hall_id);
 const path='/public/products?'+query;
 const list=useLoad<Page>(ownHall?hallHref(path,ownHall.slug):href(path));
 const requestedProduct=params.get('3d_product');
 const items=list.data?.items??[];
 const selected=items.find(item=>String(item.id)===requestedProduct)??items[0];
 const rechecked=useRef(new Set<number>());

 const select=(newPage:number,id?:string)=>{
  const next=new URLSearchParams(params);
  if(newPage>1)next.set('3d_page',String(newPage));else next.delete('3d_page');
  if(id)next.set('3d_product',id);else next.delete('3d_product');
  navigate({pathname:location.pathname,search:next.toString(),hash:location.hash},{replace:true,state:location.state,preventScrollReset:true});
 };

 const total=list.data?.total;
 useEffect(()=>{if(total!==undefined)onCount(total)},[total,onCount]);
 const lastPage=total?Math.ceil(total/pageSize):1;
 useEffect(()=>{
  if(total&&!selected&&page>lastPage)select(lastPage);
 },[total,selected,page,lastPage]);

 if(list.error)return <ErrorState code={list.error} retry={list.reload}/>;
 if(!list.data||(!selected&&page>lastPage&&!!total))return <Loading/>;
 if(!selected)return <p className="notice">{t('showroomEmpty')}</p>;

 const name=display(selected.data,lang,'name');
 const returnTo=location.pathname+location.search+'#showroom-tabs';
 return <div className="showroom-3d-showcase">
  {items.length>1&&<label className="showroom-3d-picker">
   <span>{t('selectExhibit')}</span>
   <select value={selected.id} onChange={event=>select(page,event.target.value)}>
    {items.map(item=><option key={item.id} value={item.id}>{display(item.data,lang,'name')}{item.data.model?` · ${item.data.model}`:''}</option>)}
   </select>
  </label>}
  <div className="showroom-3d-product-heading">
   <h3>{name}</h3>
   <Link className="text-link" to={href('/products/'+selected.id)} state={{returnTo}}>{t('viewProduct')}</Link>
  </div>
  <Product3DShowcaseView key={selected.id} productId={selected.id} data={selected.data}
   fallback={<Gallery ids={selected.data.media_ids} alt={name} productLayout/>}
   onUnavailable={()=>{
    if(rechecked.current.has(selected.id))return;
    rechecked.current.add(selected.id);
    list.reload();
   }}/>
  <Pager page={page} total={list.data.total} size={pageSize} onPage={newPage=>select(newPage)}/>
 </div>;
}
