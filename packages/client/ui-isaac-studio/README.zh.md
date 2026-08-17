# `@deepseek-ai/dsh-client-ui-isaac-studio`

[English](README.md) | 中文

这是面向既有 Isaac Studio 服务的可选 DSH Web 工作台。插件增加一个对话视图，其中包含 Three.js 场景、ROS 2 MJPEG 相机流和只读设备遥测。它的 Host 端挂载同源且仅允许 `GET`/`HEAD` 的代理，并把上游地址提供给 Agent shell。

使用随包提供的 patch 启用 Web profile 中默认禁用的配置项：

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## 模型体验

### Studio system prompt 与 shell 变量

#### 模型看到的内容

当 `surfaceContext` 为 true 时，一个全局 prompt section 会说明已连接的视图与只读 endpoint，managed shell environment 则包含配置为 Studio origin 的 `DSH_ISAAC_STUDIO_URL`。相机画面与高频遥测只保留在浏览器视图中，不会复制到对话历史。当 `surfaceContext` 为 false 时，两项内容都不会注册。

##### Prompt 原文

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Do not call Studio jog, load, or reset endpoints unless the user explicitly asks for that operation and the deployment separately authorizes it.
```

#### Token 影响

每个 session 增加一个固定 prompt 段落和一条 managed-environment 变量说明，数量在进程生命周期内保持不变。

#### KV Cache 影响

全局 section 与环境说明在插件挂载期间保持稳定，因此可在各 turn 之间留在可复用的请求前缀中。

## 已知限制与延后工作

- 代理会明确拒绝除 `GET` 和 `HEAD` 之外的所有方法；场景加载、点动、重置和其他控制操作不属于此 MVP。
- 插件假设 Studio 提供当前的 `/api/*`、`/asset/*` 和 `/run/stream/*` 契约，尚不协商 API 版本。
- MJPEG 流没有逐相机重试 UI；视图重新挂载或用户刷新页签时，浏览器会重新建立图像连接。
- 首版场景支持 Studio box、sphere、cylinder、STL mesh 和相机标记；其他几何类型会回退成 box。
