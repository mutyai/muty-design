# 对话创作接口（rc.3）

对话使用具名 MCP 工具，参数由 tools/list 的 JSON Schema 明确描述。studio_action 仅对内嵌工作台可见；它的内部路由不是对话接口规范。

## 正式调用

完整任务：create_design → get_creation_task（可等待0–30秒）→ open_studio(workId)。export=true 时任务最后生成本地PNG、文案及可编辑快照。create_design 返回任务编号，不阻塞到生图结束。任务只在completed后才表示整套成功；failed/cancelled/interrupted均不能当成完成。

审稿：create_work → generate_outline → get_work → update_outline/revise_outline → generate_design → get_work → open_studio → export_work。修改使用最新revision，冲突先重新读取，不能覆盖用户同时编辑。

stage_attachments只暂存，开始生成才读取。add_materials只处理明确选用资料。find_templates查找模板，save_my_template保存个人模板。生成1–15页，编辑/导出最多30页；上传适配器的9张限制不属于生成协议。

## 任务恢复与边界

任务阶段和作品编号保存在本机creation-tasks目录。取消会停止当前生成，不提交半套设计；重试保留作品编号、资料、大纲和已完成的页缓存。服务重启后未完成任务标记interrupted，由用户明确重试，不在后台自行重启。

打开作品使用带work/task/step的深链，移除会话凭据时保留查询参数。open_studio 默认 step=auto：对话内展示进度与图片轮播；返回的右侧工作台链接完成时直达画布，明确审稿时用 step=outline。无参数继续当前/最近作品，只有明确新建才用 newWork=true；没有目标作品时展示作品列表，不自动显示空白创作框。对话预览卡通过 ui/notifications/tool-input 与 tool-result 接收同一项目上下文，支持仅返回 URL 的旧工具结果，初始化和迟到的结果都不能让页面退回空白创作框。缺失或已删除项目应显示可重试的错误入口。不要依赖按钮文字或用鼠标脚本逐级切页。

本接口没有自动发布工具。工具写入需要宿主相应权限；不得把写入伪装成只读，也不静默放宽用户全局审批策略。

## 安装与发现

MCP的cwd设置为插件根目录，启动参数是scripts/launch.sh，不要求宿主替换旧格式的PLUGIN_ROOT占位符。安装器在登记前做真实初始化握手和tools/list自检。若缺工具，明确报告连接问题并重新启用/刷新连接，不改走读源码、临时HTTP/MCP客户端或构造画布JSON。

真实验收使用新的Codex会话，只允许具名工具，关闭shell及浏览器自动化。验收自身的非交互测试授权仅在测试会话生效；其事件记录用于确认没有源码读取或临时脚本。

## 对话卡片与右侧工作台

对话资源 progress-v3.html 只展示生成阶段、逐页状态、已完成图片轮播与「编辑」入口，不加载 Fabric、图文大纲表单、画布工具栏或导出发布界面。create_design、create_work、generate_outline、revise_outline、generate_design 和 retry_creation_task 可直接展示该资源。卡片用只读 studio_status 获取同一作品的状态，完成后继续检查版本并刷新图片，右侧修改内容可反映到对话预览。

open_studio 返回的 URL 是右侧完整工作台入口，不代表要自动打开浏览器。全部页面制作完成且当前预览可见时，预览框右上角显示「编辑」。点击后按需加载同一作品的编辑器，通过宿主连接读写；支持展开的宿主在展开视图中编辑，其余宿主在卡片内编辑；step 决定右侧的大纲/画布/导出落点。无论 step 为何，对话卡片始终保持轻量展示。浏览器根路径仍提供完整工作台。
