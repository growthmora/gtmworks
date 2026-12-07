// #453: how gtmworks stands when installed, its colours and the icons drawn from brand/mark.svg, shared by every web
// app it is installed as: gtmworks itself (app/manifest.ts) and a Company's Plan board (#1397,
// app/api/plan-board/manifest/route.ts).
export const appLook = {
  display: /** @type {const} */ ('standalone'),
  theme_color: '#1C1C1C',
  background_color: '#FCFCFC',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    // Android and Chrome crop an installed icon to their own shape, so this one keeps the mark inside the central
    // 80% safe zone on a full-bleed background.
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: /** @type {const} */ ('maskable') },
  ],
};
