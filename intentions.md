# Intentions

Where Avalonia UI Maker is heading and the rules that get it there. Read this before adding a feature.

## The goal

The designer UI is its own product. Today a TypeScript extension host does the parsing, editing and code
generation. Later a C# process (Roslyn) takes that over. When that happens the UI must not change: it talks to
"a backend" through one message protocol and does not care what is on the other side.

Three layers, each replaceable:

| Layer | Today | Owns |
| --- | --- | --- |
| UI | `ui/` (plain JS and CSS in a webview) | drawing, interaction, local view state |
| Shell | `src/designerProvider.ts`, `src/extension.ts` | VS Code: webviews, the open documents, dialogs, tabs, the clipboard |
| Backend | `src/Features/*/Backend`, `src/axaml/*` | reading and writing AXAML and C#, Avalonia knowledge, code generation |

The shell is a pipe with VS Code features. The backend is the part the C# process replaces.

### How the three talk

- The UI sends a message (`UiToHost` in `src/Features/Common/Protocol/messages.ts`) and receives messages
  (`HostToUi`). Both maps type every field.
- The shell handles a few messages itself (navigation, dialogs, undo: `ShellOnlyType` in `Protocol/backend.ts`) and
  sends every other one to the backend, a `DesignerBackend`:
  - `handle(session, message)` answers a request with **effects**: edit a file, write a new one, post a message
    to the UI, toast, select, refresh data, open a file, put text on the clipboard, ask to confirm, ask for a value.
    The shell carries them out in order. A confirm or a prompt sends a follow-up request when the person answers.
  - `snapshot(session, type)` describes the session for the UI (the document tree, bindables, resources, pages...).
  - `syncDocument(file, text)` gives it the editor's text of open files, like a language server; it reads the rest
    from disk.
- Everything crossing the backend boundary is JSON and async, so the same interface works over a pipe.
- The protocol itself lives in `src/protocols`, one file per area like a typed API: `documents`, `state`, `designer`,
  `styles`, `resources`, `code`, `generators`, `components`. The shell calls `api.<area>.<method>(params)`; every
  method takes one params object that starts with the `session` and returns data or a union tagged by `kind`.
  `common.ts` has the shared results: `Done` (with effects), `Rejected`, `NeedsConfirm` and `NeedsInput` (the shell
  asks, then calls the same method again with the answer). `routes/` maps each message of the UI to one method call.
- `TsBackend` (`src/Features/Common/Backend/tsBackend.ts`) is today's backend: it answers `Api` through `createTsApi`,
  each feature building its own area in `src/Features/<Feature>/Backend/api.ts` over a request context
  (`Ctx`: read files, edit, write, toast, select, ...) that records the effects.

## Rules

1. **The UI only speaks the protocol.** It reaches the outside world through `window.DesignerHost`
   (`ui/host.js`): `send(msg)`, `onMessage(fn)`, `getState()`, `setState(s)`. No `acquireVsCodeApi` anywhere else.
2. **Every message is typed in `src/Features/Common/Protocol/messages.ts`.** A new message is added there first,
   then handled by the shell or by one feature's backend. `tests/protocol.test.js` fails when the UI sends a name
   that is not listed, or a message has no handler (or two).
3. **The UI does not know Avalonia; the backend tells it.** Facts like which controls can drop their theme look,
   which states a control has, or which parts of a ComboBox can be styled come from the backend as data
   (`catalog.design`, built in `src/axaml/designData.ts`). The UI renders them.
4. **The UI never writes AXAML or C#.** It sends an intent ("set this property", "add a class") and gets a new
   document snapshot back. Text building happens in the backend.
5. **Drawing logic stays in the UI.** Mapping Avalonia values to CSS for the preview (alignment, fonts, brushes)
   is presentation, so it belongs in `ui/`.
6. **Do not go out of our way.** Move logic out of the UI when we touch it anyway or when it is cheap.
   No big rewrites just for purity.
7. **The backend never imports `vscode`; the shell never imports `src/axaml`.** The backend says what should happen
   as effects; the shell knows how to do it in VS Code. `tests/protocol.test.js` checks both.

## Features

`src/Features/<Feature>/` groups everything of one feature. `src/Features/Common/` holds what several features
share (AXAML parsing, editing, the catalog, styles, C#, bindings, the project, the protocol, dotnet, theme).

- `Pages/`: whole views, named `<Name>Page.ts` (the designer, the Class studio, the item template tab).
- `Components/`: the parts of a feature's UI, one file per component, named after it.
- `Backend/`: the feature's part of the backend (`index.ts`), host code with no VS Code in it.
- Pages and Components are webview code: checked by `ui/tsconfig.json` with the component kit, never imported by
  the host, and they reach the backend only through the protocol. The root `tsconfig.json` leaves them out.
  The Components feature keeps its components directly in its folder, beside `Backend/`.
- `Common/` holds the shared parts: `Protocol/` (messages, the backend contract, shared data types), `Backend/`
  (the request context, `TsBackend`), `Bindings/` (what a view's bindings reach), `Project/` (reading the
  .csproj, views and templates).
- Most of them are starting points today; their logic still lives in `ui/designer.js` and moves over when a feature
  is reworked (each file names the code it replaces).
- The text helpers of `src/axaml/` (parser, edits, generators) are shared by the features' backends and can move
  into `Common/` when touched.

## Plan

### Phase 1: the UI is its own thing (done)

- The webview lives in `ui/` (`designer.js`, `designer.css`, `toolPreviews.js`), apart from `media/` assets.
- `ui/host.js` is the only transport. In VS Code it wraps the webview API; any other shell can set
  `window.designerTransport = { send, getState, setState }` before loading it.
- The protocol lists every message in both directions, with a protocol version sent in `init`.
- The Avalonia tables that were copied into the UI (states per control, controls that can drop their look,
  item parts for ComboBox and ListBox, item tags of lists) moved to `src/axaml/designData.ts` and reach the UI
  in `init`.

### Phase 2: a component kit (started)

- `ui/components/` holds the designer's own components in TypeScript, one `.ts` and one `.css` per group.
  `core.ts` gives `h()` (an element builder), `cx()`, `icon()`, `define()` and `render()`; `index.ts` exports
  everything and also sets `window.DesignerUI` for `ui/designer.js`, which is still plain JS.
- `npm run compile` type checks `ui/` (`ui/tsconfig.json`, strict, DOM) and bundles it with esbuild
  (`scripts/build-ui.js`) into `out/ui/kit.js` and `kit.css`, plus the gallery. New UI code is TypeScript;
  `ui/designer.js` moves over piece by piece when panels are reworked.
- A component is `Name(props, ...children) -> HTMLElement`. Its definition lists its states: interaction states
  (hover, pressed, focus) are forced with an `is-<state>` class styled exactly like the pseudo-class; other states
  (disabled, checked, invalid) are props.
- Components so far: Button, IconButton, TextInput, Select, Checkbox, Switch, Segmented, Field, Section, Badge,
  Modal (a shell to put components in).
- The gallery shows every component in every state: the "Open Component Gallery" command in VS Code, or
  open `out/ui/gallery.html` in a browser after `npm run compile`. `tests/components.test.js` draws the same matrix.
- Existing panels are not migrated. New UI uses the kit; old panels move over when they are reworked.
- Next components when needed: Menu (dropdown and context), Tabs, Tooltip, Toast, ColorField, ResourcePicker.

### Phase 3: the backend boundary (done), then clean as we go

- Done: every message has typed fields; `designerProvider.ts` is only the shell; the backend is `TsBackend`,
  split by feature, vscode-free, answering with effects. `tests/backend.test.js` drives it with messages.
- Move remaining Avalonia knowledge out of `ui/designer.js` when touched (preview item lists, property words,
  default sizes).
- `selection` is sent by the UI and handled by nobody yet (the shell ignores it).

### Phase 4: the C# backend

- A C# process implements `DesignerBackend` over stdio JSON-RPC, written by the project owner: the shell gets an
  `Api` built over `vscode-jsonrpc` (a proxy that sends `<area>.<method>` with the params), so each method of `src/protocols` is one JSON-RPC request.
- Shared fixtures (an AXAML file, a message, the expected effects) run against both backends, so the C# one can
  replace the TypeScript one request by request (an RPC backend can fall back to `TsBackend` for the rest).
- The shell picks the backend; the UI does not know which one answered.
