// The work folder's `attachments/` holds a copy of each file the Agent was sent in a private Conversation (#3558), which
// its owner and Administrators alone read (ADR 0072). So the Library and the project folders show it, read it and change
// it for an Administrator only. A Role that cannot be read is not an Administrator's. `path` is the plain names of a
// place in the Agent's own work folder; one the path guard refuses is refused by it.
/** @param {any} db @param {string} company @param {string[]} path */
export async function copiesWithheld(db,company,path) {
 if(path[0]!=='attachments') return false;
 const {data}=await db.rpc('is_company_owner',{c:company});
 return data!==true;
}
