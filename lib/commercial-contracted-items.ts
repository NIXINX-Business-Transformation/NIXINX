// COM-LIFE-07: preserve explicit app/Price pairing; never infer establishment or authorization.
type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:null;
const appId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9-]{1,38}$/.test(v);
const providerId=(v:unknown,prefix:string):v is string=>typeof v==='string'&&v.length<=128&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v.slice(prefix.length));
type Binding={applicationId:string;priceId:string};
export function buildApplicationPriceBindings(selected:readonly {id:string;priceId:string}[]):Binding[]{
 if(!Array.isArray(selected)||selected.length<1||selected.length>50)throw Error('ORDER_MISMATCH');
 const apps=new Set<string>(),prices=new Set<string>();
 return selected.map(row=>{
  if(!row||!appId(row.id)||!providerId(row.priceId,'price_')||apps.has(row.id)||prices.has(row.priceId))throw Error('ORDER_MISMATCH');
  apps.add(row.id);prices.add(row.priceId);
  return {applicationId:row.id,priceId:row.priceId};
 }).sort((a,b)=>a.applicationId<b.applicationId?-1:a.applicationId>b.applicationId?1:0);
}
// Unmounted reconciliation candidate. Trusted server-read order and subscription only.
// Current one-unit-per-app Checkout is not a multisite contract. No source-site guess,
// network, database mutation, financial authorization or execution order.
export function reconcileContractedItems(orderValue:unknown,subscriptionValue:unknown,orderId:string){
 const order=obj(orderValue),sub=obj(subscriptionValue);
 if(!order||!sub||!(/^[a-f0-9]{64}$/.test(orderId))||order.status!=='paid_test'||order.billingMode!=='subscription'||order.currency!=='cad'||!providerId(order.stripeCustomerId,'cus_')||!providerId(order.stripeSubscriptionId,'sub_')||sub.id!==order.stripeSubscriptionId||sub.customer!==order.stripeCustomerId||sub.livemode!==false||obj(sub.metadata)?.orderId!==orderId)return null;
 if(!Array.isArray(order.applicationPriceBindings)||!Array.isArray(order.applicationIds)||!Array.isArray(order.priceIds))return null;
 try{
  const bindings=buildApplicationPriceBindings(order.applicationPriceBindings.map(x=>{const v=obj(x);if(!v||typeof v.applicationId!=='string'||typeof v.priceId!=='string')throw Error('ORDER_MISMATCH');return{id:v.applicationId,priceId:v.priceId};}));
  const same=(a:unknown[],b:string[])=>a.length===b.length&&new Set(a).size===a.length&&a.every(x=>typeof x==='string'&&b.includes(x));
  if(!same(order.applicationIds,bindings.map(b=>b.applicationId))||!same(order.priceIds,bindings.map(b=>b.priceId)))return null;
  const page=obj(sub.items);if(!page||page.has_more!==false||!Array.isArray(page.data)||page.data.length!==bindings.length)return null;
  const seenItems=new Set<string>(),seenPrices=new Set<string>(),result=[];
  for(const raw of page.data){
   const item=obj(raw),price=obj(item?.price);if(!item||!price||!providerId(item.id,'si_')||item.subscription!==sub.id||item.quantity!==1||!providerId(price.id,'price_')||price.livemode!==false||price.currency!=='cad'||price.type!=='recurring'||obj(price.recurring)?.interval!=='month'||obj(price.recurring)?.interval_count!==1||seenItems.has(item.id)||seenPrices.has(price.id))return null;
   const binding=bindings.find(b=>b.priceId===price.id);if(!binding)return null;
   seenItems.add(item.id);seenPrices.add(price.id);result.push({...binding,subscriptionItemId:item.id});
  }
  return result.sort((a,b)=>a.applicationId<b.applicationId?-1:a.applicationId>b.applicationId?1:0);
 }catch{return null;}
}
