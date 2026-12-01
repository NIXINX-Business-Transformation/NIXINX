import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluatePilotWrite,principalDigest,canExecuteApprovedPilotWrite,isApprovedPilotWriteScope as scope,PILOT_WRITE_EXPIRES} from '../lib/crm-protocol/pilot-write-policy.mjs';
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'123'};
const op={...identity,active:true,role:'commercial-operator',readOperations:['case.read','case.transitions.read'],readSourceCategories:['lead']};
const intent={identity,key:'DEV-2',operation:'case.transition.execute',transitionId:'21',expectedState:'IN_PROGRESS',expectedUpdated:'2026-11-30T23:07:04.355Z'};
const v={scope:'DEV-2:Esr6lv1PZcWFmBQb9eW6',identity,operators:[op],intent,now:PILOT_WRITE_EXPIRES-1};
const can=x=>evaluatePilotWrite(x,principalDigest(identity));
test('explicit one-case temporary approval, individually pinned operator, no general write grant',()=>{assert.equal(can(v),true);assert.equal(canExecuteApprovedPilotWrite(v),false);assert.equal(scope(v.scope,PILOT_WRITE_EXPIRES),false);for(const patch of [{scope:'DEV-3:Esr6lv1PZcWFmBQb9eW6'},{scope:undefined},{now:PILOT_WRITE_EXPIRES},{operators:[]},{operators:[op,op]},{operators:[{...op,active:false}]},{operators:[{...op,readSourceCategories:['support']}]},{intent:{...intent,key:'DEV-3'}},{intent:{...intent,transitionId:'11'}},{intent:{...intent,expectedState:'DONE'}},{intent:{...intent,identity:{...identity}}}])assert.equal(can({...v,...patch}),false);const other={...identity,uid:'other'};assert.equal(can({...v,identity:other,operators:[{...op,...other}],intent:{...intent,identity:other}}),false);});
