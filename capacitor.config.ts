import type { CapacitorConfig } from "@capacitor/cli"

/**
 * Native App Target bridge for nano-sandbox / NHSE.
 *
 * Web Target remains the static `out/` export (GitHub Pages / Render).
 * This configuration enables Capacitor packaging of the same static assets
 * into iOS / Android (and desktop via community plugins or Electron bridge)
 * with full feature parity: IndexedDB BINARY_STORES, hybrid routing,
 * live modules, remote engine client, NASE surface, and self-tests.
 *
 * Usage (after `pnpm install` + Capacitor CLI):
 *   pnpm build
 *   npx cap sync
 *   npx cap open ios | android
 *
 * Platform-specific optimizations (safe-area, status-bar, persistence)
 * are already present in the web shell (env(safe-area-inset-*), viewportFit).
 * No logic changes required in immutable cores.
 */
const config: CapacitorConfig = {
  appId: "com.nano.sandbox",
  appName: "Ultimate Fix-It / NanoHabitat",
  webDir: "out",
  server: {
    // For live-reload during native development only; production uses bundled assets.
    androidScheme: "https",
  },
  plugins: {
    // Ensure persistent storage request surfaces on first launch where supported.
    // Actual navigator.storage.persist() remains a progressive enhancement in the engine.
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
  },
  android: {
    allowMixedContent: false,
  },
}

export default config
