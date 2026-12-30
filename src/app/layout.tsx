import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Inter, JetBrains_Mono, Poppins } from "next/font/google";
import { SiteBackground } from "@/components/SiteBackground";
import { Suspense } from "react";
import { MobileTabBar, MobileTabBarStatic } from "@/components/SiteHeader/MobileTabBar";
import { Sidebar, SiteHeader } from "@/components/SiteHeader/SiteHeader";
import { MotionRoot } from "@/components/ui/motion";
import { Toaster } from "@/components/ui/toast";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

// next/font downloads these once at build time and serves them from this app,
// so the running app needs no font CDN (works offline after `npm run build`).
const heading = Poppins({ variable: "--font-heading", subsets: ["latin"], weight: ["500", "600", "700"] });
const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "SignBridge – Bridging Communication Together", template: "%s · SignBridge" },
  description: "Two-way sign language communication and practice: sign to text, text and speech to sign, with AI help for any word.",
  appleWebApp: { capable: true, title: "SignBridge", statusBarStyle: "black-translucent" },
  icons: { icon: "/favicon.ico", apple: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // content can extend under notches; the tab bar pads itself with safe-area insets
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7ff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0d26" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${heading.variable} ${body.variable} ${code.variable} h-full`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <MotionRoot>
        <SiteBackground />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2.5 focus:font-semibold focus:text-on-primary"
        >
          Skip to content
        </a>
        <div className="flex min-h-dvh">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
        <SiteHeader />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 outline-none sm:px-8 sm:pt-10 lg:pb-20">
          {children}
        </main>
        <footer className="border-t border-line pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-2 px-5 py-6 text-sm text-ink-3 sm:px-8">
            <p>SignBridge is an academic prototype with a small, curated vocabulary. It is not a certified interpreter.</p>
            <nav aria-label="Footer" className="flex gap-5">
              <Link href="/evaluation" className="font-medium text-ink-2 hover:text-primary">
                Evaluation
              </Link>
              <Link href="/about" className="font-medium text-ink-2 hover:text-primary">
                Privacy &amp; limitations
              </Link>
            </nav>
          </div>
        </footer>
        </div>
        </div>
        <Suspense fallback={<MobileTabBarStatic />}>
          <MobileTabBar />
        </Suspense>
        <Toaster />
        </MotionRoot>
      </body>
    </html>
  );
}
