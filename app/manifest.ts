import type { MetadataRoute } from 'next';
import { appLook } from '../lib/app-look.mjs';

// #453: a browser tab and an installed app show the gtmworks mark. The manifest names the app, with gtmworks's colour
// and icons (lib/app-look.mjs), so an install from Brave, Chrome or a phone stands as gtmworks.
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'gtmworks', short_name: 'gtmworks', start_url: '/', ...appLook };
}
