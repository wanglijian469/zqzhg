import {cleanProductText,legacyParametersVisible} from './product-presentation';
import {useState} from 'react';
import type {ProductDetails} from './types';
import {MediaImage,Modal,useLanguage} from './ui';
import {useProduct3DText} from './product-3d-text';
import type {Data} from './types';
import './ai-import.css';

export function ProductSpecifications({details,role}:{details?:ProductDetails;role?:'admin'|'merchant'}){
 const {lang}=useLanguage();const [large,setLarge]=useState<number>();if(!details)return null;const diagrams=details.images.filter(i=>!['product_main','product_photo','logo'].includes(i.image_type));const labels:Record<string,string>={structure:'结构图',schematic:'原理图',dimensions:'安装尺寸图',parameter_table:'技术参数表',other:'其他图片'};
 return <section className="product-specifications"><h2>{lang==='zh'?'型号与技术资料':'Models and technical information'}</h2>{details.series_name&&<p>{lang==='zh'?'产品系列':'Series'}：{details.series_name}</p>}{details.features.length>0&&<ul>{details.features.map((s,i)=><li key={i}>{s}</li>)}</ul>}{details.applications.length>0&&<p>{lang==='zh'?'应用领域':'Applications'}：{details.applications.join('、')}</p>}{details.models.map((m,i)=><details key={i} open={details.models.length<4}><summary>{m.model_name} {m.variant}</summary><div className="ai-table-scroll"><table><thead><tr><th>{lang==='zh'?'参数':'Parameter'}</th><th>{lang==='zh'?'参数值':'Value'}</th><th>{lang==='zh'?'单位':'Unit'}</th>{role&&<th>{lang==='zh'?'画册来源':'Brochure source'}</th>}</tr></thead><tbody>{m.parameters.map((p,j)=><tr key={j}><td>{p.parameter_name}</td><td>{p.raw_value}</td><td>{p.raw_unit}</td>{role&&<td>PDF {p.source_page}</td>}</tr>)}</tbody></table></div></details>)}{diagrams.length>0&&<div className="ai-assets">{diagrams.map((im,i)=><button key={i} onClick={()=>setLarge(im.media_id)}><MediaImage id={im.media_id} role={role} thumb={false} alt={im.caption||labels[im.image_type]}/><span>{labels[im.image_type]||im.image_type}{role&&` · PDF ${im.source_page}`}</span>{im.caption&&<small>{role?im.caption:cleanProductText(im.caption)}</small>}</button>)}</div>}{large&&<Modal close={()=>setLarge(undefined)}><p>{lang==='zh'?'技术图纸，支持浏览器缩放查看细节。':'Technical diagram. Zoom to inspect labels.'}</p><div style={{overflow:'auto',maxHeight:'80vh'}}><MediaImage id={large} role={role} thumb={false} priority alt="技术图纸原图"/></div></Modal>}</section>
}

export type ProductParameterData = Pick<Data,'model'|'parameters'|'product_details'>;
export const publicProductParametersID = 'product-parameters';

function publicLegacyParameters(data:ProductParameterData) {
 return data.parameters&&legacyParametersVisible(data.parameters,data.product_details)?cleanProductText(data.parameters):'';
}

export function PublicProductParameters({data,id}:{data:ProductParameterData;id?:string}) {
 const {t}=useLanguage();
 const legacy=publicLegacyParameters(data);
 if(!legacy&&!data.product_details)return null;
 return <div id={id} className="public-product-parameters">
  {legacy&&<section className="text-section"><h2>{t('parameters')}</h2><p>{legacy}</p></section>}
  <ProductSpecifications details={data.product_details}/>
 </div>;
}

export function Product3DParameters({data,detailPage}:{data:ProductParameterData;detailPage?:boolean}) {
 const {t}=useLanguage();
 const labels=useProduct3DText();
 const models=data.product_details?.models??[];
 const model=data.model?.trim()||'';
 const normalized=model.toLowerCase();
 const matching=normalized?models.filter(group=>
  group.model_name.trim().toLowerCase()===normalized||
  [group.model_name,group.variant].filter(Boolean).join(' ').trim().toLowerCase()===normalized
 ):[];
 const group=models.length===1?models[0]:matching.length===1?matching[0]:undefined;
 const parameters=group?.parameters.filter(row=>row.parameter_name.trim()&&row.raw_value.trim()).slice(0,4)??[];
 const hasStructured=models.some(entry=>entry.parameters.length>0);
 const legacy=publicLegacyParameters(data);
 const modelLabel=model||[group?.model_name,group?.variant].filter(Boolean).join(' ');
 const hasFullParameters=hasStructured||!!legacy;
 if(!modelLabel&&!hasFullParameters)return null;
 return <aside className="product-3d-parameters" aria-label={t('parameters')}>
  <h3>{t('parameters')}</h3>
  {(modelLabel||parameters.length>0)&&<dl>
   {modelLabel&&<div><dt>{t('model')}</dt><dd>{modelLabel}</dd></div>}
   {parameters.map((row,index)=><div key={index}>
    <dt>{row.parameter_name}</dt><dd>{row.raw_value}{row.raw_unit&&` ${row.raw_unit}`}</dd>
   </div>)}
  </dl>}
  {!hasStructured&&legacy&&<p className="product-3d-legacy">{legacy.split(/\r?\n/).slice(0,4).join('\n')}</p>}
  {hasFullParameters&&(detailPage?
   <a className="text-link" href={'#'+publicProductParametersID}>{labels('allParameters')}</a>:
   <details className="product-3d-full-parameters">
    <summary>{labels('allParameters')}</summary>
    <PublicProductParameters data={data}/>
   </details>)}
 </aside>;
}
