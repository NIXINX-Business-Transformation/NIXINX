// Candidate for the Commercial adapter. The trusted caller supplies the mapping
// and per-case targets after authorization. This module performs no I/O.
const stages = ['prospect', 'contact', 'opportunity', 'proposal', 'client', 'not_converted'];
const prefix = 'nixinx-crm-stage-';

export function createCommercialStageMapping(labelsByStage) {
 if (!labelsByStage || typeof labelsByStage !== 'object' || Array.isArray(labelsByStage) ||
     Object.keys(labelsByStage).length !== stages.length) {
  throw Error('CRM_STAGE_MAPPING_INVALID');
 }
 const byLabel = new Map();
 const byStage = new Map();
 for (const stage of stages) {
  const label = labelsByStage[stage];
  if (!Object.hasOwn(labelsByStage, stage) || typeof label !== 'string' ||
      !/^nixinx-crm-stage-[a-z0-9][a-z0-9-]{0,47}$/.test(label) || byLabel.has(label)) {
   throw Error('CRM_STAGE_MAPPING_INVALID');
  }
  byLabel.set(label, stage);
  byStage.set(stage, label);
 }

 function read(labels) {
  if (!Array.isArray(labels)) throw Error('CRM_STAGE_UNAVAILABLE');
  let current = null;
  for (const label of labels) {
   if (typeof label !== 'string') throw Error('CRM_STAGE_UNAVAILABLE');
   if (!label.toLowerCase().startsWith(prefix)) continue;
   if (!byLabel.has(label) || current !== null) throw Error('CRM_STAGE_UNAVAILABLE');
   current = byLabel.get(label);
  }
  return current;
 }

 function plan({labels, expected, target, allowedTargets} = {}) {
  if (!byStage.has(target) || !Array.isArray(allowedTargets) || !allowedTargets.includes(target)) {
   return {status: 'DENIED'};
  }
  const current = read(labels);
  if (current !== expected) return {status: 'CONFLICT'};
  if (current === target) return {status: 'UNCHANGED'};
  const edits = [];
  if (current !== null) edits.push({remove: byStage.get(current)});
  edits.push({add: byStage.get(target)});
  return {status: 'PLANNED', update: {labels: edits}};
 }

 // Compare a fresh, authorized Jira read with the immutable issue id and target.
 // An observed match alone does not identify the writer of the change.
 function matchesReadback({issueId, target, issue} = {}) {
  if (typeof issueId !== 'string' || !issueId.trim() || issue?.id !== issueId || !byStage.has(target)) {
   return false;
  }
  return read(issue.fields?.labels) === target;
 }

 return Object.freeze({read, plan, matchesReadback});
}
