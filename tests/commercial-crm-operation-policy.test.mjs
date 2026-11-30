import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePrivateOperatorRegistry,validatePrivateOperatorRegistry,canReadCommercialOperation,canConsiderCommercialSource,canReadCommercialQueue,CRM_PROJECT_ID,GOOGLE_ISSUER} from '../lib/crm-protocol/operator-policy.mjs';
const identity={projectId:CRM_PROJECT_ID,uid:'fixture-operator',issuer:GOOGLE_ISSUER,subject:'12345'};
const operator={...identity,role:'commercial-operator',active:true};
const context={verifiedIdentity:identity,enabled:true,approvedOperators:[operator]};
const withGrants=(readOperations,readSourceCategories=['lead'])=>({...context,approvedOperators:[{...operator,readOperations,readSourceCategories}]});
test('baseline role does not imply any newly scoped operation',()=>{
 assert.equal(canReadCommercialQueue(context),true);
 for(const operation of ['queue.read','case.read','case.transitions.read'])assert.equal(canReadCommercialOperation({...context,operation,...(operation==='queue.read'?{}:{key:'DEV-42'})}),false);
});
test('each read operation requires explicit grant and exact case key',()=>{
 const c=withGrants(['case.read']);
 assert.equal(canReadCommercialOperation({...c,operation:'case.read',key:'DEV-42'}),true);
 for(const change of [{operation:'case.transitions.read',key:'DEV-42'},{operation:'case.transition.execute',key:'DEV-42'},{operation:'queue.read',key:undefined},{operation:'case.read',key:'DEMO-001'},{operation:'case.read',key:'OTHER-1'},{operation:'case.read',key:undefined},{operation:'case.read',key:'DEV-0'}])assert.equal(canReadCommercialOperation({...c,...change}),false);
 const q=withGrants(['queue.read']);
 assert.equal(canReadCommercialOperation({...q,operation:'queue.read'}),true);
 assert.equal(canReadCommercialOperation({...q,operation:'queue.read',key:'DEV-42'}),false);
});
test('invalid capabilities, duplicate identity, revocation and cross-project deny',()=>{
 for(const grants of [undefined,null,[],['case.read','case.read'],['case.read','case.write'],['case.read',{}]]){
  assert.equal(canReadCommercialOperation({...withGrants(grants),operation:'case.read',key:'DEV-42'}),false);
 }
 const c={...withGrants(['case.read']),operation:'case.read',key:'DEV-42'};
 for(const update of [{enabled:false},{verifiedIdentity:{...identity,projectId:'nixinx-control'}},{approvedOperators:[{...c.approvedOperators[0],active:false}]},{approvedOperators:[c.approvedOperators[0],operator]}])assert.equal(canReadCommercialOperation({...c,...update}),false);
});
test('source category is a separate necessary gate; consultation remains denied',()=>{
 const c={...withGrants(['case.read'],['lead','support']),operation:'case.read',key:'DEV-42'};
 for(const category of ['lead','support'])assert.equal(canConsiderCommercialSource({...c,category}),true);
 for(const category of ['claim','cancellation','consultation','unknown',undefined])assert.equal(canConsiderCommercialSource({...c,category}),false);
 assert.equal(canConsiderCommercialSource({...c,category:'lead',operation:'case.transitions.read'}),false);
 for(const scopes of [undefined,[],['lead','lead'],['lead','consultation']])assert.equal(canConsiderCommercialSource({...c,...withGrants(['case.read'],scopes),category:'support'}),false);
});


test('transition metadata requires both explicit grants including case read',()=>{
 for(const grants of [['case.transitions.read'],['case.read'],['case.read','case.transitions.read']]){
  const c={...withGrants(grants),operation:'case.transitions.read',key:'DEV-42'};
  const expected=grants.length===2;
  assert.equal(canReadCommercialOperation(c),expected);
  assert.equal(canConsiderCommercialSource({...c,category:'lead'}),expected);
 }
});


test('private registry snapshot validates exact identity and explicit scope without granting by default',()=>{
 const entry={...operator,readOperations:[],readSourceCategories:[]};
 const snapshot=validatePrivateOperatorRegistry([entry]);
 assert.deepEqual(snapshot,[entry]);
 assert.equal(Object.isFrozen(snapshot),true);
 assert.equal(Object.isFrozen(snapshot[0]),true);
 assert.equal(Object.isFrozen(snapshot[0].readOperations),true);
 assert.equal(canReadCommercialOperation({...context,approvedOperators:snapshot,operation:'queue.read'}),false);
 const scoped={...entry,readOperations:['queue.read'],readSourceCategories:['lead']};
 assert.equal(canReadCommercialOperation({...context,approvedOperators:validatePrivateOperatorRegistry([scoped]),operation:'queue.read'}),true);
 assert.deepEqual(validatePrivateOperatorRegistry([]),[]);
 for(const bad of [undefined,null,{},[entry,entry],[entry,{...entry,uid:'other'}],[entry,{...entry,subject:'67890'}],[{...entry,email:'fixture@example.invalid'}],[{...entry,subject:'bad'}],[{...entry,projectId:'nixinx-bt'}],[{...entry,role:'control-admin'}],[{...entry,active:'true'}],[{...entry,readOperations:undefined}],[{...entry,readOperations:['case.transitions.read']}],[{...entry,readOperations:['queue.read','queue.read']}],[{...entry,readSourceCategories:['consultation']}]]){
  assert.throws(()=>validatePrivateOperatorRegistry(bad),{message:'CRM_OPERATOR_REGISTRY_INVALID'});
 }
});


test('private configuration decoding rejects missing or malformed data without leaking input',()=>{
 const entry={...operator,readOperations:['queue.read'],readSourceCategories:['support']};
 assert.deepEqual(decodePrivateOperatorRegistry(JSON.stringify([entry])),[entry]);
 assert.deepEqual(decodePrivateOperatorRegistry('[]'),[]);
 for(const bad of [undefined,'','{private invalid value}',JSON.stringify({operators:[entry]}),JSON.stringify([entry,entry]),' '.repeat(32769)]){
  assert.throws(()=>decodePrivateOperatorRegistry(bad),{message:'CRM_OPERATOR_REGISTRY_INVALID'});
 }
});
