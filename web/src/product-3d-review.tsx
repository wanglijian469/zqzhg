import {useState} from 'react';
import {usePlatformAccess} from './platform-access';
import {Product3DViewer} from './product-3d-public';
import {useRuntimeConfig} from './runtime-config';
import type {Item} from './types';
import {useLanguage} from './ui';

export function Product3DReview({item}: {item: Item}) {
 const {lang} = useLanguage();
 const {can} = usePlatformAccess();
 const enabled = useRuntimeConfig().capabilities?.product_3d;
 const [opened, setOpened] = useState(false);
 if (!enabled || !can('product.review') || item.kind !== 'product' || item.status === 'draft' || item.data.display_3d === undefined) return null;
 if (item.data.display_3d === null) return item.status === 'pending' ? <p className="notice">{lang === 'zh' ? '此版本申请移除 3D 展示。' : 'This revision requests removal of the 3D display.'}</p> : null;
 return <section className="product-3d-design">
  {opened ? <Product3DViewer role="admin" path={`/admin/product-3d/revisions/${item.revision_id}`}/> :
   <button type="button" className="button secondary" onClick={() => setOpened(true)}>{lang === 'zh' ? '预览送审 3D 模型' : 'Preview submitted 3D model'}</button>}
 </section>;
}
