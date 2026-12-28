import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,setupCircuit} from '../src/racing.ts';
import {World} from '../src/world.ts';
import {dualsense} from '../src/dualsense.ts';
import {updateHud} from '../src/hud.ts';

// A controllable animation queue and delayed renderer keep the lifecycle
// tests independent of display cadence and GPU availability.
class Element extends EventTarget{
  dataset={};
  classList={add(){},toggle(){}};
  childNodes=[];
  clientWidth=640;
  clientHeight=360;
  setAttribute(){}
  replaceChildren(...nodes){this.childNodes=nodes;}
  querySelector(){return Object.assign(new Element(),{parentElement:new Element()});}
  querySelectorAll(){return [];}
}
class Button extends Element{}
const elements=new Map(),frames=new Set();
const element=id=>{
  if(!elements.has(id))elements.set(id,new Button());
  return elements.get(id);
};
globalThis.window=new EventTarget();
globalThis.document=Object.assign(new EventTarget(),{
  documentElement:new Element(),getElementById:element,createElement:()=>new Element(),
  querySelectorAll:()=>[element('up')],querySelector:()=>null
});
globalThis.HTMLButtonElement=Button;
globalThis.addEventListener=window.addEventListener.bind(window);
globalThis.matchMedia=()=>({matches:false});
globalThis.requestAnimationFrame=fn=>{const frame={fn};frames.add(frame);return frame;};
globalThis.cancelAnimationFrame=frame=>frames.delete(frame);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
const {Session}=await import('../src/session.ts');
const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);
function renderer(game){
  return {game,backend:'WebGL',resizes:0,disposals:0,
    resize(){this.resizes++;},dispose(){this.disposals++;}};
}
function setup(t){
  document.hidden=false;
  element('up').dataset.shift='1';
  const game=new GrandPrix(track,event),world=renderer(game);
  const session=new Session(game,{pause(){},save(){}},world,{resize(){}});
  t.after(()=>{if(session.active)session.dispose();frames.clear();});
  return session;
}
function recover(t,session){
  const ready=Promise.withResolvers(),replacement=renderer(session.game);
  t.mock.method(World,'create',async root=>{
    await ready.promise;
    root.replaceChildren('replacement');
    return replacement;
  });
  const pending=session.restoreGraphics();
  return {replacement,async finish(){ready.resolve();await pending;}};
}

test('A late context recovery cannot remove the next session’s viewport or dispose the old world twice',async t=>{
  const s=setup(t),old=s.world,recovery=recover(t,s);
  s.dispose();
  element('viewport').replaceChildren('next race');
  await recovery.finish();
  assert.deepEqual(element('viewport').childNodes,['next race']);
  assert.equal(old.disposals,1);
  assert.equal(recovery.replacement.disposals,1);
  assert.equal(frames.size,0);
});

test('Restart and resume during graphics recovery bind one frame loop to the new race',async t=>{
  const s=setup(t),old=s.world,recovery=recover(t,s);
  window.dispatchEvent(new Event('resize'));
  s.restart();s.resume();
  await recovery.finish();
  assert.equal(frames.size,1);
  assert.equal(old.resizes,1,'no resize after disposal');
  assert.equal(s.world.game,s.game);
  assert.equal(s.world.resizes,1);
  assert.deepEqual(element('viewport').childNodes,['replacement']);
  s.pause();assert.equal(frames.size,0);
});

test('A race loading into a hidden tab stays paused until the driver resumes',t=>{
  const s=setup(t);
  document.hidden=true;
  s.resume();
  assert(s.paused);
  assert.equal(frames.size,0);
  document.hidden=false;
  s.resume();
  assert.equal(frames.size,1);
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  assert(s.paused);
  assert.equal(frames.size,0);
});

test('Input handoffs and graphics recovery release DualSense triggers between feedback updates',async t=>{
  const reports=[];
  await dualsense.open({opened:true,collections:[],async sendReport(id,data){reports.push(data[10]);}});
  t.mock.getter(dualsense,'supported',()=>true);
  const pad=(id,index)=>({id,index,mapping:'standard',axes:[0,0],buttons:Array(17).fill({value:0})});
  const sony=pad('DualSense',0),xbox=pad('Xbox',1);
  navigator.getGamepads=()=>[sony,xbox];
  t.after(()=>{delete navigator.getGamepads;dualsense.device=null;});
  const s=setup(t);
  s.world.render=()=>{};s.cockpit.draw=()=>{};
  s.hudAfter=Infinity;s.lastLights=s.game.lights;s.lastClutch=s.game.player.clutchHeld;
  s.resume();
  sony.axes[0]=.3;s.frame(100);
  sony.axes[0]=0;window.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyW'}));
  s.frame(110);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reports,[0x21,0x05]);
  sony.axes[0]=.3;s.frame(140);
  sony.axes[0]=0;xbox.axes[0]=.3;s.frame(150);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reports,[0x21,0x05,0x21,0x05]);
  xbox.axes[0]=0;sony.axes[0]=.3;s.frame(180);
  const recovery=recover(t,s);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reports.slice(4),[0x21,0x05]);
  await recovery.finish();
});

test('Polling a missing driving pad pauses once even with a spare connected',t=>{
  const s=setup(t);
  const pad=(index,x)=>({id:'Xbox',index,mapping:'standard',axes:[x,0],buttons:Array(17).fill({value:0})});
  const driver=pad(0,.4),spare=pad(1,0);
  let pads=[driver,spare];
  navigator.getGamepads=()=>pads;
  t.after(()=>{delete navigator.getGamepads;});
  s.resume();
  assert(s.inputs().steer>0);
  pads=[null,spare];
  s.inputs();
  assert(s.paused&&s.padLost);
  s.resume();
  assert.equal(s.inputs().steer,0);
  window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'),{gamepad:driver}));
  assert(!s.paused);
});

test('Race map scales its backing store on resize and HUD changes, including high DPI',t=>{
  const s=setup(t),map=element('raceMap'),width=map.clientWidth;
  t.after(()=>{map.clientWidth=width;delete window.devicePixelRatio;});
  window.devicePixelRatio=2;
  map.clientWidth=461;s.resize();
  assert.deepEqual([map.width,map.height],[960,594]);
  map.clientWidth=191;s.setHud('compact');
  assert.deepEqual([map.width,map.height],[640,396]);
  map.clientWidth=0;s.setHud('wheel');
  assert.equal(map.width,640);
  map.clientWidth=114;s.setHud('full');
  assert.deepEqual([map.width,map.height],[320,198]);
});

test('Full and Compact refresh the circuit map after HUD changes, including a return from Wheel only',t=>{
  const s=setup(t),draw=t.mock.method(track,'drawMap',()=>{});
  for(const id of ['energy','tyres'])element(id).style={setProperty(){}};
  for(const id of ['sectorBars','traffic','startLights'])element(id).children=Array.from({length:5},()=>new Element());
  s.game.state='race';
  for(const [i,display] of ['full','compact','wheel','full'].entries()){
    assert.equal(s.display,display);
    s.game.player.distance=100*i;
    updateHud(s,'Space');
    assert.equal(draw.mock.callCount(),[1,2,2,3][i]);
    if(display!=='wheel'){
      const [canvas,distance,,cars]=draw.mock.calls.at(-1).arguments;
      assert.equal(canvas,element('raceMap'));
      assert.equal(distance,100*i);assert.equal(cars,s.game.ai);
    }
    s.cycleHud();
  }
});

test('Keyboard activation shifts once and a pointer click does not shift twice',t=>{
  const s=setup(t),up=element('up'),shift=t.mock.method(s.game.player,'shift',()=>true);
  s.resume();
  up.dispatchEvent(Object.assign(new Event('click'),{detail:0}));
  assert.equal(shift.mock.callCount(),1);
  up.dispatchEvent(new Event('pointerdown'));
  up.dispatchEvent(Object.assign(new Event('click'),{detail:1}));
  assert.equal(shift.mock.callCount(),2);
  s.dispose();
  up.dispatchEvent(Object.assign(new Event('click'),{detail:0}));
  assert.equal(shift.mock.callCount(),2);
});

test('Space activates a focused HUD button without engaging DRS, and still drives on the track',t=>{
  const s=setup(t);
  s.resume();
  const press=target=>{
    const event=Object.assign(new Event('keydown',{cancelable:true}),{code:'Space'});
    Object.defineProperty(event,'target',{value:target});
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(press(element('hudButton')),false);
  assert(!s.keys.has('Space'));
  assert.equal(press(document),true);
  assert(s.keys.has('Space'));
  s.pause();assert.equal(s.keys.size,0);
});

test('Disposing a superseded rear view cannot reveal the canvas mirrors under another GPU session',async t=>{
  const {RearView}=await import('../src/rear-view.ts');
  const mirror={classList:{contains:()=>false},style:{opacity:'0'}};
  t.mock.method(document,'querySelectorAll',()=>[mirror]);
  const stale=new RearView();
  stale.dispose();
  assert.equal(mirror.style.opacity,'0');
});
