# 产品 3D 展示

## 厂商与审核

1. 在厂商工作台进入「产品管理 → 新增／编辑 → 图片与展示资料 → 3D 展示」。新产品先保存草稿。
2. 上传已有的 GLB，或在试用企业中选择带角度标记的 2–4 张照片，确认授权后生成。刷新页面可继续查看任务。生成结果经厂商点选「使用此模型」才会加入草稿。
3. 预览模型，截取当前视角作为封面或使用产品首图。进入「预览并提交」，将 3D 和产品资料一起送审。
4. 平台从「产品审核」待审列表打开送审版本，可预览、通过或填写原因驳回。审核通过后，文件发布任务完成才会切换公开版本。产品详情页显示「3D 立体展示」。
5. 替换或移除模型同样随产品版本送审。下架产品即隐藏公开 3D。历史 3D 展示沿用原有效期，历史套餐、订单及收款数据保留。新申请中的费用由双方线下处理。

企业展厅有可公开观看的 3D 产品时，「产品中心」后显示「3D 展示」，访客可以切换产品和查看技术参数。产品详情默认显示图片，切换到「3D 立体展示」即可在模型旁查看参数。手机上参数位于模型下方。

## 配置和部署

- `PRODUCT_3D_ENABLED` 开启产品 3D 编辑、审核预览及公开展示。继续使用已配置的 OSS 私有区和媒体区，允许对应站点来源进行签名上传和读取。参考照片与原始模型位于企业私有区。发布副本位于媒体 Bucket 的 `companies/<vendor>/3d-delivery/` 私有前缀，禁止匿名读取和缓存。公开签名最长 60 秒。
- 照片生成开关默认关闭。隔离环境配置北京地域已授权的百炼业务空间 `PRODUCT_3D_TRIPO_WORKSPACE` 和服务端密钥 `PRODUCT_3D_TRIPO_API_KEY`。只把河北派一液压机械有限公司在该环境的企业内容 ID 放入 `PRODUCT_3D_GENERATION_VENDOR_IDS`，并设置 `PRODUCT_3D_GENERATION_ENABLED=true`。使用该公司「2.5K 系列液压回转马达」经授权的多角度照片验收，核对真实 GLB 能够保存、预览和送审。 [阿里云百炼 Tripo 接口](https://help.aliyun.com/zh/model-studio/tripo-3d-generation-api-reference)
- 迁移 `server/migrations/043_product_3d_self_service.sql` 新增生成任务和产品版本交付记录，原订单表不参与新流程。升级时同时更新 Web 与 Go 服务，启用现有 OSS 文件处理 worker。生成可单独关闭。需要回退程序时保留 Schema 43 和资产，先评估上一版本能展示的 3D 数据范围。
- 创建正式网站或 Linux 部署包时，按 [厂商地图交付要求](MAP_DEPLOYMENT_REQUIREMENTS.md) 从候选包通过生产代理验收边界、实时统计及手机重试。

## 代码与接口

| 功能 | 文件 |
| --- | --- |
| 产品新建／编辑及审核预览 | `web/src/product-editor.tsx`、`web/src/product-3d-editor.tsx`、`web/src/product-3d-review.tsx` |
| 产品版本绑定、签名与发布 | `server/product_3d_revision.go`、`server/content_services.go`、`server/oss_files_lifecycle.go` |
| 照片生成任务和百炼调用 | `server/product_3d_tripo.go` |
| 后端与浏览器验收 | `server/product_3d_revision_test.go`、`server/product_3d_workflow_test.go`、`scripts/verify-product-3d.cjs` |

厂商按普通产品草稿接口提交可选 `data.display_3d`。省略时继承原草稿，值为 `null` 时送审移除。上传使用 `/api/v1/merchant/product-3d/uploads`，类型为 `product_3d_model`、`product_3d_photo` 或 `product_3d_cover`，作用域为 `product_3d_product`。生成状态和提交使用 `GET/POST /api/v1/merchant/product-3d/products/:id/generation`。公开页点击 3D 页签后，通过 `GET /api/v1/public/products/:id/3d/access` 读取当前已发布版本的签名地址。

## 隔离验收

- 隔离 MySQL 验证了 Schema 42 → 43 和重复迁移，以及两家厂商隔离、站内审核待办、旧客户端保留模型、驳回重提、发布重试、移除和下架。
- OSS 协议替身验证了私有上传、GLB 校验和签名发布。浏览器用真实网格的 GLB 验证了桌面及 360／390 像素、中英文界面、拖动、全屏和加载失败回退。
- 模拟供应商验证了照片顺序、重复提交复用任务、失败保留照片和结果入库。真实百炼生成及阿里云 OSS 仍需使用已配置的隔离环境验证。试用开关默认关闭。
