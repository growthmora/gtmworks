// One App taken from one Agent: the removal the App's page and the Agent's Connected tools make (POST /api/company-apps,
// action `disconnect` with an Agent), which checks the Owner again, removes it from that Agent's profile alone and writes
// the Activity log line naming the person who pressed. The made Agent's card (app/agent-card-apps.tsx) makes it through here
// too, so there is one remove and never a second (#2517).
export async function removeAgentApp({company,agent,app}:{company:string,agent:string,app:string}):Promise<boolean> {
 return fetch('/api/company-apps',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent,app,action:'disconnect'})})
  .then(response=>response.ok).catch(()=>false);
}
