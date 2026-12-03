import {useLanguage} from './ui';

const zh = {
 media:'产品图片与 3D 展示', images:'产品图片', publicTitle:'3D立体展示',
 showroomTitle:'3D 展示', showroomEmpty:'暂无可观看的 3D 产品。', selectExhibit:'切换 3D 产品', viewProduct:'查看产品详情', allParameters:'查看全部参数', zoomIn:'放大', zoomOut:'缩小', exitFullscreen:'退出全屏',
 disclaimer:'AI生成的3D模型仅用于产品外观展示，具体尺寸、结构和配置以实物为准。',
 loading:'正在加载 3D 模型', viewerError:'3D 模型加载失败。', rotate:'自动旋转', reset:'视角复位', fullscreen:'全屏', capture:'截取当前视角为封面', retry:'重试',
 title:'3D 展示订单', adminTitle:'AI 3D 服务管理', apply:'申请 3D 展示', detail:'查看订单', back:'返回订单', packages:'服务套餐', renew:'续费', initial:'首购', renewal:'续费',
 product:'产品', vendor:'企业', search:'搜索企业或产品', productSearch:'搜索产品', filter:'筛选', state:'订单状态', payment:'收款状态', all:'全部',
 pending_payment:'待付款', paid:'已付款', in_production:'制作中', awaiting_merchant:'待企业确认', awaiting_publish:'待平台发布', completed:'已完成', cancelled:'已取消', unpaid:'未收款', refunded:'已退款',
 photos:'申请原图', instructions:'建议上传 4–12 张清晰照片。拍摄正面、背面、两侧及关键细节，使用均匀光线和干净背景，避免遮挡。反光部件和复杂细节可能需要人工校正。',
 consent:'我同意平台使用本次上传的照片制作产品外观模型。平台运营人员可能使用 AI 辅助整理参考图和制作要求。',
 photoLimit:'选择 1–12 张 JPEG、PNG 或 WebP 图片。', upload:'上传', send:'提交申请', selected:'已选择', remove:'移除', money:'订单金额', cost:'内部成本', duration:'服务天数',
 empty:'暂无订单', noPackages:'暂无可订购套餐。', noProduct:'请选择企业名下已有的产品。', changeProduct:'从产品管理选择其他产品', select:'请选择', unavailable:'3D 展示服务暂未启用。',
 payHint:'请联系平台运营人员线下付款，平台确认收款后开始制作。', renewHint:'续费收款后延用已审核模型并延长服务期限。',
 cancel:'取消订单', pay:'确认线下收款', refund:'登记全额退款并关闭', start:'开始制作', submit_version:'提交模型给企业', confirm:'确认此版本', request_changes:'提出修改', publish:'审核并发布', reject:'驳回并退回制作', pause:'暂停展示', resume:'恢复展示', offline:'平台下架', restore:'解除平台下架',
 onHold:'企业已暂停展示', removed:'平台已下架', expired:'展示服务已到期', active:'服务有效', expiry:'服务到期',
 note:'说明', reference:'线下凭证或流水号', amountInput:'实收或退款金额（元）', costInput:'服务成本（元）', save:'保存', close:'关闭', next:'下一步',
 model:'GLB 模型', cover:'封面图片', versions:'模型版本', preview:'预览', download:'下载原图', timeline:'处理记录',
 receipts:'收款与退款记录', operator:'操作人', receiptTime:'收款时间', refundTime:'退款时间',
 newPackage:'新增套餐', editPackage:'编辑套餐', packageName:'套餐名称', packageNameEN:'英文套餐名称', initialPrice:'首购价（元）', renewalPrice:'续费价（元）', enabled:'开放新下单',
 invalid:'请核对填写内容和文件。', conflict:'订单状态已变化、已有未结订单或原图已使用。请刷新后再试。', storage:'OSS 暂不可用，请稍后重试。', uploadError:'上传失败，请检查格式和大小后重试。', invalidModel:'GLB 不符合要求。请使用内嵌纹理的静态 GLB，移除扩展并检查模型大小。', failed:'操作未完成。请重试。',
 glbHelp:'上传静态 GLB 2.0，文件最大 15 MiB。请导出内嵌 JPEG/PNG 纹理且无外部引用的版本，建议不超过 8 MiB。', uploadReady:'文件校验通过', useCapture:'可上传封面，也可从已校验模型的预览截图。', quota:'企业存储额度不足。请释放额度或由平台调整额度后重试。',
};

const en:Record<keyof typeof zh,string> = {
 media:'Product images and 3D view', images:'Product images', publicTitle:'3D product view',
 showroomTitle:'3D Showcase', showroomEmpty:'No 3D products are available yet.', selectExhibit:'Choose a 3D product', viewProduct:'View product details', allParameters:'View all specifications', zoomIn:'Zoom in', zoomOut:'Zoom out', exitFullscreen:'Exit full screen',
 disclaimer:'The AI-assisted 3D model is for visual reference only. Refer to the physical product for its dimensions, structure and specifications.',
 loading:'Loading 3D model', viewerError:'The 3D model could not load.', rotate:'Auto-rotate', reset:'Reset view', fullscreen:'Full screen', capture:'Capture current view as cover', retry:'Retry',
 title:'3D display orders', adminTitle:'AI 3D service management', apply:'Request a 3D display', detail:'View order', back:'Back to orders', packages:'Service packages', renew:'Renew', initial:'New display', renewal:'Renewal',
 product:'Product', vendor:'Manufacturer', search:'Search by manufacturer or product', productSearch:'Search products', filter:'Filter', state:'Order status', payment:'Payment status', all:'All',
 pending_payment:'Awaiting payment', paid:'Paid', in_production:'In production', awaiting_merchant:'Awaiting manufacturer', awaiting_publish:'Awaiting publication', completed:'Completed', cancelled:'Cancelled', unpaid:'Unpaid', refunded:'Refunded',
 photos:'Source photos', instructions:'Use 4–12 clear photos when possible. Include the front, back, both sides and key details. Use even lighting and an uncluttered background. Reflections and complex details may need manual correction.',
 consent:'I agree to the platform using these photos to make an exterior model. The production team may use AI to organize reference images and modeling requirements.',
 photoLimit:'Select 1–12 JPEG, PNG or WebP images.', upload:'Upload', send:'Submit application', selected:'Selected', remove:'Remove', money:'Order amount', cost:'Internal cost', duration:'Service days',
 empty:'No orders yet', noPackages:'No packages are available to order.', noProduct:'Select an existing product owned by your company.', changeProduct:'Select another product in Product management', select:'Select an option', unavailable:'The 3D display service is currently unavailable.',
 payHint:'Contact the platform team to arrange offline payment. Production starts after the platform confirms payment.', renewHint:'Once payment is confirmed, the approved model stays in use and its service term extends.',
 cancel:'Cancel order', pay:'Confirm offline payment', refund:'Record full refund and close', start:'Start production', submit_version:'Send model to manufacturer', confirm:'Approve this version', request_changes:'Request changes', publish:'Review and publish', reject:'Return to production', pause:'Pause display', resume:'Resume display', offline:'Take display offline', restore:'Restore platform visibility',
 onHold:'Manufacturer paused the display', removed:'Platform took the display offline', expired:'Display service expired', active:'Service active', expiry:'Service ends',
 note:'Explanation', reference:'Offline receipt or transaction reference', amountInput:'Amount paid or refunded (CNY)', costInput:'Service cost (CNY)', save:'Save', close:'Close', next:'Next',
 model:'GLB model', cover:'Cover image', versions:'Model versions', preview:'Preview', download:'Download photo', timeline:'Activity',
 receipts:'Payment and refund records', operator:'Operator', receiptTime:'Payment time', refundTime:'Refund time',
 newPackage:'New package', editPackage:'Edit package', packageName:'Package name', packageNameEN:'English package name', initialPrice:'New display price (CNY)', renewalPrice:'Renewal price (CNY)', enabled:'Accept new orders',
 invalid:'Check the information and files you entered.', conflict:'The order state changed, an order is already open, or a photo was used before. Refresh and try again.', storage:'OSS is temporarily unavailable. Try again shortly.', uploadError:'Upload failed. Check the file format and size, then retry.', invalidModel:'The GLB failed validation. Export a static GLB with embedded textures, remove extensions and check its size.', failed:'The action could not be completed. Try again.',
 glbHelp:'Upload a static GLB 2.0 up to 15 MiB. Embed JPEG/PNG textures and remove external references. Aim for 8 MiB or smaller.', uploadReady:'File validated', useCapture:'Upload a cover or capture an image from the validated model preview.', quota:'The company storage quota is full. Free space or have the platform adjust the quota, then retry.',
};

export type Product3DTextKey = keyof typeof zh;
export const product3DMenuMessages={
 zh:{product3DOrders:zh.title,product3DApply:zh.apply,product3DAdmin:zh.adminTitle},
 en:{product3DOrders:en.title,product3DApply:en.apply,product3DAdmin:en.adminTitle},
};
export function useProduct3DText(){const {lang}=useLanguage();return (key:Product3DTextKey)=>(lang==='en'?en:zh)[key]}
