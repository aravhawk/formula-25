// Xbox and PlayStation pads on any slot, read in the standard layout whatever the browser reports.
import {dualsense,type TriggerEffects} from './dualsense.ts';
import {assignedWheel,controllers} from './wheel-input.ts';
const names={
  xbox:{l3:'LS',r3:'RS',south:'A',east:'B',west:'X',north:'Y',l1:'LB',r1:'RB',l2:'LT',r2:'RT',select:'View',start:'Menu',stick:'L stick',dpad:'D-pad',up:'D-pad ↑',down:'D-pad ↓',right:'D-pad →',left:'D-pad ←'},
  ps:{l3:'L3',r3:'R3',south:'✕',east:'○',west:'□',north:'△',l1:'L1',r1:'R1',l2:'L2',r2:'R2',select:'Create',start:'Options',stick:'L stick',dpad:'D-pad',up:'D-pad ↑',down:'D-pad ↓',right:'D-pad →',left:'D-pad ←'}
};
export type PadFamily=keyof typeof names;
export type PadLabels=(typeof names)[PadFamily];
export interface PadState {
  pad:Gamepad;
  family:PadFamily;
  buttons:number[];
  x:number;
  y:number;
  busy?:boolean;
}
export interface Rumble {
  strong?:number;
  weak?:number;
  left?:number;
  right?:number;
  triggers?:TriggerEffects;
}
export const padFamily=(id:string):PadFamily=>/054c|sony|dualsense|dualshock|playstation/i.test(id)?'ps':'xbox';
export const padLabels=(family:PadFamily)=>names[family]||names.xbox;
// Take up stick drift near the centre and reach full lock just short of the rim.
export const stick=(v:number,dead=.08)=>Math.abs(v)<=dead?0:Math.sign(v)*Math.min(1,(Math.abs(v)-dead)/(.98-dead));
// Layouts of pads the browser leaves unmapped: raw button order, analogue trigger axes and the D-pad.
const raw={
  ps:{buttons:[1,2,0,3,4,5,6,7,8,9,10,11],triggers:[3,4],hat:9,home:12},
  xbox:{buttons:[0,1,2,3,4,5,,,6,7,9,10],triggers:[2,5],cross:[6,7],home:8}
};
const value=(button:GamepadButton|undefined)=>button?button.value||+button.pressed:0;
// A trigger axis rests at −1 but reads 0 until it first moves, so `moved` records the axes seen off zero.
export function readPad(pad:Gamepad,moved:Set<number>=new Set()):PadState{
  const family=padFamily(pad.id),axes=pad.axes,layout=pad.mapping!=='standard'&&axes.length>=6?raw[family]:null;
  const buttons=Array.from({length:17},(_,i)=>value(pad.buttons[layout?layout.buttons[i]!:i]));
  if(layout){
    layout.triggers.forEach((axis,i)=>{
      if(axes[axis])moved.add(axis);
      if(moved.has(axis))buttons[6+i]=(axes[axis]+1)/2;
    });
    if('cross' in layout){
      const [x,y]=layout.cross.map(axis=>axes[axis]||0);
      buttons[12]=+(y<-.5);buttons[13]=+(y>.5);buttons[14]=+(x<-.5);buttons[15]=+(x>.5);
    }else{
      // A hat switch steps clockwise from −1 at the top in sevenths. Its rest value is above 1.
      const hat=axes[layout.hat],at=(from:number,to:number)=>+(!!hat&&hat>=from&&hat<=to);
      buttons[12]=at(-1,-.7)||at(.95,1);buttons[15]=at(-.75,-.1);buttons[13]=at(-.2,.45);buttons[14]=at(.4,1);
    }
    buttons[16]=value(pad.buttons[layout.home]);
  }
  return {pad,family,buttons,x:axes[0]||0,y:axes[1]||0};
}
const seen=new Map<number,Set<number>>();let slot=-1,shaking=false;
globalThis.addEventListener?.('gamepaddisconnected',event=>seen.delete(event.gamepad.index));
// Prefer deliberate presses, then light driving inputs. Keep the current pad on ties.
export function activePad(pads=controllers()){
  let chosen=null,priority=-1;
  for(const pad of pads){
    if(!pad||pad.connected===false||pad.buttons.length<4||pad.axes.length<2)continue;
    // A released wheel pedal often reads ±1. Interpreting it as the
    // left stick would scroll the garage before the driver can calibrate.
    if(assignedWheel(pad)||pad.mapping!=='standard'&&/wheel|pedals?|fanatec|G(?:25|27|29|920|923)\b|T(?:150|248|300|500)\b/i.test(pad.id))continue;
    if(!seen.has(pad.index))seen.set(pad.index,new Set());
    const state=readPad(pad,seen.get(pad.index));
    state.busy=state.buttons.some(v=>v>.5)||Math.abs(state.x)>.5||Math.abs(state.y)>.5;
    // Match the race's steering and pedal dead zones without triggering menu navigation.
    const driving=stick(state.x)||state.buttons[6]>=.04||state.buttons[7]>=.04;
    const rank=state.busy?2:driving?1:0;
    if(rank>priority||rank===priority&&pad.index===slot){chosen=state;priority=rank;}
  }
  slot=chosen?chosen.pad.index:-1;
  return chosen;
}
// Heavy and light motors carry layered road feel; supported Xbox pads add trigger motors.
// A DualSense opened over WebHID takes the same mix, plus the adaptive trigger effects in `triggers`.
export function rumble(pad:Gamepad|null|undefined,{strong=0,weak=0,left=0,right=0,triggers}:Rumble={}){
  if(pad&&dualsense.ready&&padFamily(pad.id)==='ps'){dualsense.send({strong,weak},triggers);return;}
  const motor=pad?.vibrationActuator as (GamepadHapticActuator & {effects?:readonly string[]})|undefined;
  if(!motor)return;
  try{
    if([strong,weak,left,right].every(value=>(Number.isFinite(value)?value:0)<.03)){if(shaking){shaking=false;motor.reset?.()?.catch?.(()=>{});}return;}
    shaking=true;
    const params={duration:120,startDelay:0,strongMagnitude:clampMotor(strong),weakMagnitude:clampMotor(weak),leftTrigger:clampMotor(left),rightTrigger:clampMotor(right)};
    const effect=(left>.03||right>.03)&&motor.effects?.includes('trigger-rumble')?'trigger-rumble':'dual-rumble';
    motor.playEffect(effect,params)?.catch?.(()=>{});
  }catch{}
}
const clampMotor=(value:number)=>Math.min(1,Math.max(0,Number.isFinite(value)?value:0));
