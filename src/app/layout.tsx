import React from 'react';
import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
    title: 'ORBITAL LINES',
    description: '惑星の重力で加速し、太陽系の外を目指す3Dスイングバイ・アクション。',
};

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    // Lets the interface reach into the rounded corners; the CSS keeps controls inside the safe area
    viewportFit: 'cover',
    themeColor: '#050608',
};

const Layout = ({ children }: { children: React.ReactNode }) => (
    <html lang="ja">
        <body>{children}</body>
    </html>
);

export default Layout;
