import type { Metadata, Viewport } from 'next'
import './globals.css'
import { VoltcoreTelemetry } from './voltcore-telemetry'

const FONT_UI_STACK =
  'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, "Helvetica Neue", Arial, sans-serif'
const FONT_CODE_STACK =
  'ui-monospace, "SF Mono", "SFMono-Regular", "Cascadia Code", "Fira Code", "IBM Plex Mono", Menlo, Consolas, monospace'

export const metadata: Metadata = {
  title: 'VoltAegis',
  description:
    'On-device multi-modal diagnostic engine: content-addressed store, working-set governor, live module runtime, 25 validation engines, NanoAegis security core, and a 60-case verification suite.',
  applicationName: 'VoltAegis',
  appleWebApp: {
    capable: true,
    title: 'VoltAegis',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false },
  manifest: '/nano-sandbox/manifest.webmanifest',
  icons: {
    icon: [{ url: '/nano-sandbox/icon.svg', type: 'image/svg+xml' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0B0F14',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className="bg-background"
      style={{ ['--font-ui' as string]: FONT_UI_STACK, ['--font-code' as string]: FONT_CODE_STACK }}
    >
      <body className="antialiased"><VoltcoreTelemetry />{children}</body>
    </html>
  )
}
