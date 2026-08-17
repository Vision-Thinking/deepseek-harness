# `@deepseek-ai/dsh-client-ui-isaac-studio`

English | [中文](README.zh.md)

Optional DSH Web workbench for an existing Isaac Studio service. The plugin adds one conversation view containing a Three.js scene, ROS 2 MJPEG camera streams, and read-only device telemetry. Its Host half mounts a same-origin, GET/HEAD-only proxy and publishes the upstream address to the Agent shell.

Enable the disabled Web profile row with the included patch:

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## Model Experience

### Studio system prompt and shell variable

#### What the model sees

When `surfaceContext` is true, one global prompt section describes the connected view and read-only endpoints, and the managed shell environment contains `DSH_ISAAC_STUDIO_URL` with the configured Studio origin. Camera frames and high-frequency telemetry stay in the browser view rather than being copied into conversation history. When `surfaceContext` is false, neither contribution is registered.

##### Prompt text

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Do not call Studio jog, load, or reset endpoints unless the user explicitly asks for that operation and the deployment separately authorizes it.
```

#### Token effect

One fixed prompt paragraph and one managed-environment variable description per session; the amount is constant for the process.

#### KV Cache effect

The global section and environment description are stable for the plugin mount, so they remain in the reusable request prefix across turns.

## Known Limitations and Deferred Work

- The proxy deliberately rejects every method except `GET` and `HEAD`; scene loading, jog, reset, and other control operations remain outside this MVP.
- Studio endpoints are assumed to use the current `/api/*`, `/asset/*`, and `/run/stream/*` contracts. The plugin does not negotiate API versions yet.
- MJPEG streams have no per-camera retry UI; the browser's image connection retries when the view remounts or the user refreshes the tab.
- The first scene supports Studio boxes, spheres, cylinders, STL meshes, and camera markers. Other geometry kinds fall back to boxes.
