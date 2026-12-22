import type { Metadata } from 'next';
import ReactQueryProvider from './_utils/ReactQueryProvider';
import './globals.css';
// import HeadMenu from '@app/_components/headmenu';
// import MswProvider from '@mocks/MswProvider';
// import { ThemeProvider } from 'next-themes';

export const metadata: Metadata = {
  title: 'image-market'
};

type Props = {
  children: React.ReactNode;
  header: React.ReactNode;
  modal: React.ReactNode;
};

export default function RootLayout({ children, header, modal }: Props) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- Register the masonry layout before the initially hidden SSR cards are parsed. */}
        <script src="/early_masonry.js" />
      </head>
      <body className="h-full bg-slate-100/80" suppressHydrationWarning>
        {/* <ThemeProvider attribute="class" defaultTheme="system" enableSystem> */}
        {/* <MswProvider> */}
        <ReactQueryProvider>
          {header}
          {/* <HeadMenu /> */}
          {children}
          {modal}
        </ReactQueryProvider>
        {/* </MswProvider> */}
        {/* </ThemeProvider> */}
      </body>
    </html>
  );
}
