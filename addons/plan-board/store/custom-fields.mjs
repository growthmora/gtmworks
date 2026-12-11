import { fieldKinds, uuid } from '../contract.mjs';
import { colours } from '../labels.mjs';
import { Refused } from '../refused.mjs';
import { idOf, lockedBoard, lockedCard, notFound } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { refuseOff } from './features.mjs';
import { origin, positionOf, spread, step } from './positions.mjs';
import { aboutCard, cardRead, dateOf, iso } from './rows.mjs';

// A board's Custom Fields (#1386, spec #1365 story 48): fields of five kinds (text, number, date, checkbox, dropdown)
// made once for the board by its Members and Admins, renamed, ordered, shown on its cards' fronts or not, and deleted
// with their values; a dropdown's options, each with a colour or none. A Plan card's value of each, set, changed and
// cleared, each an activity entry of the card. All of it while the board has Custom Fields on (features.mjs).
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {typeof fieldKinds[number]} Kind */
/** @typedef {{id:string,name:string,colour:string|null,position:number}} Option */
/** @typedef {{id:string,name:string,kind:Kind,position:number,onFront:boolean,options:Option[]}} Field */

/** The most fields a board has, and options a dropdown has. */
const mostFields=50, mostOptions=50;
/** The columns a value is kept in, one per kind: a value written clears the others. */
const valueColumns=['text_value','number_value','date_value','checked','option_id'];
/** The longest text value. */
const longestText=1000;

/** A board's Custom Fields in their order, each dropdown's options in theirs. @param {Connection} db @param {string} board @returns {Promise<Field[]>} */
export const fieldsOf=(db,board)=>db.query(`select f.id,f.name,f.kind,f.position,f.on_front as "onFront",
 coalesce((select json_agg(json_build_object('id',o.id,'name',o.name,'colour',o.colour,'position',o.position) order by o.position,o.created_at,o.id)
  from plan_board.custom_field_options o where o.field_id=f.id),'[]'::json) as options
 from plan_board.custom_fields f where f.board_id=$1 order by f.position,f.created_at,f.id`,[board]);

/** A field's or an option's name: its spaces folded, 1 to 100 characters. @param {unknown} value */
function nameOf(value) {
 if(typeof value!=='string') throw new Refused(400,'nameMissing');
 const name=value.replace(/\s+/g,' ').trim();
 if(!name) throw new Refused(400,'nameMissing');
 if([...name].length>100) throw new Refused(400,'nameTooLong');
 return name;
}
/** An option's colour: one of the labels' ten plain hues (green to black, as the REA reading offers), or none. @param {unknown} value */
function colourOf(value) {
 if(value===null||value===undefined) return null;
 if(!colours.some(colour=>colour.name===value&&!colour.shade)) throw new Refused(400,'colourInvalid');
 return /** @type {string} */(value);
}
/**
 * Refuses a name another field of the board has, in any case, with the same kind: two such fields could not be told
 * apart on a card. @param {Connection} db @param {string} board @param {string} name @param {string} kind @param {string|null} [field] the one renamed
 */
async function refuseTaken(db,board,name,kind,field=null) {
 const [taken]=await db.query('select 1 from plan_board.custom_fields where board_id=$1 and lower(name)=lower($2) and kind=$3 and id is distinct from $4',[board,name,kind,field]);
 if(taken) throw new Refused(400,'fieldExists');
}
/**
 * A Custom Field of a board of the Company, its board locked for a change by its Members and Admins, with Custom Fields on.
 * @param {Connection} db @param {Asker} by @param {string} id
 */
async function lockedField(db,by,id) {
 const [found]=await db.query('select board_id as board from plan_board.custom_fields where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 await lockedBoard(db,by,found.board);
 await refuseOff(db,found.board,'customFields');
 const [field]=await db.query('select id,board_id as board,name,kind,position,on_front as "onFront" from plan_board.custom_fields where id=$1',[idOf(id)]);
 if(!field) throw notFound();
 return field;
}
/** An option of a dropdown of the Company, its field locked for the change. @param {Connection} db @param {Asker} by @param {string} id */
async function lockedOption(db,by,id) {
 const [found]=await db.query('select field_id as field from plan_board.custom_field_options where id=$1 and company_id=$2',[idOf(id),by.company]);
 if(!found) throw notFound();
 const field=await lockedField(db,by,found.field);
 const [option]=await db.query('select id,name,colour,position from plan_board.custom_field_options where id=$1',[idOf(id)]);
 if(!option) throw notFound();
 return {field,option};
}
/** Where a new field or option goes: after the last one. @param {Connection} db @param {string} table @param {string} column @param {string} owner */
async function endOf(db,table,column,owner) {
 const [{last}]=await db.query(`select max(position) as last from plan_board.${table} where ${column}=$1`,[owner]);
 return last===null?origin:last+step;
}
/** The options a new dropdown is made with: at most fifty, each a name and a colour or none. @param {unknown} value */
function optionsOf(value) {
 if(value===undefined) return [];
 if(!Array.isArray(value)||value.length>mostOptions) throw new Refused(400,'optionsInvalid');
 return value.map(one=>{
  if(!one||typeof one!=='object') throw new Refused(400,'optionsInvalid');
  return {name:nameOf(one.name),colour:colourOf(one.colour)};
 });
}
/** A field as an activity entry names it. @param {{id:string,name:string,kind:string}} field */
const named=field=>({field:field.id,name:field.name,kind:field.kind});

/**
 * A card's value of a field, as a body names it, or null to clear it: a text of at most 1000 characters (spaces folded;
 * empty clears it), a finite number within ±10^15, a date with its offset, a checkbox ticked (unticked clears it), or one
 * of the dropdown's options. @param {Connection} db @param {{id:string,kind:Kind}} field @param {unknown} value
 * @returns {Promise<{column:string,value:unknown,shown:unknown,option?:{name:string,colour:string|null}}|null>}
 */
export async function valueOf(db,field,value) {
 if(value===null) return null;
 switch(field.kind) {
  case 'text': {
   if(typeof value!=='string') throw new Refused(400,'valueInvalid');
   const text=value.replace(/\s+/g,' ').trim();
   if(!text) return null;
   if([...text].length>longestText) throw new Refused(400,'valueTooLong');
   return {column:'text_value',value:text,shown:text};
  }
  case 'number': {
   const number=typeof value==='number'?value:typeof value==='string'&&/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(value)?Number(value):NaN;
   if(!Number.isFinite(number)||Math.abs(number)>=1e15) throw new Refused(400,'valueInvalid');
   return {column:'number_value',value:String(number),shown:String(number)};
  }
  case 'date': {
   const at=dateOf(value,'valueInvalid');
   return at&&{column:'date_value',value:at,shown:iso(at)};
  }
  case 'checkbox':
   if(typeof value!=='boolean') throw new Refused(400,'valueInvalid');
   return value?{column:'checked',value:true,shown:true}:null;
  case 'dropdown': {
   if(typeof value!=='string'||!uuid.test(value)) throw new Refused(400,'valueInvalid');
   const [option]=await db.query('select id,name,colour from plan_board.custom_field_options where id=$1 and field_id=$2',[value.toLowerCase(),field.id]);
   if(!option) throw new Refused(400,'valueInvalid');
   return {column:'option_id',value:option.id,shown:option.id,option:{name:option.name,colour:option.colour}};
  }
  default: throw new Refused(400,'valueInvalid');
 }
}
/** A card's value of a field as it is kept, in the shape valueOf gives, or null. @param {Connection} db @param {string} card @param {string} field */
async function keptValue(db,card,field) {
 const [row]=await db.query(`select v.text_value as text,v.number_value::text as number,v.date_value as date,v.checked,v.option_id as option,o.name as "optionName",o.colour as "optionColour"
  from plan_board.card_field_values v left join plan_board.custom_field_options o on o.id=v.option_id where v.card_id=$1 and v.field_id=$2`,[card,field]);
 if(!row) return null;
 if(row.option) return {shown:row.option,option:{name:row.optionName,colour:row.optionColour}};
 return {shown:row.text??row.number??(row.date?iso(row.date):null)??row.checked};
}
/** A value as an activity entry names it: the field, and the value with a dropdown's option. @param {Field|{id:string,name:string,kind:string}} field @param {{shown:unknown,option?:object}|null} one */
const saidOf=(field,one)=>one&&{...named(field),value:one.shown,...(one.option&&{option:one.option})};
/**
 * Each card's value a field's deletion, or one of its options', takes with it, written as a value cleared on that card
 * before it goes: the card's history keeps it as if someone had cleared it. @param {Connection} db @param {Asker} by
 * @param {{id:string,board:string,name:string,kind:string}} field @param {string|null} [option] only the cards with this option
 */
async function clearedWith(db,by,field,option=null) {
 const cards=await db.query(`select c.id,c.board_id as board,c.list_id as list from plan_board.card_field_values v join plan_board.cards c on c.id=v.card_id
  where v.field_id=$1 and ($2::uuid is null or v.option_id=$2) order by c.id`,[field.id,option]);
 for(const card of cards) await recordActivity(db,by,{...aboutCard(card),kind:'card.field_cleared',before:saidOf(field,await keptValue(db,card.id,field.id)),after:named(field)});
}

/**
 * The values of a Plan card copied to another card of the same board (#1386): a card's copy keeps its fields, as its
 * description; on another board, whose fields are its own, it has none. @param {Connection} db @param {string} from @param {string} to
 */
export async function copyValues(db,from,to) {
 await db.query(`insert into plan_board.card_field_values(company_id,board_id,card_id,field_id,text_value,number_value,date_value,checked,option_id,set_by,set_at)
  select v.company_id,v.board_id,c.id,v.field_id,v.text_value,v.number_value,v.date_value,v.checked,v.option_id,v.set_by,v.set_at
  from plan_board.card_field_values v join plan_board.cards c on c.id=$2 and c.board_id=v.board_id where v.card_id=$1`,[from,to]);
}
/**
 * A board's Custom Fields copied, with their options, to a board made from it (#1386: a copy or a board from a template),
 * in their order; the answer copies a card's values onto the card made from it there.
 * @param {Connection} db @param {Asker} by @param {string} from @param {string} to @returns {Promise<(was:string,made:string)=>Promise<void>>}
 */
export async function copyFields(db,by,from,to) {
 const fields=[], options=[];
 for(const field of await db.query('select id from plan_board.custom_fields where board_id=$1 order by position,created_at,id',[from])) {
  const [made]=await db.query(`insert into plan_board.custom_fields(company_id,board_id,name,kind,position,on_front,created_by)
   select company_id,$2,name,kind,position,on_front,$3 from plan_board.custom_fields where id=$1 returning id`,[field.id,to,by.person]);
  fields.push([field.id,made.id]);
  for(const option of await db.query('select id from plan_board.custom_field_options where field_id=$1 order by position,created_at,id',[field.id])) {
   const [one]=await db.query(`insert into plan_board.custom_field_options(company_id,field_id,name,colour,position)
    select company_id,$2,name,colour,position from plan_board.custom_field_options where id=$1 returning id`,[option.id,made.id]);
   options.push([option.id,one.id]);
  }
 }
 return async(was,made)=>{
  if(!fields.length) return;
  await db.query(`insert into plan_board.card_field_values(company_id,board_id,card_id,field_id,text_value,number_value,date_value,checked,option_id,set_by)
   select v.company_id,$3,$2,f.made,v.text_value,v.number_value,v.date_value,v.checked,o.made,$4 from plan_board.card_field_values v
   join unnest($5::uuid[],$6::uuid[]) as f(was,made) on f.was=v.field_id left join unnest($7::uuid[],$8::uuid[]) as o(was,made) on o.was=v.option_id
   where v.card_id=$1`,[was,made,to,by.person,fields.map(one=>one[0]),fields.map(one=>one[1]),options.map(one=>one[0]),options.map(one=>one[1])]);
 };
}

/**
 * A Plan card's value of one of its board's Custom Fields set, changed or cleared (`asked` null), an activity entry of the
 * card; the same value again writes nothing. As a person sets it (`setFieldValue`, below), and as a rule's "set a Custom
 * Field" and "clear a Custom Field" do (#2594). @param {Connection} db @param {Asker} by @param {any} card
 * @param {{id:string,name:string,kind:Kind}} field @param {unknown} asked
 */
export async function valueSet(db,by,card,field,asked) {
 const value=await valueOf(db,field,asked);
 const was=await keptValue(db,card.id,field.id);
 const same=value===null?was===null:was!==null&&(value.column==='date_value'?was.shown===value.shown:(value.column==='number_value'?Number(was.shown)===Number(value.shown):String(was.shown)===String(value.shown)));
 if(same) return;
 if(value===null) await db.query('delete from plan_board.card_field_values where card_id=$1 and field_id=$2',[card.id,field.id]);
 else await db.query(`insert into plan_board.card_field_values(company_id,board_id,card_id,field_id,${value.column},set_by) values ($1,$2,$3,$4,$5,$6)
  on conflict (card_id,field_id) do update set ${valueColumns.map(column=>`${column}=${column===value.column?'excluded.'+column:'null'}`).join(',')},set_by=excluded.set_by,set_at=now()`,
 [by.company,card.board,card.id,field.id,value.value,by.person]);
 const said=(/** @type {{shown:unknown,option?:object}|null} */ one)=>saidOf(field,one);
 await recordActivity(db,by,{...aboutCard(card),kind:value===null?'card.field_cleared':was===null?'card.field_set':'card.field_changed',
  before:said(was)??named(field),after:said(value)??named(field)});
}

/** @param {StoreFrame} frame */
export const customFieldsStore=({inCompany})=>({
  /**
   * A new Custom Field of a board, at the end of its fields: a name, one of the five kinds, a dropdown's first options,
   * and whether its cards' fronts show it (off unless asked). At most fifty a board.
   * @param {Asker} by @param {string} boardId @param {{name?:unknown,kind?:unknown,options?:unknown,onFront?:unknown}} body
   */
  makeField:(by,boardId,body)=>inCompany(by,async db=>{
   const board=await lockedBoard(db,by,boardId);
   await refuseOff(db,board,'customFields');
   const name=nameOf(body.name);
   if(typeof body.kind!=='string'||!fieldKinds.includes(/** @type {Kind} */(body.kind))) throw new Refused(400,'kindInvalid');
   if(body.onFront!==undefined&&typeof body.onFront!=='boolean') throw new Refused(400,'onFrontInvalid');
   const options=optionsOf(body.options);
   if(options.length&&body.kind!=='dropdown') throw new Refused(400,'optionsInvalid');
   const [{count}]=await db.query('select count(*)::int as count from plan_board.custom_fields where board_id=$1',[board]);
   if(count>=mostFields) throw new Refused(400,'tooManyFields');
   await refuseTaken(db,board,name,body.kind);
   const [field]=await db.query(`insert into plan_board.custom_fields(company_id,board_id,name,kind,position,on_front,created_by) values ($1,$2,$3,$4,$5,$6,$7)
    returning id,name,kind`,[by.company,board,name,body.kind,await endOf(db,'custom_fields','board_id',board),body.onFront===true,by.person]);
   for(const [index,option] of options.entries()) await db.query(`insert into plan_board.custom_field_options(company_id,field_id,name,colour,position) values ($1,$2,$3,$4,$5)`,
    [by.company,field.id,option.name,option.colour,origin+index*step]);
   await recordActivity(db,by,{board,kind:'field.created',after:named(field)});
   return {id:field.id,fields:await fieldsOf(db,board)};
  }),
  /**
   * One change to a Custom Field: its name, whether fronts show it, or its place among the board's fields. Its kind stays
   * what it was made. The same again writes nothing. @param {Asker} by @param {string} fieldId @param {{name?:unknown,onFront?:unknown,position?:unknown}} body
   */
  changeField:(by,fieldId,body)=>inCompany(by,async db=>{
   const field=await lockedField(db,by,fieldId);
   const asked=['name','onFront','position'].filter(one=>body[/** @type {'name'} */(one)]!==undefined);
   if(asked.length!==1) throw new Refused(400,'oneChange');
   if(asked[0]==='name') {
    const name=nameOf(body.name);
    if(name!==field.name) {
     await refuseTaken(db,field.board,name,field.kind,field.id);
     await db.query('update plan_board.custom_fields set name=$2 where id=$1',[field.id,name]);
     await recordActivity(db,by,{board:field.board,kind:'field.changed',before:named(field),after:{...named(field),name}});
    }
   } else if(asked[0]==='onFront') {
    if(typeof body.onFront!=='boolean') throw new Refused(400,'onFrontInvalid');
    if(body.onFront!==field.onFront) {
     await db.query('update plan_board.custom_fields set on_front=$2 where id=$1',[field.id,body.onFront]);
     await recordActivity(db,by,{board:field.board,kind:'field.changed',before:{...named(field),onFront:field.onFront},after:{...named(field),onFront:body.onFront}});
    }
   } else {
    const position=positionOf(body.position);
    if(position!==field.position) {
     await db.query('update plan_board.custom_fields set position=$2 where id=$1',[field.id,position]);
     await recordActivity(db,by,{board:field.board,kind:'field.moved',before:{...named(field),position:field.position},after:{...named(field),position}});
     await spread(db,'fields',field.board);
    }
   }
   return {id:field.id,fields:await fieldsOf(db,field.board)};
  }),
  /** A Custom Field deleted from its board, with its value on every card. @param {Asker} by @param {string} fieldId */
  deleteField:(by,fieldId)=>inCompany(by,async db=>{
   const field=await lockedField(db,by,fieldId);
   await clearedWith(db,by,field);
   await db.query('delete from plan_board.custom_fields where id=$1',[field.id]);
   await recordActivity(db,by,{board:field.board,kind:'field.deleted',before:named(field)});
   return {id:field.id,fields:await fieldsOf(db,field.board)};
  }),

  /** A new option at the end of a dropdown's: a name and a colour or none. At most fifty. @param {Asker} by @param {string} fieldId @param {{name?:unknown,colour?:unknown}} body */
  addOption:(by,fieldId,body)=>inCompany(by,async db=>{
   const field=await lockedField(db,by,fieldId);
   if(field.kind!=='dropdown') throw new Refused(400,'notDropdown');
   const name=nameOf(body.name), colour=colourOf(body.colour);
   const [{count}]=await db.query('select count(*)::int as count from plan_board.custom_field_options where field_id=$1',[field.id]);
   if(count>=mostOptions) throw new Refused(400,'tooManyOptions');
   const [option]=await db.query(`insert into plan_board.custom_field_options(company_id,field_id,name,colour,position) values ($1,$2,$3,$4,$5) returning id`,
    [by.company,field.id,name,colour,await endOf(db,'custom_field_options','field_id',field.id)]);
   await recordActivity(db,by,{board:field.board,kind:'field.changed',after:{...named(field),option:{id:option.id,name,colour}}});
   return {id:option.id,fields:await fieldsOf(db,field.board)};
  }),
  /**
   * One change to a dropdown's option: its name, its colour (or none), or its place among the options; every card set to
   * it shows the change. @param {Asker} by @param {string} optionId @param {{name?:unknown,colour?:unknown,position?:unknown}} body
   */
  changeOption:(by,optionId,body)=>inCompany(by,async db=>{
   const {field,option}=await lockedOption(db,by,optionId);
   const asked=['name','colour','position'].filter(one=>body[/** @type {'name'} */(one)]!==undefined);
   if(asked.length!==1) throw new Refused(400,'oneChange');
   const name=asked[0]==='name'?nameOf(body.name):option.name, colour=asked[0]==='colour'?colourOf(body.colour):option.colour;
   const position=asked[0]==='position'?positionOf(body.position):option.position;
   if(name!==option.name||colour!==option.colour||position!==option.position) {
    await db.query('update plan_board.custom_field_options set name=$2,colour=$3,position=$4 where id=$1',[option.id,name,colour,position]);
    if(position!==option.position) await spread(db,'options',field.id);
    await recordActivity(db,by,{board:field.board,kind:'field.changed',before:{...named(field),option:{id:option.id,name:option.name,colour:option.colour}},
     after:{...named(field),option:{id:option.id,name,colour,...(position!==option.position&&{position})}}});
   }
   return {id:option.id,fields:await fieldsOf(db,field.board)};
  }),
  /** An option deleted from its dropdown: every card set to it is cleared. @param {Asker} by @param {string} optionId */
  deleteOption:(by,optionId)=>inCompany(by,async db=>{
   const {field,option}=await lockedOption(db,by,optionId);
   await clearedWith(db,by,field,option.id);
   await db.query('delete from plan_board.custom_field_options where id=$1',[option.id]);
   await recordActivity(db,by,{board:field.board,kind:'field.changed',before:{...named(field),option:{id:option.id,name:option.name,colour:option.colour}}});
   return {id:option.id,fields:await fieldsOf(db,field.board)};
  }),

  /**
   * A Plan card's value of one of its board's Custom Fields set, changed or cleared (`value` null) by the board's Members
   * and Admins: an activity entry of the card with the field, its kind and the value before and after (a dropdown's option
   * by its name and colour too). The same value again writes nothing. A mirror has no fields of its own.
   * @param {Asker} by @param {string} cardId @param {string} fieldId @param {{value?:unknown}} body
   */
  setFieldValue:(by,cardId,fieldId,body)=>inCompany(by,async db=>{
   const card=await lockedCard(db,by,cardId);
   if(card.mirror_of) throw new Refused(400,'mirrorCard');
   await refuseOff(db,card.board,'customFields');
   const [field]=await db.query('select id,name,kind from plan_board.custom_fields where id=$1 and board_id=$2',[idOf(fieldId),card.board]);
   if(!field) throw notFound();
   if(body.value===undefined) throw new Refused(400,'valueInvalid');
   await valueSet(db,by,card,field,body.value);
   return cardRead(db,card.id);
  }),
});
