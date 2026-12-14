import {clamp,read,write} from './data.ts';

export const wheelActions={
  down:'Shift down',up:'Shift up',drs:'Clutch / DRS',boost:'ERS',
  mirrors:'Mirrors',page:'Wheel display',pit:'Pit call',tyre:'Next tyres',pause:'Pause',
  biasRear:'Bias rear',biasFront:'Bias front',reverse:'Reverse'
};
export type WheelAction=keyof typeof wheelActions;
export interface Control { id:string; index:number; type:'axes'|'buttons' }
interface Analog extends Control { rest:number; end:number }
export interface WheelProfile {
  steering:Analog & {left:number};
  throttle:Analog;
  brake:Analog;
  buttons:Partial<Record<WheelAction,Control>>;
}
export type WheelDraft=Partial<WheelProfile> & Pick<WheelProfile,'buttons'>;
export type Neutral=ReturnType<typeof neutral>[number];
type Device=Gamepad|Neutral;

export function wheelLabel(key:WheelAction,fallback:string,profile=wheelProfile){
  const binding=profile?.buttons[key];
  return binding?'B'+(binding.index+1):fallback;
}
export function controllers(){
  try{return Array.from(navigator.getGamepads?.()||[]).filter((p):p is Gamepad=>!!p&&p.connected!==false);}
  catch{return [];}
}
const buttonValue=(b:GamepadButton|number|undefined)=>typeof b==='number'?b:b?.value??Number(!!b?.pressed);
const validAxis=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=-1&&n<=1;
const isRecord=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object';
const validKey=(b:unknown):b is Control=>isRecord(b)&&typeof b.id==='string'&&typeof b.index==='number'&&Number.isInteger(b.index)&&b.index>=0&&
  (b.type==='axes'||b.type==='buttons');
const analog=(b:unknown):b is Analog=>validKey(b)&&'rest' in b&&'end' in b&&validAxis(b.rest)&&validAxis(b.end)&&Math.abs(b.end-b.rest)>=.18;
const same=(a:Control,b:Control)=>a.id===b.id&&a.index===b.index&&a.type===b.type;
export function validWheel(profile:unknown):profile is WheelProfile{
  if(!isRecord(profile))return false;
  const {steering:w,throttle:t,brake:b,buttons}=profile;
  return analog(w)&&w.type==='axes'&&'left' in w&&validAxis(w.left)&&Math.abs(w.left-w.rest)>=.18&&
    (w.end-w.rest)*(w.left-w.rest)<0&&analog(t)&&analog(b)&&!same(w,t)&&!same(w,b)&&
    (!same(t,b)||(b.end-b.rest)*(t.end-t.rest)<0)&&
    !!buttons&&typeof buttons==='object'&&!Array.isArray(buttons)&&
    Object.entries(buttons).every(([key,v])=>Object.hasOwn(wheelActions,key)&&validKey(v)&&v.type==='buttons'&&
      !same(v,t)&&!same(v,b));
}
function load(){
  const profile=read<unknown>('wheel',null);
  return validWheel(profile)?profile:null;
}
export let wheelProfile=load();
export function saveWheel(value:WheelDraft|null){
  if(value!==null&&!validWheel(value)||!write('wheel',value))return false;
  wheelProfile=value;
  return true;
}
export function assignedWheel(pad:Gamepad,profile=wheelProfile){
  return !!profile&&(profile.steering.id===pad.id||profile.brake.id===pad.id||profile.throttle.id===pad.id||
    Object.values(profile.buttons).some(control=>control.id===pad.id));
}

// Browser slots can change after reconnecting. Remember the device ID
// and the measured endpoints instead of assuming a vendor axis layout.
export function neutral(pads:Gamepad[]){
  return pads.map(p=>({id:p.id,axes:Array.from(p.axes),buttons:Array.from(p.buttons,buttonValue)}));
}
function value(pads:Device[],b:Control){
  const device=pads.find(p=>p?.id===b.id&&(!('connected' in p)||p.connected!==false));
  const v=device?.[b.type]?.[b.index];
  return v==null?null:buttonValue(v);
}
export function movement(rest:Neutral[],pads:Gamepad[],key:string,profile:WheelDraft):Analog|null{
  let best=null,amount=.18;
  for(const pad of rest){
    for(const type of ['axes','buttons'] as const){
      if(key==='left'&&type!=='axes')continue;
      const inputs=pad[type];
      for(let index=0;index<inputs.length;index++){
        const ref={id:pad.id,type,index,rest:inputs[index]};
        if(key==='right'&&!same(ref,profile.steering!))continue;
        if((key==='throttle'||key==='brake')&&same(ref,profile.steering!))continue;
        const end=value(pads,ref);
        if(!validAxis(end))continue;
        const delta=end-ref.rest;
        if(!validAxis(ref.rest)||Math.abs(delta)<amount)continue;
        if(key==='right'&&delta*(profile.steering!.left-ref.rest)>=0)continue;
        if(key==='brake'&&same(ref,profile.throttle!)&&delta*(profile.throttle!.end-ref.rest)>=0)continue;
        best={...ref,end};amount=Math.abs(delta);
      }
    }
  }
  return best;
}

export function pressedButton(pads:Gamepad[],profile:WheelDraft,previous:Neutral[]=[]){
  for(const p of pads)for(let i=0;i<p.buttons.length;i++){
    const b:Control={id:p.id,index:i,type:'buttons'};
    if(buttonValue(p.buttons[i])>.6&&(value(previous,b)??0)<=.6&&!same(b,profile.throttle!)&&!same(b,profile.brake!))return b;
  }
  return null;
}
// Pedals can be analogue buttons. Clear old assignments on the same
// input when recalibrating pedals or rebinding a paddle.
export function clearWheelButton(profile:WheelDraft,control:Control){
  for(const [other,b] of Object.entries(profile.buttons))if(same(control,b))delete profile.buttons[other as WheelAction];
}
export function bindWheelButton(profile:WheelDraft,key:WheelAction,control:Control){
  clearWheelButton(profile,control);
  profile.buttons[key]=control;
}
const scale=(value:number,dead:number)=>clamp((value-dead)/(1-dead),0,1);
export class WheelInput{
  profile:WheelProfile|null;
  awake=new Set<Analog>();
  constructor(profile=wheelProfile){
    this.profile=profile;
  }
  read(pads:Gamepad[]){
    const p=this.profile;
    if(!p)return null;
    const w=p.steering,x=value(pads,w),gas=value(pads,p.throttle),brake=value(pads,p.brake);
    if(!validAxis(x)||!validAxis(gas)||!validAxis(brake)){
      this.awake.clear();return null;
    }
    const pedal=(input:Analog,v:number)=>{
      // Some raw axes report zero before their first event. On an
      // inverted pedal that would look like a half-pressed accelerator.
      if(v!==0||Math.abs(input.rest)<.25||input.type==='buttons')this.awake.add(input);
      return this.awake.has(input)?scale((v-input.rest)/(input.end-input.rest),.025):0;
    };
    const buttons:Partial<Record<WheelAction,boolean>>={};
    for(const [key,b] of Object.entries(p.buttons))buttons[key as WheelAction]=(value(pads,b)??0)>.5;
    const steer=(x-w.rest)/(w.end-w.rest)>0?scale((x-w.rest)/(w.end-w.rest),.006):
      -scale((x-w.rest)/(w.left-w.rest),.006);
    return {steer:steer||0,throttle:pedal(p.throttle,gas),brake:pedal(p.brake,brake),buttons};
  }
}
