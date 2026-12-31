/** @param {Record<string,string>} place */
export const given=({company})=>({
 chooseWorkMode:[{},[['company',company],['slug','saltmarsh'],['choice','alone']]],
 countBusinessLineCards:[company,'retail'],
 editBusinessLine:[company,'retail',{name:'Retail',description:''},'Shops',''],
 makeBusinessLine:[company,'Retail','Shops'],
 removeBusinessLine:[company,'retail'],
 saveCompanyKnowledge:[company,'about','','Boats'],
});
