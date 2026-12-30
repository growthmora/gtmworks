import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Painter } from './painter';
import type { BoardMap, View } from './store';

/** The board this page has open. */
export const MapContext = createContext<BoardMap | null>(null);
export function useBoardMap(): BoardMap { const map = useContext(MapContext); if (!map) throw new Error('no whiteboard is open here'); return map; }
/** Where it is open: the Company, its address, and who has it open. */
export type Place = { company: string, slug: string, person: string };
export const PlaceContext = createContext<Place | null>(null);
export function useBoard(): Place { const place = useContext(PlaceContext); if (!place) throw new Error('no whiteboard is open here'); return place; }
/** What moves the nodes and the lines of it. */
export const PainterContext = createContext<Painter | null>(null);
/** What a part of the page draws of the board: it is drawn again only when that changes, so `pick` answers with a value or one kept object. */
export function useMap<T>(pick: (view: View) => T): T { const map = useBoardMap(); return useSyncExternalStore(map.subscribe, () => pick(map.get()), () => pick(map.get())); }
