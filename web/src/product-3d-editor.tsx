import {useEffect, useRef, useState} from 'react';
import {api, body, type APIError} from './api';
import {uploadCloudFile} from './oss-upload';
import {Product3DViewer} from './product-3d-public';
import {useRuntimeConfig} from './runtime-config';
import type {Product3DDisplay} from './types';
import {MediaImage, useLanguage} from './ui';

type Task = {id: number; state: 'queued'|'submitting'|'running'|'saving'|'completed'|'failed'; model_id?: number; error?: string};
type Generation = {enabled: boolean; legacy_display?: boolean; task?: Task; views?: number[]};
const active = (task?: Task) => !!task && task.state !== 'completed' && task.state !== 'failed';
const root = (id: number) => `/merchant/product-3d/products/${id}`;
const preview = (id: number, model: number) => `${root(id)}/models/${model}`;
const emptyViews = [0, 0, 0, 0];

type EditorProps = {
 productId?: number;
 firstPhoto?: number;
 value?: Product3DDisplay|null;
 disabled: boolean;
 onUploading: (uploading: boolean) => void;
 onChange: (value: Product3DDisplay|null) => void;
 onSave: () => void;
};

export function Product3DEditor(props: EditorProps) {
 const enabled = useRuntimeConfig().capabilities?.product_3d;
 const {lang} = useLanguage();
 const zh = lang === 'zh';
 if (!enabled) return null;
 return <section className="product-3d-design" data-field="display_3d">
  <h2>{zh ? '3D 展示（选填）' : '3D display (optional)'}</h2>
  <p className="muted">{zh ? '模型和封面随产品提交审核，审核发布后在产品详情展示。' : 'The model and cover are reviewed with the product and appear on its details page after publication.'}</p>
  {props.productId ? <SavedProduct3DEditor key={props.productId} {...props} productId={props.productId}/> :
   <button type="button" className="button secondary" disabled={props.disabled} onClick={props.onSave}>{zh ? '先保存产品草稿' : 'Save the product draft first'}</button>}
 </section>;
}

function SavedProduct3DEditor({productId, firstPhoto, value, disabled, onChange, onUploading}: EditorProps & {productId: number}) {
 const {lang, t} = useLanguage();
 const zh = lang === 'zh';
 const storageKey = `zqzt.3d.views.${sessionStorage.getItem('zqzt.merchant.id')}.${productId}`;
 const [views, setViews] = useState<number[]>();
 const [generation, setGeneration] = useState<Generation>();
 const [refresh, setRefresh] = useState(0);
 const [request, setRequest] = useState<{key: string; id: string}>();
 const [consent, setConsent] = useState(false);
 const [jobError, setJobError] = useState(false);
 const [pending, setPending] = useState<string>();
 const [progress, setProgress] = useState(0);
 const [checking, setChecking] = useState(false);
 const [error, setError] = useState('');
 const [showModel, setShowModel] = useState(false);
 const [showResult, setShowResult] = useState(false);
 const busy = useRef<AbortController|null>(null);
 const operationDisabled = disabled || !!pending;
 const task = generation?.task;
 const selected = views || generation?.views || emptyViews;

 useEffect(() => {
  try {
   const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
   if (Array.isArray(saved) && saved.length === 4 && saved.every(n => Number.isSafeInteger(n) && n >= 0)) setViews(saved);
  } catch {}
  return () => { busy.current?.abort(); onUploading(false); };
 }, [storageKey, onUploading]);
 useEffect(() => {
  const controller = new AbortController();
  let timer = 0;
  async function check() {
   try {
    const next = await api<Generation>(root(productId) + '/generation', {signal: controller.signal}, 'merchant');
    if (controller.signal.aborted) return;
    setGeneration(next);
    setJobError(false);
    if (active(next.task)) timer = window.setTimeout(check, 4000);
   } catch {
    if (controller.signal.aborted) return;
    setJobError(true);
    timer = window.setTimeout(check, 8000);
   }
  }
  void check();
  return () => { controller.abort(); window.clearTimeout(timer); };
 }, [productId, refresh]);
 const saveView = (index: number, id: number) => {
  const next = selected.map((view, i) => i === index ? id : view);
  setViews(next);
  try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
 };
 async function operation(label: string, run: (signal: AbortSignal) => Promise<void>) {
  if (disabled || busy.current) return;
  const controller = new AbortController();
  busy.current = controller;
  setError('');
  setProgress(0);
  setChecking(false);
  setPending(label);
  if (label === 'upload') onUploading(true);
  try { await run(controller.signal); }
  catch (e) { if (!controller.signal.aborted) setError((e as APIError).code || 'network_error'); }
  finally {
   busy.current = null;
   if (label === 'upload') onUploading(false);
   if (!controller.signal.aborted) setPending(undefined);
  }
 }
 const upload = (file: File, type: 'model'|'photo'|'cover', receive: (id: number) => void) => void operation('upload', async signal => {
  const media = await uploadCloudFile(file, 'product_3d_' + type, '', 'merchant', signal, (percent, processing) => {
   setProgress(percent);
   setChecking(!!processing);
  }, '', {scope: 'product_3d_product', id: productId});
  if (!signal.aborted) receive(media);
 });
 const attach = (model: number) => { onChange({model_id: model}); setShowModel(true); setShowResult(false); };
 const generate = () => void operation('generate', async signal => {
  const key = selected.join(',');
  const id = request?.key === key ? request.id : crypto.randomUUID();
  setRequest({key, id});
  const newTask = await api<Task>(root(productId) + '/generation', {method: 'POST', signal, body: body({request_id: id, views: selected, consent})}, 'merchant');
  if (signal.aborted) return;
  setRequest(undefined);
  setConsent(false);
  setShowResult(false);
  setGeneration(current => ({...current, enabled: true, task: newTask, views: selected}));
  setRefresh(n => n + 1);
 });
 const fallback = firstPhoto ? <MediaImage role="merchant" id={firstPhoto}/> : undefined;
 const angles = zh ? ['正面（必填）', '左侧', '背面', '右侧'] : ['Front (required)', 'Left', 'Back', 'Right'];
 const failure = error === 'product_3d_conflict' ? (zh ? '当前操作与已有任务或审核状态冲突，请刷新查看。' : 'An existing task or review conflicts with this action. Refresh the status.') :
  error === 'invalid_image' ? (zh ? '图片格式或尺寸不符合要求。' : 'The photo format or dimensions are invalid.') :
  error.startsWith('product_3d_') ? (zh ? '操作未完成，请检查文件或重试。' : 'Check the file or retry the operation.') : t(error);

 return <>
  <div className="product-3d-design-actions">
   <label>{zh ? '上传已有 GLB（最大 15 MiB）' : 'Upload a GLB (maximum 15 MiB)'}
    <input type="file" accept=".glb,model/gltf-binary" disabled={operationDisabled} onChange={event => {
     const file = event.target.files?.[0]; event.target.value = '';
     if (file) upload(file, 'model', attach);
    }}/>
   </label>
   {(!!value?.model_id || value === undefined && generation?.legacy_display) && <button type="button" className="button secondary" disabled={operationDisabled} onClick={() => onChange(null)}>{zh ? '移除 3D 模型' : 'Remove 3D model'}</button>}
  </div>
  {value?.model_id && <div className="product-3d-design-model">
   <p className="muted">{value.cover_id ? (zh ? '已设置模型截图封面' : 'Model screenshot set as cover') : (zh ? '沿用产品首图作封面' : 'Using the first product photo as cover')}</p>
   {value.cover_id && <button type="button" className="text-link" disabled={operationDisabled} onClick={() => onChange({model_id: value.model_id})}>{zh ? '使用产品首图' : 'Use first product photo'}</button>}
   {showModel ? <Product3DViewer key={value.model_id} role="merchant" path={preview(productId, value.model_id) + (value.cover_id ? '?cover_id=' + value.cover_id : '')}
    fallback={fallback} onCapture={operationDisabled ? undefined : file => upload(file, 'cover', id => onChange({model_id: value.model_id, cover_id: id}))}/> :
    <button type="button" className="button secondary" onClick={() => setShowModel(true)}>{zh ? '预览 3D 模型' : 'Preview 3D model'}</button>}
  </div>}
  {value === null && <p className="muted">{zh ? '移除将在产品版本审核发布后生效。' : 'The model will be removed when this revision is approved and published.'}</p>}
  {(generation?.enabled || task) && <div className="product-3d-design-generation">
   <h3>{zh ? '用照片生成模型' : 'Generate a model from photos'}</h3>
   {generation?.enabled && <>
    <p className="muted">{zh ? '选择 2–4 张同一产品的 JPEG 或 PNG 照片。请使用干净背景、均匀光线，避免遮挡。' : 'Choose 2–4 JPEG or PNG photos of the same product, with even lighting, a plain background, and no obstructions.'}</p>
    <div className="product-3d-angle-grid">{angles.map((angle, i) => <div key={angle}>
     <label>{angle}<input type="file" accept="image/jpeg,image/png" disabled={operationDisabled || active(task)} onChange={event => {
      const file = event.target.files?.[0]; event.target.value = '';
      if (file) upload(file, 'photo', id => saveView(i, id));
     }}/></label>
     {!!selected[i] && <div>{zh ? '照片已上传' : 'Photo uploaded'} <button type="button" className="text-link" disabled={operationDisabled || active(task)} onClick={() => saveView(i, 0)}>{t('remove')}</button></div>}
    </div>)}</div>
    <label className="product-3d-consent"><input type="checkbox" checked={consent} disabled={operationDisabled || active(task)} onChange={event => setConsent(event.target.checked)}/>
     {zh ? '我同意将本次选择的照片交给阿里云百炼 Tripo 生成服务处理。' : 'I agree to send the selected photos to the Alibaba Cloud Model Studio Tripo generation service.'}
    </label>
    <button type="button" className="button" disabled={operationDisabled || active(task) || !consent || !selected[0] || selected.filter(Boolean).length < 2} onClick={generate}>{zh ? '生成 3D 模型' : 'Generate 3D model'}</button>
   </>}
   {active(task) && <p role="status">{task?.state === 'saving' ? (zh ? '正在校验并保存模型…' : 'Validating and saving the model…') : (zh ? '模型正在生成，可离开页面后回来查看。' : 'Generation is in progress. You can leave and come back to check it.')}</p>}
   {task?.state === 'failed' && <p className="notice error" role="alert">{zh ? '生成未完成。已上传的照片仍可使用，可调整后重试或上传 GLB。' : 'Generation failed. Adjust the saved photos and retry, or upload a GLB.'}</p>}
   {task?.state === 'completed' && !!task.model_id && <div className="product-3d-design-actions">
    <p role="status">{zh ? '生成结果已保存。' : 'The generated model is ready.'}</p>
    <button type="button" className="button secondary" onClick={() => setShowResult(open => !open)}>{zh ? '预览生成结果' : 'Preview generated model'}</button>
    <button type="button" className="button secondary" disabled={operationDisabled || value?.model_id === task.model_id} onClick={() => attach(task.model_id!)}>{zh ? '使用此模型' : 'Use this model'}</button>
    {showResult && <Product3DViewer role="merchant" path={preview(productId, task.model_id)} fallback={fallback}/>}
   </div>}
  </div>}
  {jobError && <p className="notice" role="status">{zh ? '生成状态暂时无法读取。' : 'Generation status is temporarily unavailable.'} <button type="button" className="text-link" onClick={() => setRefresh(n => n + 1)}>{t('retry')}</button></p>}
  {pending === 'upload' && <p role="status">{checking ? (zh ? '正在校验文件…' : 'Validating the file…') : <progress max={100} value={progress}/>}</p>}
  {pending === 'generate' && <p role="status">{zh ? '正在提交生成任务…' : 'Submitting generation request…'}</p>}
  {error && <p role="alert" className="notice error">{failure}</p>}
 </>;
}
