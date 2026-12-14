import { test, expect, freshSeed } from './fresh-seed';
import { signIn } from './sign-in';
import { idle } from './navigation-measure';
import { asAdmin } from './slow-reads';
import { design, differences, expected, placements, split, type Language, type Theme } from './design-components';
import { laneHermes } from './lane-hermes';

// Every component DESIGN.md names is drawn with its values (#808): its background, text colour, radius, padding, height,
// shadow and font, read from the computed styles where a screen of the seed draws it, in light and dark, in English and
// Arabic, and its hover where DESIGN.md names one. No picture is compared.
const omar = '20000000-0000-0000-0000-000000000001';
const languages: Language[] = ['en', 'ar'];
const themes: Theme[] = ['light', 'dark'];

// The board is the Company's Engine's own Kanban board (spec #831): its tile is drawn from a Task on the fake Engine.
let fake: Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async ({}, testInfo) => {
  // The row below is prepared here, so the seed is put back first (tests/fresh-seed.ts).
  freshSeed(testInfo);
  fake = await laneHermes();
  const card = fake.settings.kanban.task({ title: 'Weekly report for the team', status: 'ready' });
  await asAdmin(`insert into public.kanban_cards(company_id,task_id,made_by) values ('10000000-0000-0000-0000-000000000001','${card.id}','20000000-0000-0000-0000-000000000002')`);
  // The Plan board's Trello look (#2351): its own screen and the cards its components are read from.
  await asAdmin(`insert into plan_board.boards(id,company_id,name,made_by,cards_numbered) values('70000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','Content pipeline','20000000-0000-0000-0000-000000000001',2);
   insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values('71000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','Ideas',2^47,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.cards(id,company_id,board_id,list_id,name,position,number,created_by) values
    ('72000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','71000000-0000-4000-8000-000000002351','Brief the next reel',2^47,1,'20000000-0000-0000-0000-000000000001'),
    ('72000000-0000-4000-8000-000000002352','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','71000000-0000-4000-8000-000000002351','Design the carousel',2^47+16384,2,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.labels(id,company_id,board_id,name,colour,created_by) values('73000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','Video','green','20000000-0000-0000-0000-000000000001');
   -- The views' board (#2358): the switcher and a view are measured here, so the view a placement saves changes no other board.
   insert into plan_board.boards(id,company_id,name,made_by,cards_numbered) values('70000000-0000-4000-8000-000000002358','10000000-0000-0000-0000-000000000001','Views board','20000000-0000-0000-0000-000000000001',1);
   insert into plan_board.lists(id,company_id,board_id,name,position,created_by) values('71000000-0000-4000-8000-000000002358','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002358','Ideas',2^47,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.cards(id,company_id,board_id,list_id,name,position,number,created_by) values
    ('72000000-0000-4000-8000-000000002358','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002358','71000000-0000-4000-8000-000000002358','A card for the views',2^47,1,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.card_labels(company_id,board_id,card_id,label_id) values('10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','72000000-0000-4000-8000-000000002351','73000000-0000-4000-8000-000000002351');
   insert into plan_board.checklists(id,company_id,board_id,card_id,name,position,created_by) values('74000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','72000000-0000-4000-8000-000000002351','Steps',2^47,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.checklist_items(id,company_id,board_id,checklist_id,name,position,checked,created_by) values
    ('75000000-0000-4000-8000-000000002351','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','74000000-0000-4000-8000-000000002351','Draft',2^47,true,'20000000-0000-0000-0000-000000000001'),
    ('75000000-0000-4000-8000-000000002352','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','74000000-0000-4000-8000-000000002351','Send',2^47+16384,false,'20000000-0000-0000-0000-000000000001');
   insert into plan_board.rules(id,company_id,board_id,name,trigger,actions,list_id,maker) values
    ('76000000-0000-4000-8000-000000002361','10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','When a card is added to Ideas','{"kind":"card","event":"added","list":"71000000-0000-4000-8000-000000002351","by":"anyone"}','[{"do":"label","label":"73000000-0000-4000-8000-000000002351"}]','71000000-0000-4000-8000-000000002351','20000000-0000-0000-0000-000000000001');
   -- The boards home (#2360): a starred board, for its Starred boards section, and a due date, for the workspace calendar.
   insert into plan_board.board_stars(company_id,board_id,person_id) values('10000000-0000-0000-0000-000000000001','70000000-0000-4000-8000-000000002351','20000000-0000-0000-0000-000000000001');
   update plan_board.cards set due_at=now()+interval '2 days' where id='72000000-0000-4000-8000-000000002352';`);
});
test.afterAll(async () => {
  await asAdmin(`update public.people set language='en' where id='${omar}'`);
  await fake?.close();
});

test('every component DESIGN.md names has a place on a screen, and only those', () => {
  expect(Object.keys(placements).sort()).toEqual(Object.keys(design.components).sort());
});

// Each component costs a page load, an idle network and a read (#2920): about 2 s on a busy shard, its slowest 2.7 s,
// and a screen's first visit up to 12 s. One test per language and theme, with this much time for each component it
// measures, so a component DESIGN.md adds never runs a test out of a fixed total; signing in has time of its own.
const perComponentMs = 5000;
const signInMs = 30000;

for (const language of languages) {
  for (const theme of themes) {
    test(`every component is drawn with DESIGN.md's values in ${language}, ${theme}`, async ({ page }) => {
      test.setTimeout(signInMs + Object.keys(placements).length * perComponentMs);
      await asAdmin(`update public.people set language='${language}' where id='${omar}'`);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme: theme });
      await signIn(page, 'omar@example.com', '/c/rs-learning/home');
      const problems: string[] = [];
      for (const [name, place] of Object.entries(placements)) {
        await test.step(name, async () => {
          await page.goto(place.path);
          await expect(page.locator('html')).toHaveAttribute('lang', language);
          await idle(page);
          if (place.open) await place.open(page);
          const element = page.locator(place.selector).first();
          await expect(element).toBeVisible();
          if (place.hover) {
            await element.hover();
            // The hover's colour transition runs out before the colour is read.
            await expect.poll(() => element.evaluate(found => found.getAnimations().length)).toBe(0);
          }
          for (const [selector, values] of split(place, expected(name, theme, language))) problems.push(...(await differences(page, name, selector, values)).map(problem => `${language}, ${theme}: ${problem}`));
        });
      }
      expect(problems).toEqual([]);
    });
  }
}
