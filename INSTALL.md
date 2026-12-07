# Muty Design 0.2.0-rc.3 同事安装说明

本版面向 macOS 内部试用；已在 Apple Silicon Mac 验证。不是免运行环境的独立桌面 App。

1. 安装 Codex，并确保 Codex CLI 可用。AI 功能第一次使用时需本人登录。
2. 将压缩包解压到稳定目录，例如 `~/Applications/MutyDesign`，不要从压缩包预览或临时目录启动。
3. 双击 `Install.command`。启动器优先复用 Node.js 22+，Apple Silicon 分发包自带备用 Node；源码包缺少兼容 Node 时会下载校验后的专用版本。无需手工配置 Node。源码包会联网安装锁定的插件依赖。
4. 安装会先验证启动和工具列表，再注册插件，不提前下载文档或绘图组件。在 Codex 新建对话，启用 Muty Design，输入“打开 Muty Design”。若组织禁止本地插件，需要管理员允许。
5. 首次读取文档时检查 Python 3.10+ 和所需解析库；缺少时由界面确认后准备独立环境。首次预览、排版或导出时尝试复用 Chrome、Edge 或现有 Playwright 浏览器，均不可用才提示下载专用绘图组件。准备中可取消，失败可重试，创作输入保留。
6. Google Chrome 只在小红书上传时要求；麦克风和语音权限只在点击语音输入时申请。未安装或未授权不影响普通创作。
7. 出现问题时，在解压目录运行 `/bin/sh scripts/launch.sh --script scripts/doctor.mjs`。可选组件未准备不会被判为安装失败。

预装依赖包名称包含 darwin-arm64，只用于 Apple Silicon Mac。Intel Mac 请用 source 包在目标机器安装依赖；Intel 路径尚未实机验证。自动下载需访问 Node.js、GitHub、Python 包仓库和 Playwright 下载服务；下载失败不会改用未校验的 Node/Python。

## 保存、隐私、备份

每位用户使用自己的本地资料和自己的 Codex 登录。默认数据目录为 `~/Documents/内容工作台`（为兼容旧版本保留此名称）；可用 `CONTENT_STUDIO_HOME` 指定独立目录。作品、个人模板、浏览器登录会话及缓存都不随安装包分发。迁移前退出工作台，再复制整个数据目录；浏览器登录状态与个人凭据不建议分享。AI 生成会把选取的相关资料发送给用户配置的 AI 服务，不等于离线处理。

公共模板来自只读 HTTPS 索引，不需要提供 Supabase 发布密钥。自建索引可设置 `CONTENT_STUDIO_TEMPLATE_CATALOG`。网络不可用时使用内置模板和已有缓存。

扫描 PDF 还需要 Poppler（pdftoppm）；旧版 DOC/PPT/XLS 和 OpenDocument 转换需要 LibreOffice。缺少时会明确报错，不会假装已经读取；普通文本、现代 Office 文件和有文字的 PDF 不依赖这两个可选工具。

## 语音与发布

Apple Silicon 依赖包预置语音组件；首次听写仍需本人授权麦克风和语音识别，中文离线识别需系统支持。源码/其他架构需要 Xcode Command Line Tools 编译语音组件。预置组件为 ad-hoc 签名，尚未做 Apple Developer ID 签名/公证；若组织设备策略拒绝，不建议绕过策略，可先使用文字输入。

小红书上传由用户自己登录 Chrome 并最终确认发布。首次上线前先用非敏感素材完成：添加资料 → 生成大纲 → 修改设计 → 导出 → 关闭重开。不要用自动发布功能替代本人确认。

## 升级和卸载

新版本解压到新目录并再次运行安装脚本；如果旧版在运行，先关闭旧服务再打开新版。卸载运行 `codex plugin remove muty-design-desktop@muty-design`（具体参数以本机 `codex plugin remove --help` 为准）。卸载插件不删除作品；是否删除数据目录由用户决定。

安装方式依据：https://developers.openai.com/plugins/build/plugins

## 对话创作与连接排查

新对话应直接提供 create_design/get_creation_task 等具名工具；可运行 `/bin/sh scripts/launch.sh --script scripts/check-plugin.mjs` 检查握手及工具目录。若工具未出现，请刷新插件连接或新建对话；不要让 AI 读源码、编写临时客户端来绕过连接失败。升级时应只启用一个 Muty Design 安装，避免旧市场同名服务覆盖；停用旧安装不删除本机作品。

非交互式自动验收需要事先为本次测试明确授权所需工具；never 审批模式会拒绝需要确认的写入，不应伪装只读工具或静默改用户的全局权限。普通使用按宿主提示授权即可。

## 源码开发与验证

在源码根目录 执行 `npm run dev`，使用终端新输出的完整本机地址打开浏览器测试。开发服务使用空闲端口，读取现有作品数据，不修改已安装插件的代码副本。该地址包含本机会话凭证，不要对外分享。

另开终端在同一目录执行 `npm run dev:check`：应显示“已确认正在运行源码”及源码目录。已安装插件不会因源码更改而自动更新；仅重启 Codex 也不会将源码同步到插件副本。前端修改后刷新源码预览页面；服务端修改后先结束开发服务，再重新运行 `npm run dev` 并使用新地址。
