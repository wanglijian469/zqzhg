# 中企展馆指南与推广资料更新记录

2026年11月20日按实际网站 v1.12.6 核对并完成。文案面向制造企业，不新增收费、交易或动画生成功能。

## 交付内容

- 正式网站 `/guide` 更新至13章、15项常见问题，补充AI企业和产品分开提交、产品分批办理、中断恢复、管理员统一模型配置、视频自动处理、300 MiB默认额度、手机操作及协议与隐私说明。
- 移除要求厂商重复勾选协议的旧文字及对应过时截图；保留其他图示并明确以当前页面为准。
- `docs/publicity/20261120` 保留四份文案源稿。生成的Word、PDF、彩页PNG、动画JSON、预排SRT、二维码和标识位于本地 `delivery/推广资料-20261120`，整包为 `delivery/中企展馆入驻与推广资料-20261120.zip`。
- 指南8页、售前说明4页、动画制作脚本6页、宣传彩页1页。动画脚本含90秒九镜头及30秒改编；没有生成成片，字幕需按实际配音校准。

## 实际验证

- 指南前端7项测试、TypeScript检查及Vite生产构建通过。
- 生产静态构建本地预览与正式HTTPS均验证1440、768、390、360像素：13章目录定位、15项问题、无横向溢出，无脚本错误。
- 正式HTTPS地图验证全国、河北、邢台、宁晋，1440、1024、768、390、360五档布局及模拟失败重试通过。77份地图快照与开发及部署前SHA256逐项一致。
- 三份Word通过OOXML结构及源稿核对，并使用项目工具目录内的LibreOffice渲染PDF和逐页图片检查。最终PDF正文、页码、分镜连续性和链接已检查。
- 彩页导出2481×3508 PNG，实际从整张图解码得到 `https://zqzhg.com/join`。PDF正文为矢量文字，含可点击入驻链接。
- 动画JSON含9个连续镜头，起止0至90秒；SRT含21段预排字幕。

## 发布与回滚

本次为静态说明更新，基于 `/opt/zqzt/releases/v1.12.6-d977ba4`；指南构建源码提交 `721f446821375a3c10571c6f87bb12403aa8912d`。按 `deploy/linux/update-guide-20261120.py` 执行stage、promote及verify，先准备全部内容哈希资源，再原子替换入口。保存旧入口、manifest及校验清单用于回滚。

网站版本、Schema40、后端二进制、原签名APK、环境配置和77份地图资源保持一致；没有数据库写入、生产文件迁移或删除，也没有重启业务服务。执行rollback仅恢复静态入口及元数据，新增内容哈希资源暂时保留。推广文档只交付本地文件，未新增公开下载托管。

## 再次生成

先按create-word-docx技能从四份源稿中的指南、售前、动画三份生成同名Word至交付目录，使用business、NoCover。然后在仓库根目录生成入驻二维码：

```powershell
node -e "require('./web/node_modules/qrcode').toFile('.local/guide-20261120/join-qr.png','https://zqzhg.com/join',{width:600,margin:4,errorCorrectionLevel:'M'})"
```

使用工作区Python运行 `scripts/build-publicity-20261120.py`，调整Word字体、分页和超链接并生成彩页。参数可指定要处理的Word文件名（不带后缀），避免覆盖其他人工排版。运行 `scripts/build-publicity-video-20261120.py` 生成JSON和SRT。通过documents技能的render_docx.py渲染Word并检查最终页面后，才能交付。

构建彩页依赖Windows微软雅黑字体和ReportLab。字体子集嵌入PDF；参考二维码是官方注册入口，不替换为示例企业展厅。开发、正式验收记录见同目录 `test-output/publicity-20261120.json`。
