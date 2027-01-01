import type { ReactNode } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import type * as listed from '@/lib/device-screens/areas.mjs';
import * as areas from './screens/areas';

/** What a screen is drawn from: the parts of its address by name (lib/device-screens.mjs), its read's `data`, whose pieces may be on their way
 * (device/reads.ts), and `around`, the read of what stands around it, for a screen that has one. */
export type Given={slug:string,params:Record<string,string>,person:string,data:unknown,around?:unknown};
type Draw=(given:Given)=>ReactNode;
/** What draws the screens of an area: each its file in lib/device-screens/ lists, and no other. */
export type Draws<Area extends keyof typeof listed>=Record<keyof typeof listed[Area],Draw>;

const drawn:{[Area in keyof typeof listed]:Draws<Area>}=areas;
/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. Each is in
 * its area's file in device/screens/, so two tickets on different areas never edit one file (#5865). */
export const screens:Record<MovedScreen,Draw>=Object.assign({},...Object.values(drawn));
