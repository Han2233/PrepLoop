import type { Metadata } from 'next';
import { THEME_STORAGE_KEY } from '@/components/common/theme-toggle';
import './globals.css';

export const metadata: Metadata = {
  title: 'PrepLoop 面试练习室',
  description: '面试前学习、模拟面试、录音复盘与针对性补强',
};

const themeInitScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch{}`;

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="zh-CN" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
