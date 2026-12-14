# Life Optimizer for iOS and Android

The native app for [Life Optimizer](../../README.md), built with [Expo](https://expo.dev) (SDK 58) and Expo Router. It talks to the same Cloudflare Worker as the web app and covers the same features: Today, habits and goals, the calendar, money, meals with cooking mode, chat, memory and AI usage. What's done and what's partial is tracked in [docs/mobile-parity.md](../../docs/mobile-parity.md).

## Run it

From the repository root:

```bash
pnpm install
cd apps/mobile
pnpm start
```

The app uses native modules that aren't in Expo Go (secure storage, the image and document pickers, SVG charts), so run it in a development build:

```bash
pnpm exec expo run:ios   # or run:android, needs Xcode or Android Studio
# or build in the cloud
npx eas-cli@latest build --profile development --platform ios
```

## Connect it to your server

The web app sits behind Cloudflare Access, and a native app has no Access browser session. It signs in with an Access **service token** instead:

1. In Cloudflare Zero Trust, go to **Access → Service auth → Service tokens** and create a token. Copy the client ID and secret.
2. In the Access application that protects your app's domain, add a policy with the action **Service Auth** that includes that token.
3. In the app, open **More → Settings** and enter the server address (for example `https://life.example.com`), the client ID and the client secret, then tap **Save and test**.

The token is stored in the device keychain with `expo-secure-store` and sent on every request as `CF-Access-Client-Id` and `CF-Access-Client-Secret`.

## How it's put together

```
src/
  app/          Expo Router routes: one folder per tab (today, calendar, money, meals, more)
  components/   Feature components (habits, goals, events, money, meals, chat)
  lib/          API client, config, dates, formatting, hooks
  ui/           The design kit: text, cards, buttons, sheets, charts, theme
```

- **Shared types.** Screens import the API's types from the workspace package `@life-optimizer/shared` (`packages/shared`), which the Worker uses too, so a type change in the Worker shows up here as a type error. Expo's Metro config picks up the pnpm workspace on its own.
- **API.** `src/lib/api.ts` mirrors the web app's API client, with uploads sent as `FormData`.
- **Chat.** Streams over the agent's HTTP endpoint with the AI SDK and `expo/fetch`. `src/polyfills.ts` adds what the AI SDK needs on React Native.
- **Theme.** Light and dark colors are converted from the web app's design tokens and follow the system setting.

## Checks

```bash
pnpm typecheck
pnpm lint
```

## Release

Build and submit with [EAS](https://docs.expo.dev/eas/): `npx eas-cli@latest build` and `npx eas-cli@latest submit`. The bundle identifier and Android package are `com.novojitsaha.lifeoptimizer` in `app.json`; change them if you fork the project.
