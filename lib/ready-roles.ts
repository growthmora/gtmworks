import { appByKey } from './app-catalogue.mjs';
import { roleTemplates, type RoleId } from './role-templates.mjs';
import { plainLook, type AgentLook } from './agent-look';
import en from './messages/ready-made.en.json' with { type: 'json' };

type Text=Record<string,string>;
const text:Text=en;
const fill=(text:string,value:string)=>text.replace('{0}',()=>value);

export type ReadyRole={id:RoleId,category:(typeof roleTemplates)[RoleId]['category'],name:string,role:string,line:string,handoff:string|null,apps:{key:string,name:string,mark:string}[],search:string,look:AgentLook};

// The cards of the ready-made gallery (#14), built on the server so the roles' instructions never reach the browser:
// each role's words, the line saying what it hands to a person (the alone wording when the
// Company is worked alone), its apps, what a search finds it by (its words, and its alias: the name a person may type in
// Arabic, as ADR 0070 keeps what people write searchable), and the face the Agent made from it
// will have (readyRoleLooks). A pick sends the role's id; the server builds the message (readyRoleAsk).
export function readyRoles(alone:boolean,looks:Partial<Record<string,AgentLook>>={}):ReadyRole[] {
 return (Object.keys(roleTemplates) as RoleId[]).map(id=>{
  const {category,name}=roleTemplates[id];
  // Each App as Connect apps names and draws it; a key Connect apps does not hold draws no tile (#2983).
  const apps=roleTemplates[id].apps.flatMap(key=>{ const entry=appByKey(key); return entry&&entry.key!=='own'?[{key,name:entry.name,mark:entry.mark}]:[]; });
  const role=text[`role.${id}`];
  const words=[`role.${id}`,`alias.${id}`,`line.${id}`,`category.${category}`,`hand.${id}`,`handAlone.${id}`].map(key=>text[key]);
  return {id,category,name,role,line:text[`line.${id}`],handoff:(alone&&text[`handAlone.${id}`])||text[`hand.${id}`]||null,apps,
   search:[...words,name,...apps.map(app=>app.name)].filter(Boolean).join(' ').toLowerCase(),look:looks[id]??plainLook};
 });
}

// The ready-made roles by name for the one search box (#3075): each found by its name, its alias and its title. Names only: no line,
// Apps or instructions reach the box.
export function readyRoleNames():{id:RoleId,name:string,words:string}[] {
 return (Object.keys(roleTemplates) as RoleId[]).map(id=>({id,name:text[`role.${id}`],
  words:[text[`role.${id}`],text[`alias.${id}`],roleTemplates[id].name].filter(Boolean).join(' ')}));
}

// The message a pick sends Lead (#993), built on the server from the role's id: the role by name, and the role's proven
// instructions with the Company's name filled
// in, asked for as the new Agent's first instructions. Lead makes the Agent with them through the Engine plugin's tool.
export const isRoleId=(value:unknown):value is RoleId=>typeof value==='string'&&Object.hasOwn(roleTemplates,value);
export function readyRoleAsk(id:RoleId,company:string):string {
 const ask=fill(text.ask,text[`role.${id}`]);
 return `${ask}\n\n${text.askInstructions}\n\n${roleTemplates[id].instructions.replaceAll('{company}',()=>company)}`;
}

// The role a Conversation's first message asked Lead for (#2983), from the opening words the Engine previews it by: the
// ask's words up to the role's name and the mark that closes it, so a preview the Engine cut after
// the name still tells the role. A message that opens so is an ask whoever typed it. Null when it asks for none.
export function askedRole(preview:string):RoleId|null {
 for(const id of Object.keys(roleTemplates) as RoleId[]) {
  const [before,after='']=text.ask.split('{0}');
  if(preview.startsWith(`${before}${text[`role.${id}`]}${after.slice(0,1)}`)) return id;
 }
 return null;
}

// Each role's face in the gallery (public.ready_role_looks, #697): its role's temperament and the colour its Company uses
// least. An Agent the main Agent makes from it takes that colour and the temperament used least. A failed read draws the
// faces plain.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readyRoleLooks(db:any,company:string):Promise<Partial<Record<string,AgentLook>>> {
 const {data,error}=await db.rpc('ready_role_looks',{c:company,roles:Object.keys(roleTemplates)});
 if(error||!data) return {};
 return Object.fromEntries((data as ({role:string}&AgentLook)[]).map(row=>[row.role,{shape:row.shape,colour:row.colour,temperament:row.temperament}]));
}

// What a new Agent's empty chat says it does and hands back, and its sentence to try (#170; design-reference:
// newAgentEmptyHTML). An Agent is made with no ready-made role of its own (#1097), so it has
// no line or hand-back of its own and is tried with the general sentence.
export function newAgentStart():{line:null,handoff:null,example:string} {
 return {line:null,handoff:null,example:text.exampleGeneral};
}
