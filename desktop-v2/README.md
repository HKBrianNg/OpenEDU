# OpenEDU Desktop V2

Plugin-based desktop prototype. The existing `desktop/` project is intentionally untouched.

## Scope

- Core shell only
- Platform core routes and menus are always available
- Plugins are loaded on demand after subscription and install
- Subscription entitlements decide which plugins can be installed

## Plugin registry

The platform runtime fetches `/plugins/manifest.json` by default. Set `VITE_PLUGIN_REGISTRY_URL` to point at a remote registry/CDN.

```json
{
  "version": 1,
  "plugins": [
    {
      "id": "games-tictactoe",
      "name": "TicTacToe",
      "version": "0.1.0",
      "entitlement": "games",
      "bundle": "https://cdn.example.com/plugins/games-tictactoe/0.1.0/index.js"
    }
  ]
}
```

The loader only fetches the manifest at startup. Installing an entitled plugin downloads its bundle text, saves it in IndexedDB (`openedu-v2-plugin-bundles` / `bundles`), and executes the saved copy through a Blob URL. Root-relative and relative module specifiers inside the bundle are rewritten against the bundle URL so the local copy can resolve its chunks.

In development, `vite.config.ts` serves a local registry at `/plugins/manifest.json` and exposes plugin source files as `/@fs/...` bundle URLs so the runtime flow can be tested without a production build. Production registries should serve ESM bundles whose imports are resolvable from the bundle URL.

## Status

Implemented:

- Nine core module routes and TopMenu entries
- Games core route and `GamesApi`
- Plugin store in the settings menu
- Local demo subscriptions
- Remote manifest loading and local bundle execution
- True install: downloads and persists the bundle in IndexedDB, with live download progress in the plugin store
- Unified plugin i18n: `zh-CN` / `zh-TW` / `en` message tables, platform locale passed through `PluginContext`, plugins reload on language change
- True uninstall: removes the persisted bundle, state entry, in-memory module cache, and Cache Storage entries
- Reinstall forces a fresh bundle download with a new install token

Still pending:

- Real subscription/payment backend
- Production plugin bundle build and hosting
- Bundle integrity/signature verification and version updates
