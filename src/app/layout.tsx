import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { SplashScreen } from "@/components/SplashScreen";
import { SPLASH_HEAD_SCRIPT } from "@/lib/splash";
import { appleStartupImages } from "@/lib/splashDevices";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FlowState",
  description: "Focus & Goal-Oriented Task Manager",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FlowState",
    // Launch images iOS shows while the home-screen app starts (matches the intro's first frame).
    startupImage: appleStartupImages,
  },
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the head script below may add data-splash="off" before React loads.
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full overflow-hidden antialiased`}>
      <head>
        {/* Decides before the first paint whether the launch intro plays (once per app launch). */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_HEAD_SCRIPT }} />
        {/* Next.js only emits "mobile-web-app-capable"; iOS still needs the Apple tag to run full-screen
            under a translucent status bar instead of inside a letterboxed web view. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="mask-icon" href="/icon-192.png" color="#121212" />
      </head>
      <body className="h-full overflow-hidden flex flex-col bg-[#0a0a0a]">
        <SplashScreen />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}