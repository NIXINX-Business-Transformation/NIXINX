// Retired CRM pilot. Old deployments must never reach Jira through this endpoint.
export async function POST(){
 return Response.json({status:'UNAVAILABLE'},{status:410,headers:{'Cache-Control':'no-store, private'}});
}
