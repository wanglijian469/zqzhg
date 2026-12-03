import {useEffect, useRef, useState, type ReactNode} from 'react';
import {AmbientLight, Box3, Color, DirectionalLight, Material, Mesh, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer, LoadingManager} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {api} from './api';
import {useProduct3DText} from './product-3d-text';

const maxBytes=15*1024*1024;

function disposeScene(scene:Scene) {
 const materials=new Set<Material>();
 const textures=new Set<Texture>();
 scene.traverse(node=>{
  if(!(node instanceof Mesh))return;
  node.geometry.dispose();
  for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material);
 });
 for(const material of materials){
  for(const value of Object.values(material))if(value instanceof Texture)textures.add(value);
  material.dispose();
 }
 for(const texture of textures){texture.dispose();if(typeof ImageBitmap!=='undefined'&&texture.image instanceof ImageBitmap)texture.image.close()}
}

async function fetchGLB(url:string, signal:AbortSignal, size:number|undefined, progress:(value:number)=>void) {
 const source=new URL(url,location.origin);
 if(!['https:','http:'].includes(source.protocol)||source.username||source.password)throw new Error('invalid_model_url');
 const response=await fetch(source,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
 if(!response.ok||!response.body)throw new Error('model_download_failed');
 const expected=Number(response.headers.get('Content-Length'))||size||0;
 if(expected>maxBytes)throw new Error('oversized_model');
 const reader=response.body.getReader();
 const chunks:Uint8Array<ArrayBuffer>[]=[];
 let received=0;
 try {
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   received+=value.byteLength;
   if(received>maxBytes)throw new Error('oversized_model');
   chunks.push(new Uint8Array(value));
   if(expected)progress(Math.min(99,Math.floor(received/expected*100)));
  }
 } catch(error) {await reader.cancel().catch(()=>{});throw error} finally {reader.releaseLock()}
 if(expected&&received!==expected)throw new Error('short_model');
 return new Blob(chunks).arrayBuffer();
}

type ModelAccess={url:string;size?:number;cover_url?:string};
type ViewerProps={path:string;role?:'admin'|'merchant';fallback?:ReactNode;onCapture?:(file:File)=>void;sample?:ModelAccess;onRetry?:()=>void;onAccessUnavailable?:()=>void};

export default function Product3DViewer({path,role,fallback,onCapture,sample,onRetry,onAccessUnavailable}:ViewerProps) {
 const t=useProduct3DText();
 const region=useRef<HTMLDivElement>(null);
 const host=useRef<HTMLDivElement>(null);
 const controlsRef=useRef<OrbitControls|null>(null);
 const captureRef=useRef<(()=>void)|null>(null);
 const onCaptureRef=useRef(onCapture);
 onCaptureRef.current=onCapture;
 const onAccessUnavailableRef=useRef(onAccessUnavailable);
 onAccessUnavailableRef.current=onAccessUnavailable;
 const [state,setState]=useState<'loading'|'ready'|'failed'>('loading');
 const [attempt,setAttempt]=useState(0);
 const [progress,setProgress]=useState(0);
 const [rotating,setRotating]=useState(false);
 const [expanded,setExpanded]=useState(false);
 const fullRequested=useRef(false);
 const nativeFullscreen=useRef(false);
 const [cover,setCover]=useState('');
 useEffect(()=>{
  const close=()=>{fullRequested.current=false;setExpanded(false)};
  const fullscreenChange=()=>{
   if(document.fullscreenElement===region.current)nativeFullscreen.current=true;
   else if(nativeFullscreen.current){nativeFullscreen.current=false;close()}
  };
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.fullscreenElement)close()};
  window.addEventListener('keydown',escape);
  document.addEventListener('fullscreenchange',fullscreenChange);
  return ()=>{window.removeEventListener('keydown',escape);document.removeEventListener('fullscreenchange',fullscreenChange)};
 },[]);
 useEffect(()=>{
  const mount=host.current;
  if(!mount)return;
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(45000)]);
  const scene=new Scene();
  let renderer:WebGLRenderer|undefined;
  let controls:OrbitControls|undefined;
  let observer:ResizeObserver|undefined;
  let frame=0;
  let stopped=false;
  setState('loading');setProgress(0);setCover('');setRotating(false);
  const stop=()=>{
   if(stopped)return;stopped=true;
   observer?.disconnect();cancelAnimationFrame(frame);
   controls?.dispose();controlsRef.current=null;captureRef.current=null;
   disposeScene(scene);renderer?.domElement.remove();renderer?.dispose();renderer?.forceContextLoss();
  };
  const lost=(event:Event)=>{event.preventDefault();if(!stopped){setState('failed');stop()}};
  const setup=async()=>{
   try {
    renderer=new WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    const webgl=renderer;
    webgl.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
    webgl.domElement.addEventListener('webglcontextlost',lost,{once:true});
    const signed=sample??await api<ModelAccess>(path,{signal,cache:'no-store'},role);
    if(signal.aborted)throw signal.reason;
    setCover(signed.cover_url||'');
    const bytes=await fetchGLB(signed.url,signal,signed.size,setProgress);
    const manager=new LoadingManager();
    manager.setURLModifier(url=>{if(!url.startsWith('blob:'))throw new Error('external_model_resource');return url});
    const model=await new GLTFLoader(manager).parseAsync(bytes,'');
    if(stopped||signal.aborted){const unused=new Scene();for(const child of model.scenes)unused.add(child);disposeScene(unused);if(!stopped)throw signal.reason;return}
    for(const child of model.scenes)if(child!==model.scene)child.visible=false;
    for(const child of model.scenes)scene.add(child);
    const box=new Box3().setFromObject(model.scene);
    const size=box.getSize(new Vector3());
    const center=box.getCenter(new Vector3());
    const radius=Math.max(size.x,size.y,size.z);
    if(!Number.isFinite(radius)||radius<=0)throw new Error('invalid_model_bounds');
    scene.background=new Color('#eef2f7');
    scene.add(new AmbientLight(0xffffff,1.8));
    const light=new DirectionalLight(0xffffff,2.4);
    light.position.copy(center).add(new Vector3(1,2,3).multiplyScalar(radius));scene.add(light);
    const camera=new PerspectiveCamera(40,1,radius/100,radius*30);
    camera.position.copy(center).add(new Vector3(1.5,0.9,1.6).multiplyScalar(radius));
    controls=new OrbitControls(camera,webgl.domElement);
    const orbit=controls;controlsRef.current=orbit;
    orbit.target.copy(center);orbit.enablePan=false;orbit.minDistance=radius*0.6;orbit.maxDistance=radius*8;
    orbit.update();orbit.saveState();
    mount.append(webgl.domElement);
    const draw=()=>{if(!stopped)webgl.render(scene,camera)};
    const resize=()=>{
     if(stopped||!mount.clientWidth||!mount.clientHeight)return;
     camera.aspect=mount.clientWidth/mount.clientHeight;camera.updateProjectionMatrix();
     webgl.setSize(mount.clientWidth,mount.clientHeight);draw();
    };
    observer=new ResizeObserver(resize);observer.observe(mount);resize();
    orbit.addEventListener('change',draw);
    const animate=()=>{if(stopped)return;if(!document.hidden&&orbit.autoRotate)orbit.update();frame=requestAnimationFrame(animate)};
    frame=requestAnimationFrame(animate);
    captureRef.current=()=>{draw();webgl.domElement.toBlob(blob=>{if(blob&&!stopped)onCaptureRef.current?.(new File([blob],'3d-cover.png',{type:'image/png'}))},'image/png')};
    setState('ready');
   } catch (error) {
    if(!controller.signal.aborted){
     setState('failed');stop();
     if((error as {code?:string}|undefined)?.code==='not_found')onAccessUnavailableRef.current?.();
    }
   }
  };
  void setup();
  return ()=>{controller.abort();renderer?.domElement.removeEventListener('webglcontextlost',lost);stop()};
 },[path,role,sample,attempt]);
 const fullScreen=async()=>{
  const element=region.current;
  if(!element)return;
  fullRequested.current=!fullRequested.current;
  setExpanded(fullRequested.current);
  try {
   if(!fullRequested.current){if(document.fullscreenElement===element)await document.exitFullscreen();return}
   await element.requestFullscreen?.();
   if(!fullRequested.current&&document.fullscreenElement===element)await document.exitFullscreen();
  } catch { /* The CSS layout also works where native full screen is unavailable. */ }
 };
 return <div ref={region} className={'product-3d-viewer'+(expanded?' product-3d-expanded':'')}>
  <div ref={host} className="product-3d-canvas" hidden={state==='failed'} aria-label={t('publicTitle')}>
   {state==='loading'&&<div className="product-3d-loading" role="status">
    {cover&&<img src={cover} alt="" referrerPolicy="no-referrer"/>}
    <span>{t('loading')}</span><progress aria-label={t('loading')} max="100" value={progress||undefined}/>
   </div>}
  </div>
  {state==='failed'&&<div><p className="notice" role="alert">{t('viewerError')} <button type="button" className="text-link" onClick={onRetry??(()=>setAttempt(n=>n+1))}>{t('retry')}</button></p>{fallback}{expanded&&<button type="button" onClick={()=>void fullScreen()}>{t('exitFullscreen')}</button>}</div>}
  {state==='ready'&&<div className="product-3d-tools">
   <button type="button" aria-pressed={rotating} onClick={()=>{const controls=controlsRef.current;if(controls){controls.autoRotate=!controls.autoRotate;setRotating(controls.autoRotate)}}}>{t('rotate')}</button>
   <button type="button" onClick={()=>controlsRef.current?.dollyIn(.8)}>{t('zoomIn')}</button>
   <button type="button" onClick={()=>controlsRef.current?.dollyOut(.8)}>{t('zoomOut')}</button>
   <button type="button" onClick={()=>controlsRef.current?.reset()}>{t('reset')}</button>
   <button type="button" onClick={()=>void fullScreen()}>{t(expanded?'exitFullscreen':'fullscreen')}</button>
   {onCapture&&<button type="button" onClick={()=>captureRef.current?.()}>{t('capture')}</button>}
  </div>}
 </div>;
}
