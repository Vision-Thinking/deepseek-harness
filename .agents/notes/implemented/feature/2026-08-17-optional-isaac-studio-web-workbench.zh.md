# Agent Note: 可选的 Isaac Studio Web 工作台

Status: implemented

[English](2026-08-17-optional-isaac-studio-web-workbench.md) | 中文

## 问题

Isaac Sim 操作人员需要在同一个 DSH 浏览器会话中使用 Agent 对话、可操作的编译后场景、实时 ROS 2 相机画面和设备遥测。Isaac Studio 已经持有仿真、ROS 2 发现和场景编译，因此把该后端复制进 DSH 会产生第二套控制实现，并让两个原本可独立部署的系统耦合。把这些显示数据当作普通聊天内容，也会持久化没有长期对话意义的高频图像和遥测。

## 决策

`@deepseek-ai/dsh-client-ui-isaac-studio` 是一个可选的双端 Cordis 插件。Web profile 声明的配置项默认禁用，由包内的 `enable.patch.yml` 启用并选择既有 Studio HTTP origin。移除该 patch 后，Host 路由、Agent 上下文、浏览器 bundle、对话页签、轮询 runtime、WebGL 资源和相机连接都会通过常规插件与组件生命周期一并移除。

Host 端把 `/isaac-studio` 挂载为同源代理，只接受 `GET` 与 `HEAD`，仅转发少量允许的请求 header，剥离逐跳响应 header，不经缓冲地传输 MJPEG，并在卸载时中止仍保留的上游请求。该端同时提供模型环境说明和 `DSH_ISAAC_STUDIO_URL`，但不会通过 Agent tool 暴露 Studio 控制 endpoint，也不会授权点动、加载或重置操作。

浏览器端注册一个 session scope 的 `conversation.view` 配置项。与 React 无关的 snapshot runtime 会校验并联接 `/api/scenes`、`/api/scene/<name>`、`/api/run/cameras` 和 `/api/run/state`，React 通过 slot hook 适配器接收这些状态。该视图为 Three.js renderer 提供无边框场景区域，并在相邻的响应式遥测区域中显示 ROS 2 MJPEG 流和设备状态。React 持有挂载时机，renderer 持有 canvas、动画、resize、geometry、material、controls 和确定性卸载。

Isaac Studio 仍是唯一的仿真后端。DSH 只依赖它的读取契约；此功能不会修改 Studio 源码、ROS 2 topic、场景文件或其部署。

## 曾考虑的替代方案

**扩展既有 Isaac Studio 前端并嵌入 DSH 对话。** 不采用：Studio 将不得不持有 DSH session 与插件组合，而本次产品中心是 Agent 浏览器，Studio 已经是稳定后端。

**把 Isaac Studio 后端代码合并进 DSH。** 不采用：这会重复仿真与 ROS 2 职责，扩大 DSH runtime，并阻止两个项目独立部署。

**把相机画面与遥测渲染为 Agent 消息。** 不采用：瞬时高频状态会膨胀持久 session log、模型上下文和 replay，却不会改善操作控制。

**在第一版插件中启用 Studio mutation endpoint。** 不采用：HTTP 可达性不是授权或运动安全策略。后续控制能力需要明确的用户意图、部署授权以及自身的安全契约。

## 后果

启用后的 DSH Web 部署可以在普通对话旁显示当前 Studio 场景和 ROS 2 观测，不必替换对话外壳或 Studio 后端。client bundle 包含 Three.js，且只在启用可选配置项时加载；已选择的相机视图会保持长期 HTTP 流，runtime 轮询会按固定显示节奏增加读取流量。首版 renderer 覆盖 primitive shape、STL mesh 和相机标记，而不是所有可能的 USD asset。聚焦测试固定代理只读行为、wire 规范化、活动场景选择与失败状态；组装后的浏览器检查继续负责验证运行中 Studio 的 WebGL 像素、响应式取景和实时 MJPEG 传输。
