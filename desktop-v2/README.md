# OpenEDU Desktop V2

Plugin-based desktop prototype. The existing `desktop/` project is intentionally untouched.

## Scope

- Core shell only
- Plugins installed on demand
- Subscription entitlements decide which plugins are visible and downloadable

## Status

Minimal platform shell is implemented:

- Home page with plugin slots
- Demo login / logout
- Preferences modal
- Theme switching
- Top menu with language and account menus

All feature pages belong in `desktop-v2-plugin/`. No plugin loader or subscription downloader is implemented yet.
