import { afterAll, beforeAll, expect, test } from 'vitest';
import '@/addons/plan-board/public/map.css';

// The Plan board's map with no map service: its tiles fail to load, which drew a grid of broken pictures and said nothing.
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const board = document.createElement('div');
board.id = 'board';
beforeAll(() => { board.dataset.map = JSON.stringify({ street: { tiles: 'data:image/png;base64,bm90LWEtcGljdHVyZQ==', attribution: 'Tiles', maxZoom: 19 } }); document.body.append(board); });
afterAll(() => { board.remove(); document.body.innerHTML = ''; });

test('a map whose tiles cannot be loaded says so and draws no broken picture; once one loads it says nothing', async () => {
 const { layers, tileMap } = await import('@/addons/plan-board/public/page/map-tiles.js');
 const map = tileMap({ label: 'Map of the board' });
 map.element.style.cssText = 'width: 600px; height: 400px';
 document.body.append(map.element);
 map.show([]);
 const note = () => map.element.querySelector('.map-note') as HTMLElement;
 await expect.poll(() => note()?.hidden).toBe(false);
 expect(note().textContent).toBe('mapNoTiles');
 expect(note().getAttribute('role')).toBe('status');
 const tiles = [...map.element.querySelectorAll('img')] as HTMLElement[];
 expect(tiles.length).toBeGreaterThan(0);
 await expect.poll(() => tiles.filter(tile => getComputedStyle(tile).visibility !== 'hidden')).toHaveLength(0);
 // The service answers again: the tiles of the next zoom load, and the words go.
 layers!.street.tiles = pixel;
 map.zoom(1);
 await expect.poll(() => note().hidden).toBe(true);
});
