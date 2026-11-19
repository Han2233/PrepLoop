import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PrepLoop 面试练习室',
  description: '面试前学习、模拟面试、录音复盘与针对性补强',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
