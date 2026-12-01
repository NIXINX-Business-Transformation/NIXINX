export const PILOT_WRITE_EXPIRES:number;
export function isApprovedPilotWriteScope(value:unknown,now?:number):boolean;
export function canExecuteApprovedPilotWrite(context:{scope:unknown;identity:unknown;operators:unknown;intent:unknown;now?:number}):boolean;
