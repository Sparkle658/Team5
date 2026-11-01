This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Preserve the current `index.js → App.js → src/motion-monitor.js` entry and navigation for visual/token work. Do not activate unused Router pages or replace tab icons as part of a design change.
- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Team workflow

- Keep Expo / React Native as the runtime; do not migrate this app to Vite.
- Use npm. Branches follow `feat/<task>`, `fix/<task>`, `refactor/<task>`, or `chore/<task>`.
- One Jira backlog task per PR, squash merge by default, and approval from at least one teammate.
- User instructions about not running checks take precedence over the default lint/typecheck workflow above. Do not report checks as passed unless they were actually run.

## Design system

- Read [DESIGN.md](../DESIGN.md) before changing UI. Its YAML is the token source of truth; keep the existing layout, icons, typography sizes, geometry and interactions during color work.
- Import semantic roles from `src/theme`, including in existing JavaScript. General UI uses navy/blue/white; pain, body selection, chart series and change indicators use independent `theme.data` roles.
- Never replace data colors through a general palette substitution. Error/warning roles remain separate from pain even when their values match.
- Do not add literal HEX/RGB/HSL/named colors to app source. `transparent` and SVG `none` are allowed. Add a documented token with purpose and affected components instead.
- Edit DESIGN.md, then run `npm run design:generate` to update `src/theme/tokens.generated.ts`. Never hand-edit the generated file. Commit the document and generated output together.
- `npm run design:lint` checks the document; `npm run design:check` checks drift and literal colors without writing. These do not replace device/accessibility checks.
- During this task, token generation is authorized, but lint/typecheck/tests/builds/simulators are left to the user. Report unexecuted checks as unexecuted.
- The npm-only design tooling is a development dependency, with no native module or runtime Markdown parser. Preserve package-lock.json changes already present.
