import {expect,type Locator} from '@playwright/test';

/** Opens a row of Settings that opens in place (#4465: a Routine, a tool's key, a Member) by its own button, and answers the
 * row. A press before React has hydrated does nothing, so it is repeated until the row says it is open; an open row stays so. */
export async function openRow(row:Locator) {
 const opener=row.locator('.row-open, .ta-open');
 await expect(async()=>{
  if(await opener.getAttribute('aria-expanded',{timeout:5000})!=='true') await opener.click({timeout:5000});
  await expect(opener).toHaveAttribute('aria-expanded','true',{timeout:2000});
 }).toPass({timeout:30000});
 return row;
}

/** Opens a Member's row in Settings › Members, by the Member's whole name. */
export const openMember=(settings:Locator,name:string)=>
 openRow(settings.locator('tr.ta-member').filter({has:settings.page().locator('.ta-name bdi',{hasText:new RegExp(`^${name}$`)})}));
