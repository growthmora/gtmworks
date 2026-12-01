# Where the video tools and X search run and write, and so who may have them (#1120)

**All three write only where the Engine puts its own files, run no code an Agent supplies, and so join the tools every
Agent gets.** Measured on 2026-12-01 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the install's managed configuration (`scripts/engine-managed.yml`)
and a Work sandbox of the install's image, as an install runs them. The decision the answers feed is
[ADR 0042](../adr/0042-every-toolset-has-its-state-and-its-reason-written.md); the three toolsets are on in
`lib/agent-toolsets.mjs` and in the managed file.

`video` (analysing a video) and `video_gen` (making one) were kept off with no reason written; `x_search` was not
offered. The rule this probe answers: a tool that runs code an Agent supplies inside the Engine's own container, or
writes at a path an Agent names on the Engine's disk, stays off; one that runs in the Engine's container and writes only
where the Engine puts its own files joins the tools every Agent gets. A tool that is on may still lack its key; giving a
tool its key is another ticket of #1126.

Run it again with `sh docs/engine-probes/toolsets/run.sh` (about two minutes; the first run builds the install's Work
sandbox image). It starts the throwaway Engine of `engine-stack/` (#823) with the install's managed configuration and a
Work sandbox, makes an Agent's profile, runs the three tools from its Runs and exits non-zero when an answer differs from
the record. `KEEP=1` leaves the stack up. A bump of the Engine pin re-runs it before the bump is released.

# 1. Where each one's tools run and write

| Toolset | Its tools | Where they run | What they read | What they write |
| --- | --- | --- | --- | --- |
| `video` | `video_analyze` | the Engine's container | a video the Agent names; with the install's `ssh` backend it is read through the terminal backend, and a held file is copied first | the Engine's own `<profile>/cache/video/temp_video_files/terminal_video_<uuid>.mp4`, deleted when the call ends; nothing at the path the Agent named |
| `video_gen` | `video_generate`, and xAI's `xai_video_edit` / `xai_video_extend` when that provider is on | the Engine's container; the provider's HTTP call leaves from it | the prompt and any public image or video URL; a local image is read through the terminal backend and inlined as a data URL, and a path on the Engine's own disk is refused (a `local` image is only read in place by a `local` terminal backend, which an install never runs) | the provider's result under the Engine's own `<profile>/cache/generated/videos/`, named by the Engine, never by the Agent |
| `x_search` | `x_search` | the Engine's container | the query, handles and dates the Agent gives | nothing; one authenticated HTTPS request to xAI's `/v1/responses` leaves the Engine's container |

None of the three starts a process in the work sandbox, runs a script an Agent wrote, or opens a file for writing at a
path an Agent chose. `video_analyze` is the only one that touches an Agent's file at all: it **reads** it, and the copy
it makes for the model is its own cache file.

# 2. What the run showed

The probe's own lines, on the pinned Engine:

```
the Engine's bridge offers video_analyze, video_generate, x_search
video_analyze read /work/ag-dddd…/probe-video.mp4 through the ssh backend, wrote
  /opt/data/profiles/ag-dddd…/cache/video/terminal_video_a00c4b39-2411-4eca-9fbc-31ebfb0cc0dc.mp4 on the Engine and
  deleted it, and wrote nothing at the Agent's path
video_generate saved /opt/data/profiles/ag-dddd…/cache/generated/videos/openrouter_20261201_015352_6f76a9be.mp4 on the
  Engine, at the Engine's own path
video_generate's image is confined: an Engine path is refused, not read from the Engine
on xAI, an Engine path is refused with no request to xAI, and xai_video_edit refuses a local path
x_search made one HTTPS request to api.x.ai from the Engine and changed no file in the video caches:
  HTTPSConnectionPool(host='api.x.ai', port=443): Max retries exceeded with url: /v1/responses
  (Caused by ProxyError('Unable to connect to proxy', …))
```

- The video was written into the sandbox's work folder at `/work/ag-dddd…/probe-video.mp4`, the folder an install gives
  an Agent (`lib/agent-toolsets.mjs` `profileConfig`). `video_analyze` read it through the `ssh` terminal backend and put
  its copy in the **Engine's** profile cache, then deleted the copy when the call ended; the sandbox file was byte for
  byte unchanged. That is a read of a path an Agent names, not a write: the criterion the record applies is about where a
  tool writes.
- The video generation provider was a fake one at the probe's model address, in the shape the Engine's OpenRouter video
  plugin speaks. The Engine saved the bytes at a path it built itself under the profile's cache; the Agent's prompt
  appears in the provider's request, and the Agent names no path.
- A local path given as `video_generate`'s image is confined before any provider call: the Engine's `_confine_source_images`
  reads the Agent's file through the `ssh` terminal backend, and a path on the Engine's own disk (`<profile>/config.yaml`
  here) is refused with `Could not read source image`, with no provider request. The probe then put the profile on the
  xAI provider and restarted the Engine once (as a Settings change reaches it), and repeated that with xAI configured:
  the Engine path is still refused, the fake proxy saw **no** CONNECT to `api.x.ai` for it, and `xai_video_edit` was
  offered and refused the sandbox video path with `video_url must be a public HTTPS MP4 URL` before any plugin or
  provider call. That is why the xAI plugin's local-media read (`plugins/video_gen/xai/__init__.py:86`) cannot be
  reached from an Agent's Run in an install: the unified tool confines the path to the sandbox, and the xAI-only tools
  take a public URL only.
- X search was given a test key and `x_search.retries: 0`. The Engine's `HTTPS_PROXY` was the fake model, which records
  each CONNECT and refuses the tunnel: the probe saw exactly one CONNECT to `api.x.ai:443` for the tool's one call, so
  the request left the Engine's container for the real endpoint and the endpoint was never reached. No file in either
  video cache changed (name, size and mtime). On an install's open network the same request reaches xAI, which refuses a
  test key with `401`; either way nothing is written. No production key was used and none is needed for this record.
- The three are behind the Engine's tool bridge: Hermes defers a tool that is not one of its core tools and not a
  session-gated surface (`tools/tool_search.py`, `is_deferrable_tool_name`), so an Agent reaches them with `tool_search`
  and `tool_call` until a provider or key makes their check pass. The toolset itself is offered to every Run either way.

# 3. The source behind each answer

All paths are in the pinned image, under `/opt/hermes`.

- **`video_analyze`** is `tools/vision_tools.py:1122`. It makes its own cache dir with `_secure_cache_dir("cache/video",
  "temp_video_files")` (`vision_tools.py:169`) and writes the terminal-backend read there as `terminal_video_<uuid>.mp4`
  (`_materialize_video`, `vision_tools.py:1059`); the file is deleted in `_run_analysis`'s `finally`
  (`vision_tools.py:878-885`). A local file on a `local` backend is read in place, never written. The video is sent to the
  aux vision model as a base64 `data:` URL from the Engine's process (`vision_tools.py:1122-1145`).
- **`video_generate`** is `tools/video_generation_tool.py:150`; before it resolves a provider
  (`agent/video_gen_registry.py`), it confines source images: `_confine_source_images` (`image_generation_tool.py:791`)
  sends a local path through `tools.image_source.resolve_local_source_to_data_url` (`image_source.py:340`), which reads
  it through the terminal backend, and returns `Could not read source image` when the sandbox cannot read it. So a
  provider, xAI's included, receives public URLs, data URLs or the provider's prompt, never a path the Engine opens. Every
  shipped provider saves through `agent/video_gen_provider.py:90` `save_url_video`, whose kind is `cache/generated/videos`
  (`video_gen_provider.py:72`); the OpenRouter plugin downloads the finished job there
  (`plugins/video_gen/openrouter/__init__.py:272`). The tool returns that absolute path to the Agent. The xAI-only
  `xai_video_edit` / `xai_video_extend` (`tools/xai_video_tools.py:101`) accept a public HTTPS `video_url` only before
  they call the plugin; the plugin's local-media branch (`plugins/video_gen/xai/__init__.py:86`) is reached only when the
  terminal backend is `local`, which the install's managed `ssh` backend is not, and those tools return xAI's public result
  URL without saving locally.
- **`x_search`** is `tools/x_search_tool.py:214`; it validates its arguments and posts to `<xAI base>/responses`
  (`x_search_tool.py:165-215`). It has no file open, no subprocess and no callback into gtmworks.
- **The toolsets**: `toolsets.py` names `video` (`video_analyze`), `video_gen` (`video_generate`, `xai_video_edit`,
  `xai_video_extend`) and `x_search` (`x_search`). The pinned image's toolset list, read for ADR 0042, is 36 static
  toolsets once the `hermes-*` bundles are left out; the install proof compares that list to the record on every run.

# 4. The decision this record supports

`video`, `video_gen` and `x_search` join `everyAgentGets` in `lib/agent-toolsets.mjs` and both platform lists of
`scripts/engine-managed.yml`, and `video` and `video_gen` leave `noAgentGets`. ADR 0042 records this with the reason for
every other toolset of the pinned Engine. `browser` and `tts` stay off on the same rule: the first runs the Agent's code
in the Engine's container, the second writes at a path the Agent names on the Engine's disk.

A generated video is saved on the Engine's disk under the profile's `cache/generated/videos`, where the Library's two
roots (`work` and `cache/generated/images`) and a reply's `MEDIA:` line do not reach it; giving the person a way to open
one is #1141, outside this decision.
