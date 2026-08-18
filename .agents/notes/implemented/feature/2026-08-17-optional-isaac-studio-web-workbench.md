# Agent Note: Optional Isaac Studio Web workbench

Status: implemented

English | [中文](2026-08-17-optional-isaac-studio-web-workbench.zh.md)

## Problem

An Isaac Sim operator needs Agent conversation, a manipulable compiled scene, live ROS 2 camera images, and device telemetry in one DSH browser session. Isaac Studio already owns simulation, ROS 2 discovery, and scene compilation, so copying that backend into DSH would create a second control implementation and couple two independently deployable systems. Treating the display as ordinary chat content would also persist high-frequency images and telemetry that have no durable conversational meaning.

## Decision

`@deepseek-ai/dsh-client-ui-isaac-studio` is one optional dual-face Cordis plugin. The Web profile declares its row disabled; the package-owned `enable.patch.yml` enables it and selects an existing Studio HTTP origin. Removing the patch removes the Host route, Agent context, browser bundle, conversation tab, polling runtime, WebGL resources, and camera connections through their ordinary plugin and component lifecycles.

The Host face mounts `/isaac-studio` as a same-origin proxy that accepts reads plus schema-checked, size-bounded JSON `POST` requests to exactly `/api/load` and `/api/reset`. It forwards a small header allowlist, strips hop-by-hop response headers, streams MJPEG without buffering, rejects every other mutation, and aborts retained upstream requests on disposal. The same face contributes model orientation, `DSH_ISAAC_STUDIO_URL`, six Agent tools, and the runtime skill `isaac-studio-edit-scene`.

The skill makes Studio the scene authority and prohibits using Bash, Grep, Glob, or filesystem search to find scene YAML in the DSH container. `isaac_scene_inspect` joins Studio's `scene_describe` result with its exact Three.js preview payload. The only persistent truth mutations exposed to the Agent are `scene_move` and `scene_set_param`, wrapped as `isaac_scene_move` and `isaac_scene_set_param`; creating or deleting instances, raw source edits, arbitrary Studio writes, and jog remain unavailable. The workflow requires inspect, coordinate calculation, one restricted edit, `isaac_scene_check`, and a final inspection. Only a non-error check result with an explicit success report counts as passing; the Host adapter preserves Studio's diagnostic text when a failed business check uses HTTP 200, and a final geometric inspection cannot replace that failed result. An intentional object stack that matches the preview geometry remains in place when Studio's belt-only object-support check rejects it, while the Agent reports that checker limitation instead of claiming success. Tool descriptions and prompt policy require explicit user intent, and the final response must distinguish the updated Three.js truth from an Isaac Sim stage that still requires reload.

The browser face registers one session-scoped `conversation.view` entry. A React-free snapshot runtime validates and joins `/api/scenes`, `/api/scene/<name>`, `/api/run/cameras`, `/api/run/state`, and `/api/load`; React receives that state and load/reset commands through the slot hook adapter. It fingerprints deterministic compiled-scene payloads, preserves a reload-required state after truth changes, and clears that state only after a new matching load succeeds. Reset restores the stage from its most recent load and never claims to incorporate later truth edits.

The view gives the Three.js renderer an unframed scene region and keeps ROS 2 MJPEG streams and device status in an adjacent responsive telemetry region. The renderer follows Studio's linear RGB material, ACES tone mapping, lighting, Z-up cylinder-axis, camera-frustum, reach-helper, dynamic-grid, and bounds-framing contracts so the browser preview preserves Studio's visual meaning. React owns mount timing, while the renderer owns canvas, animation, resize, geometry, material, controls, and deterministic disposal.

Isaac Studio remains the only simulation backend and the only owner of scene editing semantics. DSH depends on its read contracts and validated scene-tool contracts; this feature makes no changes to Studio source, ROS 2 topics, or its deployment.

## Alternatives considered

**Extend the existing Isaac Studio frontend and embed DSH conversation.** Rejected because Studio would need to own DSH session and plugin composition, while the requested product center is the Agent browser and Studio is already a stable backend.

**Merge Isaac Studio backend code into DSH.** Rejected because it would duplicate simulation and ROS 2 responsibilities, enlarge the DSH runtime, and prevent either project from being deployed independently.

**Render camera frames and telemetry as Agent messages.** Rejected because transient high-frequency state would inflate durable session logs, model context, and replay without improving operator control.

**Proxy every Studio mutation for convenience.** Rejected because HTTP reachability is not an authorization or motion-safety policy. The browser proxy exposes only load and reset. Host-side Agent tools expose only existing-instance move and declared-parameter changes through Studio's validated editor, require explicit user intent, and retain Studio checks and deployment flags as final authorization.

## Consequences

An enabled DSH Web deployment can present the current Studio scene and ROS 2 observations beside the ordinary conversation without replacing the conversation shell or Studio backend. The Agent can inspect authoritative truth, move existing items, change declared parameters, and validate the result without access to Studio's filesystem. Operators and the Agent can explicitly load compiled truth or reset the loaded stage, while all other mutations remain outside the plugin. The client bundle includes Three.js and is loaded only when the optional row is enabled; selected camera views retain long-lived HTTP streams, and runtime polling recompiles preview data at a fixed display cadence to detect truth changes. Focused tests pin proxy bounds, restricted tool mapping and validation, skill registration, command completion, linear RGB, wire normalization, truth-change detection, active-scene selection, and failure state; assembled browser checks remain responsible for WebGL pixels, responsive framing, and live MJPEG carriage against a running Studio.
