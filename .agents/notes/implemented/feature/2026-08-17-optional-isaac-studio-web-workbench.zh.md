# Agent Note: 可选的 Isaac Studio Web 工作台

Status: implemented

[English](2026-08-17-optional-isaac-studio-web-workbench.md) | 中文

## 问题

Isaac Sim 操作人员需要在同一个 DSH 浏览器会话中使用 Agent 对话、可操作的编译后场景、实时 ROS 2 相机画面和设备遥测。Isaac Studio 已经持有仿真、ROS 2 发现和场景编译，因此把该后端复制进 DSH 会产生第二套控制实现，并让两个原本可独立部署的系统耦合。把这些显示数据当作普通聊天内容，也会持久化没有长期对话意义的高频图像和遥测。

## 决策

`@deepseek-ai/dsh-client-ui-isaac-studio` 是一个可选的双端 Cordis 插件。Web profile 声明的配置项默认禁用，由包内的 `enable.patch.yml` 启用并选择既有 Studio HTTP origin。移除该 patch 后，Host 路由、Agent 上下文、浏览器 bundle、对话页签、轮询 runtime、WebGL 资源和相机连接都会通过常规插件与组件生命周期一并移除。

Host 端把 `/isaac-studio` 挂载为同源代理，允许读取，以及只发往 `/api/load` 和 `/api/reset` 的经过 schema 校验与大小限制的 JSON `POST`。它仅转发少量允许的请求 header，剥离逐跳响应 header，不经缓冲地传输 MJPEG，拒绝其他所有写操作，并在卸载时中止仍保留的上游请求。该端同时提供模型环境说明、`DSH_ISAAC_STUDIO_URL`、六个 Agent tools，以及 runtime skill `isaac-studio-edit-scene`。

该 skill 把 Studio 定义为场景权威来源，并禁止使用 Bash、Grep、Glob 或文件系统搜索在 DSH 容器中查找场景 YAML。`isaac_scene_inspect` 会把 Studio 的 `scene_describe` 结果和精确的 Three.js 预览 payload 合并。Agent 能执行的持久真值修改只有 `scene_move` 与 `scene_set_param`，在 DSH 中分别包装成 `isaac_scene_move` 与 `isaac_scene_set_param`；创建或删除实例、直接编辑源文件、任意 Studio 写入和点动都仍不可用。工作流要求依次检查、计算坐标、执行一次受限修改、运行 `isaac_scene_check`，最后再次检查。只有无错误且明确报告成功的检查结果才算通过；当业务检查失败但仍使用 HTTP 200 时，Host 适配器会保留 Studio 的诊断文本，最终几何检查不能替代这个失败结果。对于与预览几何一致的有意物体叠放，如果 Studio 只识别传送带的物体支撑检查拒绝该结果，Agent 会保留叠放并报告检查器限制，而不是宣称检查成功。Tool 描述和 prompt policy 要求用户明确表达意图，最终回复还必须区分已经更新的 Three.js 真值与仍需重新载入的 Isaac Sim stage。

浏览器端注册一个 session scope 的 `conversation.view` 配置项。与 React 无关的 snapshot runtime 会校验并联接 `/api/scenes`、`/api/scene/<name>`、`/api/run/cameras`、`/api/run/state` 和 `/api/load`，React 通过 slot hook 适配器接收这些状态与载入/重置命令。Runtime 对确定性的编译场景 payload 计算指纹，在真值变化后保持“需要重新载入”状态，只在一次新的匹配载入成功后清除。重置恢复最近一次载入的 stage，不会声称包含之后的真值修改。

该视图为 Three.js renderer 提供无边框场景区域，并在相邻的响应式遥测区域中显示 ROS 2 MJPEG 流和设备状态。Renderer 遵守 Studio 的线性 RGB 材质、ACES tone mapping、灯光、Z-up cylinder 轴向、相机视锥、可达范围、动态网格和 bounds 取景契约，使浏览器预览保留 Studio 的视觉含义。React 持有挂载时机，renderer 持有 canvas、动画、resize、geometry、material、controls 和确定性卸载。

Isaac Studio 仍是唯一的仿真后端，也是场景编辑语义的唯一持有者。DSH 依赖它的读取契约和受校验的场景 tool 契约；此功能不会修改 Studio 源码、ROS 2 topic 或其部署。

## 曾考虑的替代方案

**扩展既有 Isaac Studio 前端并嵌入 DSH 对话。** 不采用：Studio 将不得不持有 DSH session 与插件组合，而本次产品中心是 Agent 浏览器，Studio 已经是稳定后端。

**把 Isaac Studio 后端代码合并进 DSH。** 不采用：这会重复仿真与 ROS 2 职责，扩大 DSH runtime，并阻止两个项目独立部署。

**把相机画面与遥测渲染为 Agent 消息。** 不采用：瞬时高频状态会膨胀持久 session log、模型上下文和 replay，却不会改善操作控制。

**为方便起见代理所有 Studio mutation。** 不采用：HTTP 可达性不是授权或运动安全策略。浏览器代理只暴露载入与重置。Host 侧 Agent tools 只通过 Studio 受校验的编辑器开放已有实例移动和已声明参数修改，要求用户明确表达意图，并保留 Studio 检查和部署开关作为最终授权。

## 后果

启用后的 DSH Web 部署可以在普通对话旁显示当前 Studio 场景和 ROS 2 观测，不必替换对话外壳或 Studio 后端。Agent 无需访问 Studio 文件系统，就能检查权威真值、移动已有物体、修改已声明参数并校验结果。操作人员与 Agent 可以明确载入编译真值或重置已载入 stage，其他所有 mutation 仍在插件之外。client bundle 包含 Three.js，且只在启用可选配置项时加载；已选择的相机视图会保持长期 HTTP 流，runtime 会按固定显示节奏重新编译预览数据以检测真值变化。聚焦测试固定代理边界、受限 tool 映射与校验、skill 注册、命令完成、线性 RGB、wire 规范化、真值变化检测、活动场景选择与失败状态；组装后的浏览器检查继续负责验证运行中 Studio 的 WebGL 像素、响应式取景和实时 MJPEG 传输。
