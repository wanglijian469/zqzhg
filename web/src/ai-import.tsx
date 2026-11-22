import {AIErrorState} from './ai-error-state';
import {directUploadsEnabled,uploadCloudFile} from './oss-upload';
import {useRef,useState} from 'react';
import {Link,useNavigate,useParams} from 'react-router-dom';
import {api,body,APIError,token} from './api';
import {requireMerchantAgreements} from './merchant-agreement-gate';
import {apiURL,loadRuntime} from './runtime-config';
import {ErrorState,Loading,useLoad} from './ui';
import {base,stages,aiMessages,errorText} from './ai-import-common';
import type {Task} from './ai-import-types';
import {TaskReview} from './ai-import-task';
import './ai-import.css';
import './ai-import-batches.css';
export default function AIImport(){const {id}=useParams();return <div className="ai-import"><h1>AI智能建馆</h1><p className="muted">上传画册后，企业资料单独提交，产品可分批核对并提交平台审核。</p>{id?<TaskReview key={id} id={Number(id)}/>:<Upload/>}</div>}
function Upload(){
 const nav=useNavigate();const config=useLoad<{configured:boolean;allow_manual_max?:boolean;default_model?:string;pdf_tools_ready:boolean;max_file_bytes:number;max_pages:number;image_mib:number}>(base+'/config','merchant');const history=useLoad<{items:Task[]}>(base+'/tasks','merchant');const [files,setFiles]=useState<File[]>([]);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [progress,setProgress]=useState(0);const [duplicate,setDuplicate]=useState<Task>();const request=useRef(crypto.randomUUID());
 const choose=(next:File[])=>{setError('');setDuplicate(undefined);request.current=crypto.randomUUID();if(!next.length){setFiles([]);return};const total=next.reduce((n,f)=>n+f.size,0);if(next.some(f=>!/^image\/(jpeg|png)$/.test(f.type)&&f.type!=='application/pdf')||next.some(f=>/\.pdf$/i.test(f.name))&&next.length!==1){setError('请选择一份PDF，或一组按顺序排列的JPG／PNG图片。');return};if(config.data&&(total>config.data.max_file_bytes||next.length>config.data.max_pages||next.some(f=>f.type.startsWith('image/')&&f.size>config.data!.image_mib*1048576))){setError('文件超过上传大小或页数限制。');return};setFiles(next)};
 const upload=async(update=false)=>{
  if(busy||!files.length)return;
  setBusy(true);setError('');setProgress(0);
  const session=token('merchant');
  try{
   await loadRuntime();
   await requireMerchantAgreements();
   if(token('merchant')!==session)throw new APIError('sessionExpired');
   const requestId=update?crypto.randomUUID():request.current;
   const data=new FormData();
   files.forEach(file=>data.append('files',file));
   data.append('request_id',requestId);
   if(update)data.append('mode','update');
   const sendMultipart=()=>new Promise<{task:Task;duplicate:boolean}>((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',apiURL(base+'/tasks'));
    xhr.setRequestHeader('Authorization','Bearer '+session);
    xhr.upload.onprogress=e=>{if(e.lengthComputable)setProgress(Math.round(e.loaded/e.total*100))};
    xhr.timeout=15*60*1000;
    xhr.onerror=xhr.ontimeout=()=>reject(new APIError('network_error'));
    xhr.onload=()=>{
     let response;
     try{response=JSON.parse(xhr.responseText)}catch{reject(new APIError('internal_error'));return}
     if(xhr.status>=200&&xhr.status<300)resolve(response);
     else reject(new APIError(response.error?.code||'internal_error',response.error?.fields||[]));
    };
    xhr.send(data);
   });
   let result;
   if(directUploadsEnabled()){
    const ids:number[]=[];
    const controller=new AbortController();
    for(let i=0;i<files.length;i++){
     if(token('merchant')!==session)throw new APIError('sessionExpired');
     ids.push(await uploadCloudFile(files[i],'ai_original','ai_original','merchant',controller.signal,n=>setProgress(Math.floor((i+n/100)/files.length*100))));
    }
    if(token('merchant')!==session)throw new APIError('sessionExpired');
    result=await api<{task:Task;duplicate:boolean}>(base+'/tasks',{method:'POST',body:body({file_ids:ids,request_id:requestId,mode:update?'update':''})},'merchant');
   }else{
    try{result=await sendMultipart()}
    catch(failure){
     if((failure as APIError).code!=='agreement_required'||token('merchant')!==session)throw failure;
     await requireMerchantAgreements();
     if(token('merchant')!==session)throw new APIError('sessionExpired');
     result=await sendMultipart();
    }
   }
   if(token('merchant')!==session)throw new APIError('sessionExpired');
   if(result.duplicate)setDuplicate(result.task);
   else nav('/merchant/ai-import/'+result.task.id);
  }catch(e){setError(errorText(e))}
  finally{setBusy(false)}
 };
 return <><ol className="ai-steps"><li aria-current="step">1 上传画册</li><li>2 AI识别</li><li>3 企业确认</li><li>4 产品审核</li><li>5 保存提交</li></ol><section className="workspace-panel"><h2>上传画册</h2>{config.error?<AIErrorState code={config.error} retry={config.reload}/>:!config.data?<Loading/>:<><p>PDF最多 {config.data.max_pages} 页，总大小最多 {(config.data.max_file_bytes/1000000).toFixed(0)} MB；单张图片最多 {config.data.image_mib} MiB。</p>{!config.data.configured&&<p className="notice error">请先在后端配置百炼业务空间和按量计费密钥。</p>}{!config.data.pdf_tools_ready&&<p className="notice error">PDF处理工具尚未就绪，仍可上传图片。</p>}<label className="ai-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)choose(Array.from(e.dataTransfer.files))}}>拖拽文件到这里，或选择文件<input type="file" accept=".pdf,.jpg,.jpeg,.png" multiple disabled={busy} onChange={e=>choose(Array.from(e.target.files||[]))}/></label><ol>{files.map((f,i)=><li key={f.name+'-'+i}>{f.name} · {(f.size/1048576).toFixed(2)} MiB <button disabled={busy||i===0} onClick={()=>{const n=[...files];[n[i-1],n[i]]=[n[i],n[i-1]];choose(n)}}>上移</button> <button disabled={busy} onClick={()=>choose(files.filter((_,j)=>i!==j))}>移除</button></li>)}</ol>{busy&&<><progress max={100} value={progress}/><p role="status">上传 {progress}%{progress===100?'，正在校验文件…':''}</p></>}<button className="button" disabled={busy||!files.length||!config.data.configured} onClick={()=>void upload()}>上传并创建识别任务</button></>}{error&&<p role="alert" className="notice error">{error}</p>}{duplicate&&<div className="notice">检测到本企业已导入这份画册。<Link to={'/merchant/ai-import/'+duplicate.id}>查看原任务</Link> <button disabled={busy} onClick={()=>void upload(true)}>明确创建更新识别任务</button></div>}</section><section className="workspace-panel"><h2>历史任务</h2>{history.error?<ErrorState code={history.error} retry={history.reload}/>:history.data?.items.map(t=><p key={t.id}><Link to={'/merchant/ai-import/'+t.id}>{t.file_name}</Link> · {stages[t.stage]||t.status} · {t.created_at.slice(0,10)}</p>)}</section></>
}
