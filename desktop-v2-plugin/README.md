# OpenEDU Desktop V2 Plugins

This directory contains independently installable plugins for the OpenEDU Desktop V2 platform.

The platform shell lives in `desktop-v2/`. The existing `desktop/` project is intentionally untouched.

## Platform-provided APIs

The `/games` route, the `🎮 遊戲` menu, and the `GamesApi` registry are built into `desktop-v2`. They are not plugins and cannot be uninstalled from this repository.

## Plugins

- `games-tictactoe`: registers `/games/tictactoe` through the platform `GamesApi`.
- `games-checkers`: registers `/games/checkers` through the platform `GamesApi`.
- `games-tilematching`: registers `/games/tilematching` through the platform `GamesApi`.

## Lifecycle

The platform persists each plugin's installed and enabled state locally. Plugins can be installed, uninstalled, enabled, and disabled from the plugin store in the platform settings menu.
