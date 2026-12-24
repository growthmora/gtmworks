import {expect,type Locator} from '@playwright/test';

/** Opens a row of Settings that opens in place (#4465: a Routine, a tool's key, a Member) by its own button, and answers the
 * row. An open row stays so. */
export async function openedRow(row:Locator) {
 const opener=row.locator('.row-open, .ta-open');
 if(await opener.getAttribute('aria-expanded')!=='true') await opener.click();
 await expect(opener).toHaveAttribute('aria-expanded','true');
 return row;
}

/** Opens a Member's row in Settings › Members, by the Member's whole name. */
export const openedMember=(settings:Locator,name:string)=>
 openedRow(settings.locator('tr.ta-member').filter({has:settings.page().locator('.ta-name bdi',{hasText:new RegExp(`^${name}$`)})}));
