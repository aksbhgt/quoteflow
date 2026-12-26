import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

const swRegisterScript = `
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && ${JSON.stringify(process.env.NODE_ENV === 'production')}) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {
      // Service worker registration failure should not block app use.
    });
  });
}
`;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />

        <meta name="application-name" content="QuoteFlow" />
        <meta name="theme-color" content="#004B40" />
        <meta name="description" content="QuoteFlow — quotations, clients, and invoice drafts." />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="QuoteFlow" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="format-detection" content="telephone=no" />

        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="canonical" href="https://www.quotefloww.tech/" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />

        <meta property="og:site_name" content="QuoteFlow" />
        <meta property="og:title" content="QuoteFlow — Quotations, clients, and GST-ready invoice drafts" />
        <meta property="og:description" content="Create professional quotations, manage clients, and prepare GST-ready invoice drafts with a clean business workflow." />
        <meta property="og:image" content="https://www.quotefloww.tech/og-image.png" />
        <meta property="og:image:secure_url" content="https://www.quotefloww.tech/og-image.png" />
        <meta property="og:image:type" content="image/png" />
        <meta property="og:image:width" content="2688" />
        <meta property="og:image:height" content="1512" />
        <meta property="og:image:alt" content="QuoteFlow — professional quotations and GST-ready invoice drafts" />
        <meta property="og:url" content="https://www.quotefloww.tech/" />
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="en_IN" />

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="QuoteFlow — Quotations, clients, and GST-ready invoice drafts" />
        <meta name="twitter:description" content="Create professional quotations, manage clients, and prepare GST-ready invoice drafts with a clean business workflow." />
        <meta name="twitter:image" content="https://www.quotefloww.tech/og-image.png" />
        <meta name="twitter:image:alt" content="QuoteFlow — professional quotations and GST-ready invoice drafts" />

        {/*
          Disable body scrolling on web. This makes ScrollView components work closer to how they do on native.
          However, body scrolling is often nice to have for mobile web. If you want to enable it, remove this line.
        */}
        <ScrollViewStyleReset />

        <script dangerouslySetInnerHTML={{ __html: swRegisterScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
