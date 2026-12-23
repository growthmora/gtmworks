import { NextResponse } from 'next/server';

/** The refusal of a sent link form whose link was used, cancelled or ended meanwhile: 410, and the browser goes on to the
 * link's own page with no secret, which says so and gives the way on. `message` is the catalogue's own words. */
export const linkRefusal=(message:string,page:'/join'|'/first-owner')=>new NextResponse(
 `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>gtmworks</title><meta http-equiv="refresh" content="0;url=${page}"></head><body><p>${message}</p></body></html>`,
 {status:410,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
