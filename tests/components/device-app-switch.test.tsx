import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { DeviceAppSwitch } from '@/app/settings-account-parts';
import '@/app/tokens.css';
import '@/app/shell.css';

// The Device app's switch in Settings › Your account (#5783), for a person who has it on: turning it off stays on the page and
// leaves this browser as one that never pressed it. Turning it on opens the app, which tests/device-app.spec.ts proves.
const clear = () => { document.cookie = 'gw-device-app=; path=/; max-age=0'; };
afterEach(clear);
test('the switch is off on a browser that never pressed it, on where the app is on, and turned off keeps nothing', async () => {
 clear();
 const device = page.getByRole('switch', { name: 'Device app' });
 const first = await render(<div className="gw"><DeviceAppSwitch slug="saltmarsh"/></div>);
 await expect.element(device).toHaveAttribute('aria-checked', 'false');
 expect(document.cookie).not.toContain('gw-device-app');
 await first.unmount();
 document.cookie = 'gw-device-app=on; path=/';
 await render(<div className="gw"><DeviceAppSwitch slug="saltmarsh"/></div>);
 await expect.element(device).toHaveAttribute('aria-checked', 'true');
 await expect.element(device).toHaveAccessibleDescription(/^Opens screens from files this browser keeps/);
 const at = location.href;
 await device.click();
 await expect.element(device).toHaveAttribute('aria-checked', 'false');
 expect(document.cookie).not.toContain('gw-device-app');
 expect(location.href).toBe(at);
});
