import type { Page } from '@playwright/test';
import { readDesign } from '../lib/design-parts.mjs';

// The components DESIGN.md names (the shared file and each screen's part, lib/design-parts.mjs), read from the drawn page (#808): each component's front-matter values, resolved for a
// theme and a language, against the computed styles of the element that draws it. Nothing is compared as a picture.

type Design = Record<string, Record<string, unknown>>;
type Typography = { fontFamily: string, fontSize?: string, fontWeight?: string | number, lineHeight?: string | number, letterSpacing?: string };
export type Theme = 'light' | 'dark';
export type Language = 'en' | 'ar';
// A component's values as CSS: background, text colour, radius, padding, height, width, shadow and the font.
export type Expected = Partial<Record<'backgroundColor' | 'color' | 'borderRadius' | 'padding' | 'height' | 'width' | 'boxShadow' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing', string>>;

export const design = readDesign('.') as Design;

/** One front-matter reference ({section.name}) or literal, as its value in a theme; a dark value is the name with -dark. */
const resolve = (value: unknown, theme: Theme): string => String(value).replace(/\{(\w+)\.([\w-]+)\}/g, (_, section: string, name: string) => {
  const found = theme === 'dark' && design[section]?.[`${name}-dark`] !== undefined ? design[section][`${name}-dark`] : design[section]?.[name];
  if (found === undefined) throw new Error(`DESIGN.md has no ${section}.${name}`);
  return resolve(found, theme);
});

/**
 * A component's values in a theme and a language. In Arabic the English sans stack is Vazirmatn's
 * (`var(--font-arabic), sans-serif`, DESIGN.md Typography); the reference's own face is the same in both.
 */
export function expected(name: string, theme: Theme, language: Language): Expected {
  const component = design.components?.[name] as Record<string, unknown> | undefined;
  if (!component) throw new Error(`DESIGN.md names no component ${name}`);
  const values: Expected = {};
  for (const [property, value] of Object.entries(component)) {
    if (property === 'typography') {
      const key = String(value).match(/^\{typography\.([\w-]+)\}$/)?.[1];
      const type = key ? design.typography?.[key] as Typography | undefined : undefined;
      if (!type) throw new Error(`components.${name}.typography names no typography: ${value}`);
      const family = String(type.fontFamily);
      values.fontFamily = language === 'ar' && family === (design.typography.body as Typography | undefined)?.fontFamily ? 'var(--font-arabic), sans-serif' : family;
      if (type.fontSize !== undefined) values.fontSize = String(type.fontSize);
      if (type.fontWeight !== undefined) values.fontWeight = String(type.fontWeight);
      if (type.lineHeight !== undefined) values.lineHeight = String(type.lineHeight);
      if (type.letterSpacing !== undefined) values.letterSpacing = String(type.letterSpacing);
      continue;
    }
    const css = ({ backgroundColor: 'backgroundColor', textColor: 'color', rounded: 'borderRadius', padding: 'padding', height: 'height', shadow: 'boxShadow' } as const)[property as 'backgroundColor'];
    if (property === 'size') { values.width = values.height = resolve(value, theme); continue; }
    if (!css) throw new Error(`components.${name}.${property} is no property the component check reads`);
    values[css] = resolve(value, theme);
  }
  return values;
}

/**
 * Every way the first visible element a selector finds differs from a component's values, one sentence each naming the
 * component and the property. Each value is set on a hidden probe beside the element, so a token or a font stack
 * resolves where the element sits, and the two computed values are compared; colours are compared as painted pixels.
 */
export async function differences(page: Page, component: string, selector: string, values: Expected): Promise<string[]> {
  return page.evaluate(([component, selector, values]) => {
    const element = [...document.querySelectorAll<HTMLElement>(selector)].find(found => found.getClientRects().length);
    if (!element) return [`${component}: nothing on the page draws ${selector}`];
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;border:0 solid transparent;';
    (element.parentElement ?? document.body).append(probe);
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const pixel = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = '#000'; canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const drawn = getComputedStyle(element);
    const problems: string[] = [];
    const say = (property: string, want: string, got: string) => problems.push(`${component} (${selector}) ${property}: DESIGN.md says ${want}, the page draws ${got}`);
    try {
      // An em or unitless line height and letter spacing resolve against the element's own size when the type names none.
      probe.style.fontSize = values.fontSize ?? drawn.fontSize;
      for (const [property, value] of Object.entries(values) as [string, string][]) {
        if (property === 'height' || property === 'width') {
          probe.style[property] = value;
          const size = element.getBoundingClientRect()[property], want = parseFloat(getComputedStyle(probe)[property]);
          if (Math.abs(size - want) > 0.5) say(property, `${value} (${want}px)`, `${size}px`);
          continue;
        }
        (probe.style as unknown as Record<string, string>)[property] = value;
        const want = getComputedStyle(probe);
        if (property === 'backgroundColor' || property === 'color') {
          const [a, b] = [pixel(want[property]), pixel(drawn[property])];
          if (a.some((channel, index) => Math.abs(channel - b[index]) > 1)) say(property, `${value} (${want[property]})`, drawn[property]);
        } else if (property === 'borderRadius' || property === 'padding') {
          const sides = property === 'padding' ? ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const : ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'] as const;
          const [a, b] = [sides.map(side => want[side]).join(' '), sides.map(side => drawn[side]).join(' ')];
          if (a !== b) say(property, `${value} (${a})`, b);
        } else {
          const key = property as 'boxShadow';
          if (want[key] !== drawn[key]) say(property, `${value} (${want[key]})`, drawn[key]);
        }
      }
    } finally { probe.remove(); }
    return problems;
  }, [component, selector, values] as const);
}

// Where each component DESIGN.md names is drawn, on the seed at 1440 wide: the page, the element that draws it and, for
// a component whose text is a child (a stat's figure), the element that draws its type. A -hover component is its
// component's element under the pointer; open makes a dialog appear.
export type Placement = { path: string, selector: string, text?: string, hover?: boolean, open?: (page: Page) => Promise<void> };
const board = '/c/rs-learning/work/kanban';
// The Plan board's Trello look (#2351): its screen, seeded by tests/design-components.spec.ts, read through the gate as a
// signed-in Member. The Add-on's own page is opened whole so the board is measured at its own 1440-wide viewport.
const planBoard = '/c/rs-learning/plan/addon/b/70000000-0000-4000-8000-000000002351';
const planBoardHome = '/c/rs-learning/plan/addon/';
// The workspace's Table and Calendar (#2360): its own page, not a board's.
const planBoardWorkspace = '/c/rs-learning/plan/addon/views';
// The open card (#2355), on the seed's first Plan card, at its own address.
const planCard = '/c/rs-learning/plan/addon/c/72000000-0000-4000-8000-000000002351';
/** The open card's Add menu (#2356), opened from the action row's Add before its popover and head are read. */
async function openCardAdd(page: Page) { await page.locator('.card-actrow [data-focus="add-action"]').click(); await page.locator('.card-back .popover').waitFor({ state: 'visible' }); }
/** The open card's actions menu (#2357), opened from the band's ⋯ before its popover and a row are read. */
async function openCardActions(page: Page) { await page.locator('.card-tools [data-focus="actions"]').click(); await page.locator('.card-menu-popover').waitFor({ state: 'visible' }); }
/** The board menu (#2354): opened from the board's ⋯ before its popover, header and rows are read. */
async function openBoardMenu(page: Page) { await page.locator('#board-menu-button').click(); await page.locator('#board-menu').waitFor({ state: 'visible' }); }
// The account pages (#2362) are the Add-on's own, signed in as the same Member.
const planBoardAccount = '/c/rs-learning/plan/addon/settings';
// The boards' views (#2358) have a board of their own, so the view a placement opens is saved there and never changes
// the board the components above are measured on.
const planBoardViews = '/c/rs-learning/plan/addon/b/70000000-0000-4000-8000-000000002358';
export const placements: Record<string, Placement> = {
  // The old Members page left for Settings › Members (#1351): the skills hub's Search is the same plain button, behind
  // Add a skill since #2039.
  button: { path: '/c/rs-learning/skills?add=1', selector: 'main #skill-hub form[role="search"] button.button' },
  'button-hover': { path: '/c/rs-learning/skills?add=1', selector: 'main #skill-hub form[role="search"] button.button', hover: true },
  // The board's toolbar opens New task (#836, #2155).
  'button-toolbar-primary': { path: board, selector: 'main .bt-new' },
  // The Projects page's input left with the page (#1034), and the old Members page's with it (#1351): the skills hub's
  // search field is a plain input of the design system.
  input: { path: '/c/rs-learning/skills?add=1', selector: 'main #skill-hub-q' },
  // The old sections that drew an empty panel are gone (#1335): Home's Recent cards is the same neutral panel.
  panel: { path: '/c/rs-learning/home', selector: 'main .home-recent .panel' },
  'board-card': { path: board, selector: 'main .kcard' },
  'nav-item': { path: '/c/rs-learning/home', selector: '.sb-item:not([aria-current])' },
  'nav-item-hover': { path: '/c/rs-learning/home', selector: '.sb-item:not([aria-current])', hover: true },
  'nav-group-label': { path: '/c/rs-learning/home', selector: '.sb-label' },
  'column-title': { path: board, selector: 'main .col:not(:has(.dot--waiting)) .col__name' },
  stat: { path: '/c/rs-learning/home', selector: 'main .stat', text: 'main .stat strong:not(.unavailable)' },
  // New card opens at its own address (#836); the New channel dialog it was placed on left with Channels (#922).
  dialog: { path: '/c/rs-learning/work/new', selector: '.gw.modal.nc-dlg[open]' },
  // The Plan board (#2351): its top bar, board header, list, card front, an expanded label, a badge, Add a card and the
  // floating bottom bar.
  'plan-board-topbar': { path: planBoard, selector: '.top-bar' },
  'plan-board-header': { path: planBoard, selector: '.board-head' },
  'plan-board-list': { path: planBoard, selector: '.list:not(.collapsed)' },
  'plan-board-card': { path: planBoard, selector: '.card' },
  'plan-board-label': { path: planBoard, selector: '.front-labels.named .chip', open: async page => {
    await page.locator('.card').first().waitFor({ state: 'attached' });
    if (await page.locator('.front-labels.named').count() === 0) await page.keyboard.press(';');
    await page.locator('.front-labels.named').first().waitFor({ state: 'attached' });
  } },
  'plan-board-badge': { path: planBoard, selector: '.card .checklist-badge' },
  'plan-board-add-card': { path: planBoard, selector: '.add-card' },
  'plan-board-bottom-bar': { path: planBoard, selector: '.split-bar' },
  // The boards home and the workspace Table and Calendar (#2360): the left navigation's item, a board's tile, Create new
  // board's tile and the popover it opens, a section's title, the table's head and a calendar card.
  'plan-board-home-nav-item': { path: planBoardHome, selector: '.hm-nav a:not([aria-current])' },
  'plan-board-home-tile': { path: planBoardHome, selector: '.btile' },
  'plan-board-home-create-tile': { path: planBoardHome, selector: '.btile-create' },
  'plan-board-home-section-title': { path: planBoardHome, selector: '.hm-sec-h h3' },
  'plan-board-create-popover': { path: planBoardHome, selector: '.create-pop', open: async page => {
    await page.locator('#create-board-button').evaluate(button => (button as HTMLElement).click());
    await page.locator('.create-pop').waitFor({ state: 'visible' });
  } },
  'plan-board-workspace-table-head': { path: planBoardWorkspace, selector: '.wt th', open: async page => {
    if (await page.locator('#view-table').getAttribute('aria-pressed') !== 'true') await page.locator('#view-table').click();
    await page.locator('.wt').first().waitFor();
  } },
  'plan-board-workspace-calendar-card': { path: planBoardWorkspace, selector: '.cal .cal-card', open: async page => {
    if (await page.locator('#view-calendar').getAttribute('aria-pressed') !== 'true') await page.locator('#view-calendar').click();
    await page.locator('.cal .cal-card').first().waitFor();
  } },
  // The open card (#2355): its dialog, one of its sections and the box a comment is written in, at the card's own address.
  'plan-board-card-dialog': { path: planCard, selector: '.card-window.card-back' },
  'plan-board-card-section': { path: planCard, selector: '.card-window .card-description.card-section' },
  'plan-board-card-composer': { path: planCard, selector: '.card-window .comment-write' },
  // The open card's popovers (#2356): the shared 304 px surface and its 48 px head, read from Add's menu.
  'plan-board-card-popover': { path: planCard, selector: '.card-back .popover', open: openCardAdd },
  'plan-board-card-popover-head': { path: planCard, selector: '.card-back .popover .popover-head', open: openCardAdd },
  // The open card's actions menu (#2357): its 232 px popover and a 32 px row, opened from the band's ⋯.
  'plan-board-card-menu': { path: planCard, selector: '.card-menu-popover', open: openCardActions },
  'plan-board-card-menu-row': { path: planCard, selector: '.card-menu-popover .card-action', open: openCardActions },
  // The board menu (#2354): its popover, its 48 px header and a 36 px row, opened from the board's ⋯.
  'plan-board-menu': { path: planBoard, selector: '#board-menu', open: openBoardMenu },
  'plan-board-menu-head': { path: planBoard, selector: '#board-menu .panel-head', open: openBoardMenu },
  'plan-board-menu-row': { path: planBoard, selector: '#menu-settings', open: openBoardMenu },
  // The account pages and the shortcuts dialog (#2362): the settings frame's marked sidebar item and page title, and
  // the dialog ? opens with its keys.
  'plan-board-settings-nav': { path: planBoardAccount, selector: '.st-nav a[aria-current="page"]' },
  'plan-board-settings-title': { path: planBoardAccount, selector: '.st-main h1.st-title' },
  'plan-board-shortcuts-dialog': { path: planBoardAccount, selector: '#shortcuts', open: async page => {
    await page.keyboard.press('?');
    await page.locator('#shortcuts:not([hidden])').waitFor();
  } },
  'plan-board-shortcuts-key': { path: planBoardAccount, selector: '.sc-row .kbd', open: async page => {
    await page.keyboard.press('?');
    await page.locator('#shortcuts:not([hidden])').waitFor();
  } },
  // Automation and Power-Ups (#2361): the panel over the board, its sunken side, a rule's card and a Power-Up's card
  // and icon.
  'plan-board-automation-panel': { path: planBoard, selector: '#automation-panel .au-panel', open: async page => {
    await page.locator('#automation-button').click();
    await page.locator('#automation-panel .au-panel').waitFor({ state: 'visible' });
  } },
  'plan-board-automation-side': { path: planBoard, selector: '#automation-panel .au-side', open: async page => {
    await page.locator('#automation-button').click();
    await page.locator('#automation-panel .au-side').waitFor({ state: 'visible' });
  } },
  'plan-board-automation-rule': { path: planBoard, selector: '#automation-panel .rule', open: async page => {
    await page.locator('#automation-button').click();
    await page.locator('#automation-panel .rule').first().waitFor({ state: 'visible' });
  } },
  'plan-board-power-up-card': { path: planBoard, selector: '#power-ups-directory .pu-card', open: async page => {
    await page.locator('#power-ups-button').click();
    await page.locator('#power-ups-add').click();
    await page.locator('#power-ups-directory .pu-card').first().waitFor({ state: 'visible' });
  } },
  'plan-board-power-up-icon': { path: planBoard, selector: '#power-ups-directory [data-power-up="calendarSync"] .pu-ico', open: async page => {
    await page.locator('#power-ups-button').click();
    await page.locator('#power-ups-add').click();
    await page.locator('#power-ups-directory [data-power-up="calendarSync"] .pu-ico').waitFor({ state: 'visible' });
  } },
  // The view switcher and the panel a view is drawn in (#2358): Trello's 304 px popover, its white panel and 49 px bar.
  'plan-board-view-switcher': { path: planBoardViews, selector: '.views-menu', open: async page => {
    await page.locator('#views-button').click();
    await page.locator('.views-menu .views-item').first().waitFor({ state: 'visible' });
  } },
  'plan-board-view-panel': { path: planBoardViews, selector: '.view-panel', open: async page => {
    await page.locator('#views-button').click();
    await page.locator('.views-menu .views-item[data-view="table"]').click();
    await page.locator('.view-panel').waitFor({ state: 'visible' });
  } },
  'plan-board-view-bar': { path: planBoardViews, selector: '.view-bar', open: async page => {
    await page.locator('#views-button').click();
    await page.locator('.views-menu .views-item[data-view="calendar"]').click();
    await page.locator('.view-bar').waitFor({ state: 'visible' });
  } },
  // The list menu (#2352): Trello's 304 px popover and its 32 px rows, opened from a list's "⋯".
  'plan-board-popover': { path: planBoard, selector: '.list-menu', open: async page => {
    await page.locator('.list-menu-button').first().click();
    await page.locator('.list-menu').waitFor({ state: 'visible' });
  } },
  'plan-board-menu-item': { path: planBoard, selector: '.list-menu .mi', open: async page => {
    await page.locator('.list-menu-button').first().click();
    await page.locator('.list-menu .mi').first().waitFor({ state: 'visible' });
  } },
};
const typeProperties = new Set(['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']);
/** A component's values split between its element and the element that draws its text. */
export const split = (placement: Placement, values: Expected): [string, Expected][] => {
  if (!placement.text) return [[placement.selector, values]];
  const box = Object.fromEntries(Object.entries(values).filter(([property]) => !typeProperties.has(property)));
  const type = Object.fromEntries(Object.entries(values).filter(([property]) => typeProperties.has(property)));
  return [[placement.selector, box], [placement.text, type]];
};
