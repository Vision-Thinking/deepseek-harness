# `@deepseek-ai/dsh-client-ui-isaac-studio`

[English](README.md) | 中文

这是面向既有 Isaac Studio 服务的可选 DSH Web 工作台。插件增加一个对话视图，其中包含 Three.js 场景、ROS 2 MJPEG 相机流、设备遥测以及明确的载入与重置操作。它的 Host 端挂载受限的同源代理，把上游地址提供给 Agent shell，并注册一个受限的场景编辑 skill。

使用随包提供的 patch 启用 Web profile 中默认禁用的配置项：

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## Agent 场景编辑

模型不需要持有 Studio 仓库副本，也不需要挂载场景目录。`isaac_scene_inspect` 同时读取 Studio 从 `scene.yaml` 得出的描述和 Three.js 预览所使用的精确几何信息；`isaac_scene_move` 与 `isaac_scene_set_param` 把持久修改交给 Studio 既有的受校验场景编辑层；`isaac_scene_check` 校验生成结果。Skill 强制执行“检查、计算、修改、校验、复查”的顺序，并明确禁止到 DSH 容器文件系统里搜索场景 YAML。即使最终复查确认了目标几何关系，失败的检查仍然保持失败，而且 Studio 的原始诊断会被完整保留。当前 Studio 的支撑检查只识别传送带支撑，因此几何上有效的物体叠放会被明确报告为检查器能力限制，而不会被悄悄宣称为通过或为了消除错误而移回传送带。

插件只开放两类持久场景修改：移动或旋转一个已有实例，以及修改一个已声明的标量参数。它不开放创建、删除、直接编辑 YAML 或生成文件、任意 Studio 写请求以及机器人点动。每次真值修改都必须来自用户明确请求。修改完成后，Agent 会报告最终 transform 或参数，并提醒用户 Three.js 预览已经变化，但 Isaac Sim 仍需明确重新载入才能同步。

## 模型体验

### Studio prompt、skill、tools 与 shell 变量

#### 模型看到的内容

当 `surfaceContext` 为 true 时，一个全局 prompt section 会说明已连接的视图，`isaac-studio-edit-scene` runtime skill 提供权威的编辑流程，六个 tools 则提供检查、受限真值修改、校验、载入和重置。Managed shell environment 包含配置为 Studio origin 的 `DSH_ISAAC_STUDIO_URL`。相机画面与高频遥测只保留在浏览器视图中，不会复制到对话历史。当 `surfaceContext` 为 false 时，这些贡献都不会注册。

##### Prompt 原文

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene truth, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. For every request to modify scene truth, load and follow the isaac-studio-edit-scene skill; do not search the DSH container filesystem for scene YAML. Use isaac_sim_load only when the user explicitly asks to load or synchronize the displayed truth into Isaac Sim. Use isaac_sim_reset only when the user explicitly asks to restore the running stage to the initial state from its most recent load; reset does not incorporate later truth edits. After changing scene truth, always remind the user in their language that the Three.js preview is updated and Isaac Sim needs the scene reloaded to synchronize. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Never call other Studio mutation or jog endpoints.
```

#### Token 影响

每个 session 增加一个固定 prompt 段落、六个固定 tool schema、一条按需加载的 skill 描述和一条 managed-environment 变量说明。完整 skill 指令只在被选择时进入上下文，整体数量在进程生命周期内保持有界。

#### KV Cache 影响

全局 section 与环境说明在插件挂载期间保持稳定，因此可在各 turn 之间留在可复用的请求前缀中。

## 已知限制与延后工作

- 浏览器代理允许读取，以及只发往 `/api/load` 和 `/api/reset` 的已校验 JSON `POST`。场景编辑由 Host 侧 Agent tools 通过 Studio 仅限 loopback 的 tool API 完成，不会增加浏览器代理写入路由。
- 场景编辑有意限制为已有实例的 transform 修改和已声明的标量参数。创建或删除实例以及任意源文件修改仍不可用。
- 重置恢复的是最近一次成功载入时的初始状态。如果之后修改了 Three.js 编译真值，必须先载入，重置才可能体现该真值。
- 插件假设 Studio 提供当前的 `/api/*`、`/asset/*` 和 `/run/stream/*` 契约，尚不协商 API 版本。
- MJPEG 流没有逐相机重试 UI；视图重新挂载或用户刷新页签时，浏览器会重新建立图像连接。
- renderer 支持 Studio box、sphere、带轴向的 cylinder、STL mesh、相机视锥和 rig 可达范围；其他几何类型会回退成 box。
