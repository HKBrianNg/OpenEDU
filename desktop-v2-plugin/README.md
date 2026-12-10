# OpenEDU Desktop V2 Plugins

This directory contains independently installable plugins for the OpenEDU Desktop V2 platform.

The platform shell lives in `desktop-v2/`. The existing `desktop/` project is intentionally untouched.

## Platform-provided APIs

The `/games` route, the `🎮 遊戲` menu, and the `GamesApi` registry are built into `desktop-v2`. They are not plugins and cannot be uninstalled from this repository.

## Plugins

- `games-tictactoe`: registers `/games/tictactoe` through the platform `GamesApi`.
- `games-checkers`: registers `/games/checkers` through the platform `GamesApi`.
- `games-tilematching`: registers `/games/tilematching` through the platform `GamesApi`.
- `games-jungle`: registers `/games/jungle` through the platform `GamesApi`.
- `games-xiangqi`: registers `/games/xiangqi` through the platform `GamesApi`.

## Registry

The platform fetches a remote manifest and downloads the `bundle` URL when the user installs a plugin. The downloaded ESM text is persisted in IndexedDB and executed from that local copy; root-relative and relative imports are rewritten against the bundle URL. In development, `desktop-v2/vite.config.ts` generates this manifest from the plugin directories and serves the source entries as bundle URLs.

Production registries should serve prebuilt ESM bundles, for example:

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

## Internationalization

Every plugin provides `zh-CN`, `zh-TW`, and `en` message tables through `shared/pluginI18n.ts`. The platform passes its current `locale` in `PluginContext`; `createPluginTranslator(ctx)` resolves platform keys first, then the active locale, then `zh-CN`, then an explicit fallback. Switching the platform language reloads plugins so route titles, game cards, and in-game text all update together.

## Lifecycle

The platform persists each plugin's installed and enabled state locally. Plugins can be installed, uninstalled, enabled, and disabled from the plugin store in the platform settings menu. Only installed plugins have their bundles downloaded and loaded.

Uninstall truly removes the plugin: the IndexedDB bundle record, state entry, in-memory module cache, object URL, and Cache Storage entries are cleared. Reinstalling generates a new install token so the bundle is fetched again instead of reusing the old module.
