import type { Metadata } from 'next';
import Link from 'next/link';
import { FileCheck2 } from 'lucide-react';
import { HeaderSettingsButton } from '../components/HeaderSettingsButton';
import './globals.css';

export const metadata: Metadata = {
  title: 'Docproof — Document Extraction & Human Review',
  description: 'LLM-based PDF extraction with verbatim evidence verification and review carry-over.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
            <Link href="/" className="flex items-center gap-2.5 text-slate-900">
              <FileCheck2 className="h-6 w-6 text-indigo-600" />
              <span className="text-lg font-semibold tracking-tight">Docproof</span>
            </Link>
            <div className="flex items-center gap-4">
              <span className="hidden text-xs font-medium text-slate-500 sm:inline">
                Evidence-Verified Extraction Workbench
              </span>
              <HeaderSettingsButton />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-6 py-6">{children}</main>
      </body>
    </html>
  );
}
