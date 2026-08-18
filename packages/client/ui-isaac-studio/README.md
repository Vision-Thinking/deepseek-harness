# `@deepseek-ai/dsh-client-ui-isaac-studio`

English | [中文](README.zh.md)

Optional DSH Web workbench for an existing Isaac Studio service. The plugin adds one conversation view containing a Three.js scene, ROS 2 MJPEG camera streams, device telemetry, and explicit load/reset controls. Its Host half mounts a bounded same-origin proxy, publishes the upstream address to the Agent shell, and contributes a restricted scene-editing skill.

Enable the disabled Web profile row with the included patch:

```sh
DSH_ISAAC_STUDIO_URL=http://127.0.0.1:8318 \
  dsh --profile web --patch \
  node_modules/@deepseek-ai/dsh-client-ui-isaac-studio/enable.patch.yml \
  --host 127.0.0.1
```

## Agent Scene Editing

The model does not need a copy of the Studio repository or a mounted scene directory. `isaac_scene_inspect` reads both Studio's `scene.yaml`-derived description and the exact Three.js preview geometry. `isaac_scene_move` and `isaac_scene_set_param` delegate persistent changes to Studio's existing validated scene editor, and `isaac_scene_check` validates the generated result. The skill requires the sequence inspect, calculate, edit, check, inspect; it explicitly prohibits searching the DSH container filesystem for scene YAML. A failed check remains failed even when the final inspection confirms the requested geometry, and its exact Studio diagnostic is preserved. The current Studio support check only recognizes belt support, so a geometrically valid object-on-object stack is reported as that checker limitation instead of being silently declared valid or moved back to the belt.

Only two persistent scene mutations are exposed: moving or reorienting an existing instance, and changing one declared scalar parameter. The plugin does not expose create, remove, raw YAML or generated-file editing, arbitrary Studio writes, or robot jog. Every truth edit requires explicit user intent. After an edit, the Agent reports the resulting transform or parameter and reminds the user that the Three.js preview has changed while Isaac Sim still requires an explicit reload.

## Model Experience

### Studio prompt, skill, tools, and shell variable

#### What the model sees

When `surfaceContext` is true, one global prompt section describes the connected view, the `isaac-studio-edit-scene` runtime skill supplies the authoritative editing workflow, and six tools provide inspection, restricted truth edits, validation, load, and reset. The managed shell environment contains `DSH_ISAAC_STUDIO_URL` with the configured Studio origin. Camera frames and high-frequency telemetry stay in the browser view rather than being copied into conversation history. When `surfaceContext` is false, none of these contributions is registered.

##### Prompt text

```markdown
An Isaac Sim Studio is connected to this DSH Web session. The Studio view shows the compiled scene truth, live ROS 2 camera streams, and device telemetry. Use $DSH_ISAAC_STUDIO_URL with read-only HTTP requests to inspect /api/scenes, /api/scene/<name>, /api/run/cameras, and /api/run/state. For every request to modify scene truth, load and follow the isaac-studio-edit-scene skill; do not search the DSH container filesystem for scene YAML. Use isaac_sim_load only when the user explicitly asks to load or synchronize the displayed truth into Isaac Sim. Use isaac_sim_reset only when the user explicitly asks to restore the running stage to the initial state from its most recent load; reset does not incorporate later truth edits. After changing scene truth, always remind the user in their language that the Three.js preview is updated and Isaac Sim needs the scene reloaded to synchronize. Camera frames and high-frequency telemetry are transient display data and are not part of the conversation. Never call other Studio mutation or jog endpoints.
```

#### Token effect

One fixed prompt paragraph, six fixed tool schemas, one on-demand skill description, and one managed-environment variable description per session. Full skill instructions enter context only when selected, and the amount remains bounded for the process.

#### KV Cache effect

The global section and environment description are stable for the plugin mount, so they remain in the reusable request prefix across turns.

## Known Limitations and Deferred Work

- The browser proxy accepts reads plus validated JSON `POST` requests to exactly `/api/load` and `/api/reset`. Scene edits are Host-side Agent tools backed by Studio's loopback-only tool API, not additional browser proxy routes.
- Scene editing is intentionally limited to existing-instance transform changes and declared scalar parameters. Creating or removing instances and arbitrary source-file changes remain unavailable.
- Reset restores the initial state from the most recent successful load. If the compiled Three.js truth changes later, load it before resetting can reflect that truth.
- Studio endpoints are assumed to use the current `/api/*`, `/asset/*`, and `/run/stream/*` contracts. The plugin does not negotiate API versions yet.
- MJPEG streams have no per-camera retry UI; the browser's image connection retries when the view remounts or the user refreshes the tab.
- The renderer supports Studio boxes, spheres, axis-aware cylinders, STL meshes, camera frustums, and rig reach helpers. Other geometry kinds fall back to boxes.
