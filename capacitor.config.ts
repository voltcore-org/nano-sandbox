import type { CapacitorConfig } from "@capacitor/cli"

/**
 * Native App Target bridge for VoltAegis / NHSE.
 *
 * Web Target remains the static `out/` export (GitHub Pages).
 * Native: Capacitor packages the same `out/` assets for iOS / Android.
 *
 *   pnpm native:prepare
 *   pnpm native:ios | native:android
 *
 * Live reload: npx cap run ios --livereload --external
 * (requires the same LAN as the device; Stripe/Supabase keys optional).
 */
const config: CapacitorConfig = {
  appId: "com.nano.sandbox",
  appName: "VoltAegis",
  webDir: "out",
  server: {
    androidScheme: "https",
  },
  plugins: {},
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
  },
  android: {
    allowMixedContent: false,
  },
}

export default config
