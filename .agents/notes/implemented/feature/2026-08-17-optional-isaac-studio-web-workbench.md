# Agent Note: Optional Isaac Studio Web workbench

Status: implemented

English | [中文](2026-08-17-optional-isaac-studio-web-workbench.zh.md)

## Problem

An Isaac Sim operator needs Agent conversation, a manipulable compiled scene, live ROS 2 camera images, and device telemetry in one DSH browser session. Isaac Studio already owns simulation, ROS 2 discovery, and scene compilation, so copying that backend into DSH would create a second control implementation and couple two independently deployable systems. Treating the display as ordinary chat content would also persist high-frequency images and telemetry that have no durable conversational meaning.

## Decision

`@deepseek-ai/dsh-client-ui-isaac-studio` is one optional dual-face Cordis plugin. The Web profile declares its row disabled; the package-owned `enable.patch.yml` enables it and selects an existing Studio HTTP origin. Removing the patch removes the Host route, Agent context, browser bundle, conversation tab, polling runtime, WebGL resources, and camera connections through their ordinary plugin and component lifecycles.

The Host face mounts `/isaac-studio` as a same-origin proxy that accepts only `GET` and `HEAD`, forwards a small header allowlist, strips hop-by-hop response headers, streams MJPEG without buffering, and aborts retained upstream requests on disposal. The same face contributes model orientation plus `DSH_ISAAC_STUDIO_URL`; it does not expose Studio control endpoints through an Agent tool or authorize jog, load, or reset operations.

The browser face registers one session-scoped `conversation.view` entry. A React-free snapshot runtime validates and joins `/api/scenes`, `/api/scene/<name>`, `/api/run/cameras`, and `/api/run/state`; React receives that state through the slot hook adapter. The view gives the Three.js renderer an unframed scene region and keeps ROS 2 MJPEG streams and device status in an adjacent responsive telemetry region. React owns mount timing, while the renderer owns canvas, animation, resize, geometry, material, controls, and deterministic disposal.

Isaac Studio remains the only simulation backend. DSH depends only on its read contracts, and this feature makes no changes to Studio source, ROS 2 topics, scene files, or its deployment.

## Alternatives considered

**Extend the existing Isaac Studio frontend and embed DSH conversation.** Rejected because Studio would need to own DSH session and plugin composition, while the requested product center is the Agent browser and Studio is already a stable backend.

**Merge Isaac Studio backend code into DSH.** Rejected because it would duplicate simulation and ROS 2 responsibilities, enlarge the DSH runtime, and prevent either project from being deployed independently.

**Render camera frames and telemetry as Agent messages.** Rejected because transient high-frequency state would inflate durable session logs, model context, and replay without improving operator control.

**Enable Studio mutation endpoints in the first plugin.** Rejected because HTTP reachability is not an authorization or motion-safety policy. A later control capability requires explicit user intent, deployment authorization, and its own safety contract.

## Consequences

An enabled DSH Web deployment can present the current Studio scene and ROS 2 observations beside the ordinary conversation without replacing the conversation shell or Studio backend. The client bundle includes Three.js and is loaded only when the optional row is enabled; selected camera views retain long-lived HTTP streams, and runtime polling adds read traffic at a fixed display cadence. The first renderer covers primitive shapes, STL meshes, and camera markers rather than every possible USD asset. Focused tests pin proxy read-only behavior, wire normalization, active-scene selection, and failure state; assembled browser checks remain responsible for WebGL pixels, responsive framing, and live MJPEG carriage against a running Studio.
