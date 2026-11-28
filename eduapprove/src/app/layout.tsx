import type { Metadata } from 'next';
import './globals.css';
import { EduApproveProvider } from '@/context/EduApproveContext';

export const metadata: Metadata = {
  title: 'EduApprove — Электрондук документ жүгүртүү жана бекитүү платформасы',
  description:
    'Кыргызстандын жалпы билим берүү мектептери үчүн заманбап электрондук документ жүгүртүү, бекитүү жана QR текшерүү системасы.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ky" suppressHydrationWarning>
      <body className="font-sans">
        <EduApproveProvider>{children}</EduApproveProvider>
      </body>
    </html>
  );
}
