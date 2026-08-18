# `@deepseek-ai/dsh-client-ui-isaac-studio`

[English](README.md) | 中文

这是面向既有 Isaac Studio 服务的可选 DSH Web 工作台。插件增加一个对话视图，其中包含 Three.js 场景、ROS 2 MJPEG 相机流、设备遥测以及明确的载入与重置操作。它的 Host 端挂载受限的同源代理，并把上游地址提供给 Agent shell。

使用随包提供的 patch 启用 Web profile 中默认禁用的配置项：

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## 模型体验

### Studio prompt、tools 与 shell 变量

#### 模型看到的内容

当 `surfaceContext` 为 true 时，一个全局 prompt section 会说明已连接的视图，两个 tools 提供必须由用户明确请求的载入与重置操作，managed shell environment 则包含配置为 Studio origin 的 `DSH_ISAAC_STUDIO_URL`。相机画面与高频遥测只保留在浏览器视图中，不会复制到对话历史。当 `surfaceContext` 为 false 时，这些贡献都不会注册。

##### Prompt 原文

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene truth, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. Use isaac_sim_load only when the user explicitly asks to load or synchronize the displayed truth into Isaac Sim. Use isaac_sim_reset only when the user explicitly asks to restore the running stage to the initial state from its most recent load; reset does not incorporate later truth edits. After changing scene truth, always remind the user in their language that the Three.js preview is updated and Isaac Sim needs the scene reloaded to synchronize. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Never call other Studio mutation or jog endpoints.
```

#### Token 影响

每个 session 增加一个固定 prompt 段落、两个固定 tool schema 和一条 managed-environment 变量说明，数量在进程生命周期内保持不变。

#### KV Cache 影响

全局 section 与环境说明在插件挂载期间保持稳定，因此可在各 turn 之间留在可复用的请求前缀中。

## 已知限制与延后工作

- 代理允许读取，以及只发往 `/api/load` 和 `/api/reset` 的已校验 JSON `POST`；点动和所有其他写操作仍不可用。
- 重置恢复的是最近一次成功载入时的初始状态。如果之后修改了 Three.js 编译真值，必须先载入，重置才可能体现该真值。
- 插件假设 Studio 提供当前的 `/api/*`、`/asset/*` 和 `/run/stream/*` 契约，尚不协商 API 版本。
- MJPEG 流没有逐相机重试 UI；视图重新挂载或用户刷新页签时，浏览器会重新建立图像连接。
- renderer 支持 Studio box、sphere、带轴向的 cylinder、STL mesh、相机视锥和 rig 可达范围；其他几何类型会回退成 box。
