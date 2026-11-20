import type { Metadata } from 'next';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/components/auth/AuthProvider";

export const metadata: Metadata = {
  title: 'HealthMatch Direct',
  description: 'Intelligently matching users with appropriate medical specialists.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=PT+Sans:ital,wght@0,400;0,700;1,400;1,700&display=swap" rel="stylesheet" />
      </head>
      <body className="font-body antialiased w-full max-w-none">
        <AuthProvider>
          <div className="w-full max-w-none min-h-screen">{children}</div>
        </AuthProvider>
        <Toaster />
      </body>
    </html>
  );
}
