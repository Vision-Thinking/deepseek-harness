# `@deepseek-ai/dsh-client-ui-isaac-studio`

English | [中文](README.zh.md)

Optional DSH Web workbench for an existing Isaac Studio service. The plugin adds one conversation view containing a Three.js scene, ROS 2 MJPEG camera streams, device telemetry, and explicit load/reset controls. Its Host half mounts a bounded same-origin proxy and publishes the upstream address to the Agent shell.

Enable the disabled Web profile row with the included patch:

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## Model Experience

### Studio prompt, tools, and shell variable

#### What the model sees

When `surfaceContext` is true, one global prompt section describes the connected view, two tools expose explicitly requested load/reset operations, and the managed shell environment contains `DSH_ISAAC_STUDIO_URL` with the configured Studio origin. Camera frames and high-frequency telemetry stay in the browser view rather than being copied into conversation history. When `surfaceContext` is false, none of these contributions is registered.

##### Prompt text

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene truth, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. Use isaac_sim_load only when the user explicitly asks to load or synchronize the displayed truth into Isaac Sim. Use isaac_sim_reset only when the user explicitly asks to restore the running stage to the initial state from its most recent load; reset does not incorporate later truth edits. After changing scene truth, always remind the user in their language that the Three.js preview is updated and Isaac Sim needs the scene reloaded to synchronize. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Never call other Studio mutation or jog endpoints.
```

#### Token effect

One fixed prompt paragraph, two fixed tool schemas, and one managed-environment variable description per session; the amount is constant for the process.

#### KV Cache effect

The global section and environment description are stable for the plugin mount, so they remain in the reusable request prefix across turns.

## Known Limitations and Deferred Work

- The proxy accepts reads plus validated JSON `POST` requests to exactly `/api/load` and `/api/reset`; jog and every other mutation remain unavailable.
- Reset restores the initial state from the most recent successful load. If the compiled Three.js truth changes later, load it before resetting can reflect that truth.
- Studio endpoints are assumed to use the current `/api/*`, `/asset/*`, and `/run/stream/*` contracts. The plugin does not negotiate API versions yet.
- MJPEG streams have no per-camera retry UI; the browser's image connection retries when the view remounts or the user refreshes the tab.
- The renderer supports Studio boxes, spheres, axis-aware cylinders, STL meshes, camera frustums, and rig reach helpers. Other geometry kinds fall back to boxes.
