# Desktop application

## Technologies

- Tauri 2 with Rust, or Electron with TypeScript; a React or Svelte interface
  built with Vite.
- Signed installers and signed updates for each system.

## Architecture

- The interface asks, the native side does. They talk through a short list of
  typed commands.

## Rules

- The interface has no access to files or to the shell: only to those commands,
  which check every argument.
- Electron: context isolation and sandbox on, Node integration off.
- Files of the person are written safely: to a temporary one, then renamed.
- Shortcuts, menus and folders follow each system.

## Done when

- Installed, updated and removed on each system it supports, with no leftovers.
