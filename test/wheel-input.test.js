import test from 'node:test';
import assert from 'node:assert/strict';
import {WheelInput,wheelLabel,clearWheelButton,assignedWheel,bindWheelButton,movement,neutral,pressedButton,validWheel} from '../src/wheel-input.ts';
import {activePad} from '../src/gamepad.ts';
import {Drive,FIXED_STEP} from '../src/physics.ts';
import {RB21} from '../src/data.ts';
import {Circuit} from '../src/circuit.ts';
import {setupCircuit} from '../src/racing.ts';
import {readFileSync} from 'node:fs';

const device=(id,axes,index=0)=>({id,axes,index,mapping:'',connected:true,buttons:Array.from({length:14},()=>({value:0}))});
const steering={id:'USB Wheel',type:'axes',index:0,rest:.02,left:.88,end:-.91};
const throttle={id:'USB Pedals',type:'axes',index:1,rest:1,end:-1};
const brake={id:'USB Pedals',type:'axes',index:0,rest:-1,end:.74};
const setup=()=>({steering,throttle,brake,buttons:{}});
const near=(a,b)=>assert(Math.abs(a-b)<.015,a+' vs '+b);

test('Wheel calibration learns reversed steering and separate inverted pedals without assuming slot order',()=>{
  const rim=device('USB Wheel',[.02,0]),pedals=device('USB Pedals',[-1,1],1);
  const pads=[rim,pedals],rest=neutral(pads);
  const profile={buttons:{}};
  assert.equal(movement(rest,pads,'left',profile),null);
  rim.axes[0]=.88;
  const l=movement(rest,pads,'left',profile);
  profile.steering={...l,left:l.end};
  assert.equal(movement(rest,pads,'right',profile),null);
  rim.axes[0]=-.91;
  profile.steering.end=movement(rest,pads,'right',profile).end;
  pedals.axes[1]=-1;profile.throttle=movement(rest,pads,'throttle',profile);
  pedals.axes[1]=1;pedals.axes[0]=.74;
  profile.brake=movement(rest,pads,'brake',profile);
  assert.deepEqual(profile,setup());assert(validWheel(profile));
  assert(assignedWheel(pedals,profile));assert(assignedWheel(rim,profile));
  const input=new WheelInput(profile);
  assert.deepEqual(input.read(pads),{steer:1,throttle:0,brake:1,buttons:{}});
  rim.axes[0]=.45;rim.index=4;pedals.axes=[-.13,0];
  const half=input.read([pedals,rim]);near(half.steer,-.5);near(half.throttle,.5);near(half.brake,.5);
  assert.equal(input.read([rim]),null);
  pedals.axes=[0,0];
  assert.equal(input.read([pedals,rim]).throttle,0);
  assert.equal(input.read([pedals,rim]).brake,0);
});

test('Opposite halves of a shared pedal axis can be mapped without engaging both pedals',()=>{
  const rim=device('USB Wheel',[.02,0]),pads=[rim],rest=neutral(pads),p=setup();
  rim.axes[1]=1;p.throttle=movement(rest,pads,'throttle',p);
  assert.equal(movement(rest,pads,'brake',p),null);
  rim.axes[1]=-.98;p.brake=movement(rest,pads,'brake',p);
  assert(validWheel(p));
  const driver=new WheelInput(p);
  for(const n of [-1,-.2,0,.015,.38,1]){
    rim.axes[1]=n;
    const s=driver.read(pads);
    assert.equal(s.throttle*s.brake,0);
    assert.equal(s.throttle>0,n>.025);
    assert.equal(s.brake>0,n<-.025);
  }
  assert.equal(activePad([rim]),null);
});

test('Analogue buttons work as pedals and pressing a paddle never binds the pedal',()=>{
  const pad=device('USB Wheel',[.02,1]),pads=[pad],rest=neutral(pads),p=setup();
  pad.buttons[0].value=.98;p.throttle=movement(rest,pads,'throttle',p);
  pad.buttons[0].value=0;pad.buttons[1].value=.93;p.brake=movement(rest,pads,'brake',p);
  assert(validWheel(p));assert.equal(pressedButton(pads,p),null);
  pad.buttons[2].value=1;
  const b=pressedButton(pads,p);
  bindWheelButton(p,'up',b);bindWheelButton(p,'down',b);
  assert.deepEqual(new WheelInput(p).read(pads).buttons,{down:true});
  const previous=neutral(pads);
  assert.equal(pressedButton(pads,p,previous),null);
  pad.buttons[4].value=1;
  assert.equal(pressedButton(pads,p,previous).index,4);
  assert.equal(new WheelInput(p).read(pads).brake,1);
});

test('Rim labels follow remapped controls and a reassigned pedal cannot also change brake bias',()=>{
  const p=setup(),dial={id:'USB Pedals',type:'buttons',index:9};
  bindWheelButton(p,'biasRear',dial);
  assert.equal(wheelLabel('biasRear',',',p),'B10');
  assert.equal(wheelLabel('biasFront','.',p),'.');
  assert(validWheel(p));
  p.throttle={...dial,rest:0,end:1};
  assert(!validWheel(p));
  clearWheelButton(p,p.throttle);
  assert(validWheel(p));
  assert.equal(wheelLabel('biasRear',',',p),',');
});

test('Broken calibration data and an unplugged wheel leave other controls available',()=>{
  const p=setup();
  for(const broken of [null,{}, {...p,brake:throttle},{...p,steering:{...steering,left:0}},
    {...p,throttle:{...throttle,end:NaN}}, {...p,buttons:{other:brake}}])assert(!validWheel(broken));
  assert.equal(new WheelInput(p).read([]),null);
  assert.equal(new WheelInput(null).read([device('USB Wheel',[.3,0])]),null);
});

test('In direct mode a calibrated rim keeps a fixed steering ratio at racing speed',()=>{
  const json=x=>JSON.parse(readFileSync(new URL('../public/season/'+x+'.json',import.meta.url)));
  const track=setupCircuit(new Circuit(json('16')),json('calendar')[15]);
  const angle=(speed,wheel)=>{
    const d=new Drive(track,RB21);d.speed=speed;d.assists.steer=false;
    for(let k=0;k<10;k++)d.step(FIXED_STEP,{wheel,steer:.2});
    return d.delta;
  };
  assert.equal(angle(12,true),angle(87,true));near(angle(87,true),.08);
  assert(angle(87,false)<angle(12,false));
});
