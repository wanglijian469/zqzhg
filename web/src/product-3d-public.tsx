import {Component, lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {Loading, useLoad} from './ui';
import {useLanguage} from './ui';
import {useRuntimeConfig} from './runtime-config';
import {useProduct3DText} from './product-3d-text';
import {Product3DParameters, type ProductParameterData} from './product-specifications';
import './product-3d.css';

type ViewerProps = ComponentProps<typeof import('./product-3d-viewer').default>;

class ViewerBoundary extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}> {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?this.props.fallback:this.props.children}
}

export function Product3DViewer(props:ViewerProps){
 const [attempt,setAttempt]=useState(0);
 const Viewer=useMemo(()=>lazy(()=>import('./product-3d-viewer')),[attempt]);
 const t=useProduct3DText();
 const failure=<><p className="notice" role="alert">{t('viewerError')} <button type="button" className="text-link" onClick={props.onRetry??(()=>setAttempt(n=>n+1))}>{t('retry')}</button></p>{props.fallback}</>;
 return <ViewerBoundary key={`${props.path}:${attempt}`} fallback={failure}><Suspense fallback={<Loading/>}><Viewer {...props}/></Suspense></ViewerBoundary>;
}

const sample={url:'/assets/product-3d-sample.glb',cover_url:'/assets/product-3d-sample.png'};

export function Product3DDemo(){
 const {lang}=useLanguage();
 const t=useProduct3DText();
 const enabled=useRuntimeConfig().capabilities?.product_3d===true;
 const [opened,setOpened]=useState(false);
 const zh=lang==='zh';
 const title=zh?'农机具 3D 展示演示':'3D farm implement demo';
 const cover=<img className="product-3d-demo-cover" src={sample.cover_url} alt={title}/>;
 if(!enabled)return <section className="container section"><p>{t('unavailable')}</p></section>;
 return <section className="container section product-3d-demo">
  <h1>{title}</h1>
  <p>{zh?'这是独立的农机具示例模型。可拖动旋转，使用滚轮或双指缩放。':'This sample farm implement is for demonstration. Drag to rotate, and use the scroll wheel or pinch to zoom.'}</p>
  {opened?<Product3DViewer path="sample" sample={sample} fallback={cover}/>:<>{cover}<button className="button" type="button" onClick={()=>setOpened(true)}>{zh?'打开 3D 演示':'Open 3D demo'}</button></>}
  <p className="muted">{t('disclaimer')}</p>
 </section>;
}

function usePublicProduct3D(productId:number, enabled:boolean) {
 const path=`/public/products/${productId}/3d`;
 const load=useLoad<{version_id:number;ends_at?:string}>(path,undefined,enabled);
 const [expiredAt,setExpiredAt]=useState<string>();
 const ends=load.data?.ends_at;
 useEffect(()=>{
  if(!ends)return;
  let timer:number;
  const check=()=>{
   const remaining=new Date(ends).valueOf()-Date.now();
   if(!Number.isFinite(remaining))return;
   if(remaining<=0){setExpiredAt(ends);return}
   timer=window.setTimeout(check,Math.min(remaining,2_000_000_000));
  };
  check();
  return ()=>window.clearTimeout(timer);
 },[ends]);
 return {path,load,unavailable:load.error==='not_found'||!!ends&&ends===expiredAt};
}

function Public3DLayout({status,data,fallback,detailPage}:{status:ReturnType<typeof usePublicProduct3D>;data:ProductParameterData;fallback:ReactNode;detailPage?:boolean}) {
 const t=useProduct3DText();
 const {path,load,unavailable}=status;
 const version=load.data?.version_id;
 const recheckedVersion=useRef<number|undefined>(undefined);
 const retry=()=>{recheckedVersion.current=undefined;load.reload()};
 const recheckAccess=()=>{
  if(version===undefined||recheckedVersion.current===version)return;
  recheckedVersion.current=version;
  load.reload();
 };
 return <div className="product-3d-layout">
  <div className="product-3d-model-area">
   {unavailable||load.error?<><p className="notice" role="alert">{t('viewerError')} <button type="button" className="text-link" onClick={retry}>{t('retry')}</button></p>{fallback}</>:
    version!==undefined?<><Product3DViewer path={`${path}/access?version_id=${version}`} fallback={fallback} onRetry={retry} onAccessUnavailable={recheckAccess}/><p className="muted product-3d-disclaimer">{t('disclaimer')}</p></>:<Loading/>}
  </div>
  <Product3DParameters data={data} detailPage={detailPage}/>
 </div>;
}

export function Product3DShowcaseView({productId,data,fallback,onUnavailable}:{productId:number;data:ProductParameterData;fallback:ReactNode;onUnavailable:()=>void}) {
 const status=usePublicProduct3D(productId,true);
 useEffect(()=>{if(status.unavailable)onUnavailable()},[status.unavailable,onUnavailable]);
 return <Public3DLayout status={status} data={data} fallback={fallback}/>;
}

export function Product3DPublic({productId,data,fallback}:{productId:number;data:ProductParameterData;fallback:ReactNode}) {
 const enabled=useRuntimeConfig().capabilities?.product_3d===true;
 const status=usePublicProduct3D(productId,enabled);
 const [view,setView]=useState<'images'|'3d'>('images');
 const t=useProduct3DText();
 const id=useId();
 useEffect(()=>{if(status.unavailable||!enabled)setView('images')},[status.unavailable,enabled]);
 if(!enabled||status.unavailable||(!status.load.data&&view==='images'))return <>{fallback}</>;
 return <section className="product-3d-public">
  <div role="tablist" aria-label={t('media')} className="product-3d-tabs" onKeyDown={event=>{
   if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight'&&event.key!=='Home'&&event.key!=='End')return;
   event.preventDefault();
   const next=event.key==='Home'?'images':event.key==='End'?'3d':view==='images'?'3d':'images';
   setView(next);event.currentTarget.querySelector<HTMLButtonElement>(`[data-panel="${next}"]`)?.focus();
  }}>
   <button type="button" role="tab" id={id+'-images-tab'} aria-controls={id+'-images-panel'} aria-selected={view==='images'} tabIndex={view==='images'?0:-1} data-panel="images" onClick={()=>setView('images')}>{t('images')}</button>
   <button type="button" role="tab" id={id+'-3d-tab'} aria-controls={id+'-3d-panel'} aria-selected={view==='3d'} tabIndex={view==='3d'?0:-1} data-panel="3d" onClick={()=>setView('3d')}>{t('publicTitle')}</button>
  </div>
  <div role="tabpanel" id={id+'-images-panel'} aria-labelledby={id+'-images-tab'} hidden={view!=='images'}>{view==='images'&&fallback}</div>
  <div role="tabpanel" id={id+'-3d-panel'} aria-labelledby={id+'-3d-tab'} hidden={view!=='3d'}>
   {view==='3d'&&<Public3DLayout status={status} data={data} fallback={fallback} detailPage/>}
  </div>
 </section>;
}
