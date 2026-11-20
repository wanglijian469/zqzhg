import {useEffect,useState,type ReactNode} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {ArrowRight,BookOpen,Check,ChevronRight,Expand,HelpCircle} from 'lucide-react';
import {Modal} from './ui';
import {useRuntimeConfig} from './runtime-config';
import './admission-guide.css';

const chapters=[['register','如何注册'],['company','填写企业资料'],['products','手动添加产品'],['ai-import','AI智能建馆'],['media','图片、画册与视频'],['review','提交审核与修改资料'],['find','查找展厅'],['share','分享展厅'],['mobile','手机与安卓 App'],['contact','采购联系'],['fees','收费说明'],['faq','常见问题'],['help','遇到问题怎么办']] as const;
const steps=[['register','免费注册'],['company','填写企业资料'],['products','添加产品'],['review','提交审核'],['share','分享展厅']] as const;
const faqs=[
 ['已有账号，还要重新注册吗？','不用。点击“登录”，填写手机号或用户名和密码。已有企业展厅请继续使用原账号，避免重复申请。'],
 ['忘记密码怎么办？','在登录页点击“忘记密码？”，使用已验证的手机号找回密码。没有绑定手机号或暂时无法验证时，请通过“投诉与服务申请”说明情况，不要把密码发给别人。'],
 ['保存草稿后，别人能看到吗？','不能。点击“保存云端草稿”只是把资料保存到网站，方便下次继续；还要点击“提交审核”。审核通过、展厅公开后，客户才能看到。'],
 ['资料没有通过审核怎么办？','进入企业资料或产品管理，查看审核原因，按提示修改后重新提交。请填写真实资料，不要反复提交没有修改的内容。'],
 ['为什么修改后，展厅还是旧资料？','已公开的资料修改后需要再次提交审核。审核期间继续展示原来的公开资料；通过后才更新。待审核时暂不能编辑。'],
 ['为什么找不到自己的展厅或产品？','先检查是否已提交、审核通过并处于公开展示状态。企业尚未公开时，即使产品已通过审核，也不会对外展示。已下架的内容也不能被搜索到。'],
 ['照片上传失败怎么办？','先检查网络，按页面提示重试；也可以换一张更小的照片。没有上传成功时先不要刷新，刷新后可能需要重新选择照片。文件大小和格式以上传页面的提示为准。'],
 ['二维码打不开或无法保存怎么办？','先确认展厅已经公开，再重新生成二维码。把二维码图片发到另一部手机上扫描。保存方式因手机而异，也可复制展厅地址发送给客户。'],
 ['入驻后一定会出现在首页吗？','不一定。首页展示位置有限，免费入驻不代表一定获得首页展示。客户仍可通过搜索、分类、地区或您分享的展厅地址找到企业。'],
 ['一定要下载 App 吗？','不用，手机浏览器也能注册、填写资料和管理展厅。如需安卓 App，可前往“下载 App”页面；苹果 App 暂未开放，请先使用网页。'],
 ['AI识别中断了，要重新上传整本画册吗？','先从“AI智能建馆”的历史任务打开原任务。等待自动重试，或在失败后点击“从已完成阶段重试”；已保存的成果和人工修改会保留。已完成的产品可以先核对、分批提交，不必等所有失败项恢复。'],
 ['找不到 AI 确认按钮怎么办？','打开任务的“企业资料”页签，使用“确认并提交企业资料”；产品在“产品资料”页签，先勾选条目，再使用底部“确认并提交所选产品”。没有选择产品、缺少企业或仍有必填项时，按页面提示补齐。'],
 ['AI提取的型号、参数和图片能直接用吗？','请对照原画册检查型号、数值、单位及图片归属。有疑问先修改并填写核对说明。AI识别可能遗漏或出错，厂商确认后仍须平台审核，不会直接公开。'],
 ['提示容量不足，是否已经丢失资料？','已有资料仍保留。先查看后台实际额度、已用和上传预占，清理确认不再使用的文件，或通过服务申请联系管理员。只移除页面引用不一定释放容量；正在使用的文件不能直接删除。'],
 ['视频提示正在处理，要自己转换编码吗？','MP4／MOV上传成功后，平台会检查并在需要时自动转换为可播放格式；等待处理结果即可。当前视频时长上限为5分钟，文件大小以上传页为准。处理失败时按提示重试，或提交服务申请。'],
];

function Section({id,number,title,children}:{id:string;number:number;title:string;children:ReactNode}){
 return <section id={id} className="guide-chapter" aria-labelledby={'guide-heading-'+id} tabIndex={-1}><header className="guide-chapter-heading"><span>{String(number).padStart(2,'0')}</span><h2 id={'guide-heading-'+id}>{title}</h2></header>{children}<a className="guide-top" href="#guide-directory">返回目录 ↑</a></section>;
}
function Instructions({items}:{items:ReactNode[]}){return <ol className="guide-instructions">{items.map((item,i)=><li key={i}><span aria-hidden="true">{i+1}</span><div>{item}</div></li>)}</ol>}
function GuideImage({file,title,onOpen}:{file:string;title:string;onOpen:(src:string,title:string)=>void}){
 const [failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);const src='/guide-images/'+file+'.png'+(attempt?'?retry='+attempt:'');
 return <figure className="guide-image">{failed?<div className="guide-image-fallback"><p>这张操作图暂时无法显示，照着上面的文字也能完成。</p><button className="button secondary" onClick={()=>{setFailed(false);setAttempt(n=>n+1)}}>重新加载图片</button></div>:<button type="button" className="guide-image-button" aria-label={'放大查看：'+title} onClick={()=>onOpen(src,title)}><img src={src} alt={title+'，示例资料'} loading="lazy" decoding="async" onError={()=>setFailed(true)}/><span><Expand size={16}/>点击放大</span></button>}<figcaption>{title}<small>操作示例 · 请填写自己的资料，按钮以当前页面为准</small></figcaption></figure>;
}

export function AdmissionGuide(){
 const cfg=useRuntimeConfig(),sms=cfg.capabilities?.phone_sms_register===true;
 const location=useLocation();const [image,setImage]=useState<{src:string;title:string}>();
 useEffect(()=>{
  const id=location.hash.slice(1);if(!id)return;
  const frame=requestAnimationFrame(()=>{const node=document.getElementById(id);if(node?.closest('.admission-guide')){node.scrollIntoView({block:'start'});node.focus({preventScroll:true})}});
  return()=>cancelAnimationFrame(frame);
 },[location.hash]);
 const open=(src:string,title:string)=>setImage({src,title});
 return <div className="admission-guide" lang="zh-CN">
  <header className="guide-hero"><div className="guide-hero-inner"><span className="guide-eyebrow"><BookOpen size={18}/>中企展馆 · 新手指南</span><h1>厂商入驻与使用指南</h1><p className="guide-lead">第一次用也没关系。跟着下面的步骤，<br className="guide-desktop-break"/>把企业和产品介绍给更多客户。</p><div className="guide-actions"><Link className="button" to="/join">立即免费入驻<ArrowRight size={18}/></Link><Link className="button secondary" to="/merchant/login">登录</Link><Link className="guide-service-link" to="/service-requests">投诉与服务申请<ChevronRight size={16}/></Link></div><p className="guide-free-note"><Check size={16}/>基础入驻免费 · 不用一次填完 · 手机也能操作</p></div></header>
  <div className="container guide-content">
   <section className="guide-update" aria-labelledby="guide-update-title"><h2 id="guide-update-title">新版操作说明</h2><p>更新于2026年11月20日 · 按网站 v1.12.6 的实际流程整理</p><div className="guide-actions"><a href="#ai-import">用画册建立展厅</a><a href="#media">视频处理与存储容量</a><a href="#review">确认、提交与公开的区别</a></div><p>有画册可使用 AI 辅助整理，也可以照常手动填写。企业和产品分别提交，AI 产品支持分批办理。</p></section>
   <section className="guide-five" aria-labelledby="guide-five-title"><div><h2 id="guide-five-title">5步完成入驻</h2><p>资料审核通过后才会公开。先准备企业名称、主营产品、联系方式和产品照片。</p></div><ol>{steps.map(([id,title],i)=><li key={id}><a href={'#'+id}><span>{i+1}</span><strong>{title}</strong><ChevronRight size={16}/></a></li>)}</ol></section>
   <div className="guide-layout"><nav id="guide-directory" className="guide-directory" aria-label="指南目录" tabIndex={-1}><span>跟着目录找答案</span><h2>我想了解…</h2><ol>{chapters.map(([id,title],i)=><li key={id}><a href={'#'+id}><small>{String(i+1).padStart(2,'0')}</small>{title}</a></li>)}</ol><p><HelpCircle size={17}/>操作遇到困难？<Link to="/service-requests">提交问题，我们帮您看</Link></p></nav>
   <article className="guide-article" aria-label="入驻操作说明">
    <Section id="register" number={1} title="如何注册">
     <p>先注册一个自己的账号，再申请企业展厅。已有账号的用户直接<Link to="/merchant/login">登录</Link>，不用重新注册。</p>
     <h3>用用户名和密码注册</h3><Instructions items={['点击“立即免费入驻”，进入“免费注册”页面，再选择“账号密码注册”。','填写“用户名”“设置密码”“确认密码”。密码为8–20位，建议用字母和数字组合，请自己妥善保存。','阅读并同意“用户协议”和“隐私政策”，点击“注册并进入展馆”。注册成功后会自动登录。']}/>
     <GuideImage file="register-account" title="选择账号密码注册，填写后注册" onOpen={open}/>
     {sms?<><h3>也可以用手机验证码注册</h3><Instructions items={['选择“手机验证码注册”，填写自己的手机号。如页面要求图形验证码，请一并填写，再点击“获取验证码”。','收到短信后，填写六位验证码，点击“下一步”。','设置并确认密码，阅读并同意协议，再点击“注册并进入展馆”。以后使用手机号和密码登录。']}/><GuideImage file="register-phone" title="手机验证后，还需设置登录密码" onOpen={open}/><p className="guide-note">没有收到短信？先核对手机号，稍等片刻，并查看手机是否拦截。按页面倒计时重试；也可改用“账号密码注册”。</p></>:<p className="guide-note">手机验证码注册暂未开放或尚未确认可用，请先选择“账号密码注册”。登录时使用手机号或用户名和密码，不是短信验证码登录。</p>}
     <Link className="button" to="/join">去免费注册<ArrowRight size={17}/></Link>
    </Section>
    <Section id="company" number={2} title="填写企业资料">
     <Instructions items={['首次注册后，在欢迎提示中点击“我是厂家，免费入驻”。如果已跳过提示，点击网站上的“我的账号”。','在“我的账号”页面点击“确认申请免费企业展厅”，进入企业资料填写页面。','填写“企业 / 工厂名称”、省份、城市和“主营产品”。区县可选填，电话或微信至少填一项。选择符合实际业务的“主营分类”，这是提交审核前必须完成的一项。','点击“保存云端草稿”，把资料保存到网站。保存成功后就能继续添加产品，下次登录也可继续填写。']}/>
     <div className="guide-image-pair"><GuideImage file="company-apply" title="在我的账号中申请免费企业展厅" onOpen={open}/><GuideImage file="company-basics" title="填写企业基本资料，再保存草稿" onOpen={open}/></div>
     <p className="guide-note">企业介绍、Logo、工厂照片、生产能力等可以逐步补充；英文资料选填。有真实资质才添加，不需要编造。填完草稿不代表已经公开。</p><Link className="button secondary" to="/account">打开我的账号</Link>
    </Section>
    <Section id="products" number={3} title="手动添加产品">
     <Instructions items={['先保存企业基本资料，再进入“产品管理”，点击“添加产品”。','在“基础信息”中填写产品名称等资料。提交审核前，请把产品分类选到最具体的一类。','点击“下一步”到“图片与展示资料”，添加清晰的产品照片和介绍。可以调整封面；没有上传成功的照片要先重试或移除。','再次点击“下一步”到“预览并提交”，核对内容。暂时没填完，可先点“保存云端草稿”；准备好后再“提交审核”。']}/>
     <GuideImage file="product-basics" title="添加产品，按三个步骤填写" onOpen={open}/><Link className="button secondary" to="/merchant/products">打开产品管理</Link>
    </Section>
    <Section id="ai-import" number={4} title="AI智能建馆">
     <p>已有产品画册？在厂商工作台点击“AI智能建馆”（位于“企业资料”上方），让平台辅助整理企业介绍、产品、型号、参数、照片和技术图。请使用自己有权提供的资料。</p>
     <h3>先上传，再核对，不会自动公开</h3><Instructions items={['选择一份PDF，或按阅读顺序排列的JPG／PNG图片，点击“上传并创建识别任务”。默认PDF最多100页、任务总大小30 MB（30,000,000字节），具体以上传页为准；双页扫描按文件实际页数计。','上传后可查看文档解析、目录、企业、产品及图片整理等进度。任务在后台处理；稍后可以从“历史任务”重新打开，无需不停刷新或重复上传。模型由管理员统一配置，厂商不用选择。','切换“企业资料”页签，对比已有资料，只选择需要更新的字段；核对名称、主营、联系方式、介绍及Logo。点击“保存草稿”可稍后继续，确认无误后点击“确认并提交企业资料”。','切换“产品资料”页签，逐项“查看与修改”，核对产品名称、分类、介绍、型号、参数、主图及图纸。可调整图片关联、合并或拆分识别项，删除错误草稿。原画册页码和截图用于后台核对，不作为公开产品介绍。','产品默认每页5项，按“未提交／已提交／失败”等状态筛选，逐项勾选或“选择当前页”。底部显示所选数量，点击“确认并提交所选产品”，在弹窗核对本批名称、缺失项及核对说明，再完成提交。可以分多批办理，成功项不会重复创建。']}/>
     <p className="guide-note">已有企业时，产品直接关联当前企业，不必先采用AI提出的企业更新建议，也不会自动覆盖企业资料。尚无企业资料时，先单独提交企业资料并取得企业记录，再提交产品。</p>
     <h3>有错误、遗漏或中断，怎么继续？</h3><Instructions items={['有待确认事项时，对照原件修正并填写“待确认事项的核对／修正说明”。缺少有效主图、分类或必填资料，文件未保存成功，或识别尚未完成时，先按对应提示处理。未完成产品也可人工补齐，再“保存并标记人工补齐”。','暂时调用失败时先等待页面显示的自动重试。需要手动恢复时，点击“从已完成阶段重试”；成功阶段、人工修改及已提交条目会保留，已完成产品可以先提交。','只有需要采用管理员新规则时，才点击“按最新规则重试未完成项”。该操作需再次确认，会重新处理未完成项；正常重试沿用原规则和原模型。','出现“后台识别结果已更新”时，先比较内容，选择“采用后台新结果”或“保留当前编辑继续核对”，再保存；不要反复提交。相同画册再次上传会提示原任务，需要更新时再明确创建更新任务。']}/>
     <p className="guide-note">AI不能替代技术核对。无法辨认的参数不要猜填；尤其检查同名不同结构、共享参数适用型号、原理图和尺寸标注。原技术图不使用生成式AI重绘。</p><Link className="button" to="/merchant/ai-import">打开AI智能建馆<ArrowRight size={17}/></Link>
    </Section>
    <Section id="media" number={5} title="图片、画册与视频">
     <Instructions items={['在企业或产品的对应资料区域上传图片、PDF画册或MP4／MOV视频，按页面提示选择关联企业或产品。AI识别入口的文件限额与普通资料上传限额分别显示，不要混淆。','视频上传后，平台会检查并在需要时自动转换编码。当前时长上限5分钟；等待上传和处理均完成，再预览、保存并提交。不要因为正在处理就反复上传同一文件。','查看工作台中的存储用量。默认免费额度300 MiB（314,572,800字节），企业单独调整后的额度以后台为准。原件、处理图、缩略图、视频和PDF等实际保留文件会占用容量，上传中也会预占。','容量不足时先查看未使用文件，确认后清理，或在“投诉与服务申请”中选择资源调整。移除资料中的图片引用不等于删除文件；确实删除并回收后才释放对应容量，使用中的文件受到删除保护。']}/>
     <p className="guide-note">草稿文件私有，公开展示仍须平台审核。容量不足不会自动删除已有合法资料，也不会自动收费。请保留企业自己的原始资料备份。</p><Link className="button secondary" to="/service-requests">申请帮助或资源调整</Link>
    </Section>
    <Section id="review" number={6} title="提交审核与修改资料">
     <h3>企业资料和产品，要分别提交</h3><Instructions items={['先核对企业资料及主营分类，阅读操作区域的当前协议链接，再点击“提交审核”或“保存并提交审核”（以当前编辑页面为准）。已登录厂商不再单独勾选或点击确认协议；使用本服务并执行上述操作，即表示已阅读并同意相关服务协议。首次注册仍需主动选择协议。','手动添加的产品在“预览并提交”中逐项“提交审核”。AI识别资料在任务详情分别使用“确认并提交企业资料”和“确认并提交所选产品”，产品可以分批，不需要整本画册一次性完成。','返回企业资料、产品管理或AI任务，查看平台审核状态及原因。企业、产品和媒体均需符合公开条件；企业未公开时，相关产品不会对外展示。']}/>
     <ol className="guide-status-flow" aria-label="资料公开流程"><li><strong>保存草稿</strong><span>自己续办，客户不可见</span></li><li><strong>厂商确认并提交</strong><span>转交平台，等待审核</span></li><li><strong>平台审核通过</strong><span>符合公开条件后展示</span></li></ol>
     <h3>以后想修改，怎么做？</h3><p>登录后进入“企业资料”或“产品管理”，打开要修改的资料，保存后重新“提交审核”。待审核时暂不能编辑；未通过时先查看原因再修改。</p><p className="guide-note">修改审核期间，客户仍看到原来的公开版本。审核不是立即完成，也不代表平台对企业资质或产品质量作出保证。</p>
     <Link className="button secondary" to="/merchant/booth">管理我的展厅</Link>
    </Section>
    <Section id="find" number={7} title="查找展厅">
     <Instructions items={['在网站的找厂家或找产品页面，输入企业名称、产品名称或型号，也可以按分类、地区缩小范围。','点击厂家卡片进入企业展厅；在产品详情里，也可点击所属厂商查看展厅。','自己的展厅公开后，可在企业管理页面点击“查看展厅”。尚未审核通过、未公开或已下架的资料不能被客户找到。']}/>
     <div className="guide-actions"><Link className="button secondary" to="/browse">去找厂家</Link><Link className="button secondary" to="/browse/products">去找产品</Link><Link className="button secondary" to="/regions">打开厂商地图</Link></div>
    </Section>
    <Section id="share" number={8} title="分享展厅">
     <p>等展厅公开后再分享，客户才能打开。登录后进入“分享官网”，也可以在公开展厅中打开分享面板。</p><Instructions items={['点击“复制地址”，再粘贴到微信聊天等地方发送。如果复制失败，可长按展厅地址复制。','点击“展厅二维码”，查看二维码，点击二维码图片可下载；手机上的保存方式以浏览器提示为准。','需要海报时，点击“生成海报预览”，核对企业、产品和联系方式后，再点击“保存宣传海报”。','把保存的二维码或海报发送给客户，也可自行发到朋友圈。网站不会替您自动发送或发布。']}/>
     <GuideImage file="showroom-share" title="公开后复制展厅地址、查看二维码或生成海报" onOpen={open}/><p className="guide-note">示例截图中的地址与二维码不用于推广，请使用您自己的公开展厅地址。“分享官网”能否调用手机分享面板，取决于手机和浏览器；不支持时，复制地址或保存图片也能分享。</p><Link className="button secondary" to="/merchant/promotion">打开分享官网</Link>
    </Section>
    <Section id="mobile" number={9} title="手机与安卓 App">
     <p>手机浏览器打开 <a href="https://zqzhg.com/">zqzhg.com</a> 即可注册和管理，也可到“下载 App”页面安装安卓“大陆农机”，使用已有账号。苹果用户请使用手机网页。</p><Instructions items={['安卓用户从本站“下载 App”入口获取安装包，下载后按手机提示允许该来源安装。请核对官方网站，勿从不明链接下载。','升级时安装本站新版，继续使用原账号。手机网页和App都可以查看已保存到云端的资料；未保存的本机编辑不能当作已同步。','手机操作AI任务时，先选择“企业资料”或“产品资料”页签；产品勾选后使用底部操作栏分批提交。断网时等待恢复，再核对已保存和已提交状态。']}/><p>可选访问统计在未保存选择时默认开启；已关闭的选择继续保持。可在<Link to="/services/privacy">隐私政策与隐私设置</Link>中关闭，统计范围限公开页面，不采集后台画册、企业草稿或技术参数内容。</p><Link className="button secondary" to="/app">查看下载 App 说明</Link>
    </Section>
    <Section id="contact" number={10} title="采购联系">
     <Instructions items={['先打开企业展厅或产品详情，查看产品、型号和厂商公开的联系方式。','手机上可点电话号码联系厂家；也可复制微信号，再到微信中添加联系。企业没有填写的联系方式不会显示。','把产品名称、所需型号、数量和使用要求告诉厂家，直接确认价格、供货及售后安排。']}/><p className="guide-note">线上询价和采购中心暂未开放。目前请通过电话、微信直接联系厂家，网站不提供在线下单或支付。</p><Link className="button secondary" to="/browse/products">查看产品并联系厂家</Link>
    </Section>
    <Section id="fees" number={11} title="收费说明">
     <p><strong>基础入驻免费。</strong>当前AI智能建馆未新增收费、充值或自动扣费，存储额度以企业后台为准。具体服务内容及后续规则请查看现行《入驻与服务说明》。</p><p>首页展示位置有限，经管理员审核入池后免费轮换，不承诺入驻后一定登上首页，也不承诺流量或订单。</p><Link className="button secondary" to="/services">查看入驻与服务说明<ArrowRight size={17}/></Link>
    </Section>
    <Section id="faq" number={12} title="常见问题">
     <p>点一下问题，就能展开查看答案。</p><div className="guide-faq">{faqs.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
    </Section>
    <Section id="help" number={13} title="遇到问题怎么办">
     <Instructions items={['打开“投诉与服务申请”，选择申请类型，写明在哪一步遇到问题、完整页面提示及发生时间；AI问题附任务编号、失败阶段，上传问题附文件格式、大小和处理状态。如需回复请留联系方式，不要发送密码、验证码或私有访问凭证。','点击“提交申请”后，保存好申请编号和“私密查询凭证”，也可以点击“下载查询凭证”。','以后在同一页面的“查询反馈”中，填写“工单编号”和“私密查询凭证”，点击“查询”查看回复。需要时可“提交补充”。']}/><p className="guide-note">投诉举报可不登录提交；企业资料导出、停止展示、退出、注销及免费资源调整，需要登录并核对资料归属，提交申请不会自动删除资料。</p><div className="guide-actions"><Link className="button" to="/service-requests">投诉与服务申请<ArrowRight size={17}/></Link><Link className="button secondary" to="/app">查看下载 App 说明</Link></div>
    </Section>
    <div className="guide-finish"><BookOpen size={25}/><h2>准备好了？从第一步开始</h2><p>先注册，先保存，资料可以慢慢完善。</p><Link className="button" to="/join">立即免费入驻<ArrowRight size={18}/></Link></div>
   </article></div>
  </div>
  {image&&<Modal close={()=>setImage(undefined)} className="guide-image-modal" labelledBy="guide-image-title"><h2 id="guide-image-title">{image.title}</h2><p>操作示例，请填写自己的资料，按钮以当前页面为准。图片较长时可以向下滚动。</p><img src={image.src} alt={image.title+'，放大图'} onError={()=>setImage(undefined)}/></Modal>}
 </div>;
}
