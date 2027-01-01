import { deviceCookie } from './device-screens.mjs';

/** Whether the person turned the Device app on, on this device (Settings › Your account, #5783). */
export const deviceAppOn=()=>document.cookie.split('; ').includes(`${deviceCookie}=on`);
