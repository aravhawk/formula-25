import {proximity,brakingCue} from './race-guide.js';
import {FirstDrive} from './first-drive.js';
import {MotorAudio} from './audio.js';
import {DriverView} from './driver-view.js';
import {Cockpit} from './cockpit.js';
import {updateMirrors} from './mirrors.js';
import {graphicsPrefs} from './graphics.js';
import {World} from './world.js';
import {STEP,tyreColor} from './racing.js';
import {clamp,formatTime,read} from './data.js';
import {input,noteDevice,fullscreen} from './menu.js';
import {activePad,padLabels,rumble,stick} from './gamepad.js';
import {Haptics} from './haptics.js';
import {Triggers} from './triggers.js';
import {dualsense} from './dualsense.js';
import {wrap} from './physics.js';
export const audio=new MotorAudio();
const $=id=>document.getElementById(id);
// The HUD refreshes twelve times a second. Touch the page only when a value changes.
const shown=new Map();
const put=(id,value,key='textContent')=>{if(shown.get(id)!==value){shown.set(id,value);$(id)[key]=value;}};
const keyFor={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'throttle',KeyW:'throttle',ArrowDown:'brake',KeyS:'brake',ShiftLeft:'boost',ShiftRight:'boost',Space:'drs'};
// Virtual keyboards may send a key without a physical scan code.
function driveKey({code,key}){
  if(code&&code!=='Unidentified')return code;
  if(key===' ')return 'Space';
  if(key==='Shift')return 'ShiftLeft';
  return /^[a-z]$/i.test(key)?'Key'+key.toUpperCase():key;
}
export class Session{
  static async create(game,hooks){
    const cockpit=await Cockpit.create();
    const world=await World.create($('viewport'),game);
    return new Session(game,hooks,world,cockpit);
  }
  constructor(game,hooks,world,cockpit){
    this.game=game;this.hooks=hooks;this.world=world;this.cockpit=cockpit;this.eye=new DriverView(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.pose=Object.create(game.player);
    this.before={distance:game.player.distance,heading:game.player.heading,offset:game.player.offset};
    const level=read('vibration','strong');
    this.line=true;this.keys=new Set();this.heldActions=new Set();this.touches=new Map();this.lastButtons=null;this.haptics=level==='off'?null:new Haptics(level);this.triggers=read('triggers','on')==='on'&&dualsense.supported?new Triggers(level==='off'?'on':level):null;this.abort=new AbortController();
    this.phase='driving';this.nextSave=0;this.paused=true;this.active=true;this.previous=0;this.acc=0;this.hudAfter=0;this.shakeAfter=0;this.held=0;this.restored=false;shown.clear();this.readout=read('readout','off')==='on';
    const on=(target,type,callback)=>target.addEventListener(type,callback,{signal:this.abort.signal});
    on(window,'resize',()=>this.resize());on(window,'blur',()=>this.pause());
    on(document,'visibilitychange',()=>{if(document.hidden){if(this.paused)this.hooks.save(this,true);else this.pause();}});
    on(window,'pagehide',()=>this.hooks.save(this,true));
    on(document,'freeze',()=>this.hooks.save(this,true));
    on(window,'keydown',event=>{
      if(this.paused||!this.active||document.querySelector('dialog[open]'))return;
      const key=driveKey(event);
      if(keyFor[key]){event.preventDefault();this.keys.add(key);}
      if(event.repeat)return;
      if(key==='Escape'||key==='KeyP'){event.preventDefault();this.pause();}
      if(key==='KeyR')game.player.toggleReverse();
      if(key==='KeyQ')game.player.shift(-1);if(key==='KeyE')game.player.shift(1);
      if(key==='KeyB')game.requestPit();if(key==='KeyT')game.pickTyre();
      if(key==='KeyL')this.line=!this.line;
      if(key==='KeyH')this.toggleHelp();
      if(key==='KeyF')fullscreen();
    });
    on(window,'keyup',event=>this.keys.delete(driveKey(event)));
    // A pad that drops its Bluetooth link mid-corner stops the race instead of the car coasting on.
    on(window,'gamepaddisconnected',event=>{if(input.device==='pad'&&event.gamepad.index===this.pad?.index){this.padLost=true;this.pause();}});
    for(const b of document.querySelectorAll('[data-drive]')){
      on(b,'pointerdown',e=>{b.setPointerCapture(e.pointerId);this.touches.set(e.pointerId,b.dataset.drive);});
      on(b,'lostpointercapture',e=>this.touches.delete(e.pointerId));
      on(b,'pointerup',e=>this.touches.delete(e.pointerId));
    }
    on($('pause'),'click',()=>this.pause());
    $('startLights').replaceChildren(...Array.from({length:5},()=>document.createElement('i')));
    $('hudVenue').textContent=game.event.city.toUpperCase();this.help=null;$('keys').classList.add('show');$('race').hidden=false;$('garage').hidden=true;
    if(game.practice){
      this.training=new FirstDrive();$('coach').hidden=false;
      on($('endPractice'),'click',()=>this.endPractice());
      $('radio').hidden=true;
    }
    this.resize();this.frame=this.frame.bind(this);
  }
  // The control card shows itself on the grid and for the opening seconds. H pins or hides it.
  toggleHelp(){this.help=!$('keys').classList.contains('show');$('keys').classList.toggle('show',this.help);}
  endPractice(){
    cancelAnimationFrame(this.frameId);audio.silence();rumble(this.pad);this.paused=true;
    this.phase='briefing';this.keys.clear();this.touches.clear();this.hooks.save(this,true);this.hooks.briefing(this);
  }
  resize(){
    const w=$('race').clientWidth,h=$('race').clientHeight;
    if(w&&h){this.world.resize(w,h);this.cockpit.resize(w,h);}
  }
  inputs(){
    const held=this.heldActions;
    held.clear();
    for(const key of this.keys)held.add(keyFor[key]);
    for(const action of this.touches.values())held.add(action);
    const pad=activePad(),v=i=>pad?.buttons[i]||0,pedal=i=>v(i)<.04?0:v(i);
    this.pad=pad?.pad;
    if(pad){const pressed=pad.buttons.map(value=>value>.5);
      // Buttons still held from the pause menu are not new presses.
      const hit=i=>pressed[i]&&this.lastButtons&&!this.lastButtons[i];
      if(hit(4))this.game.player.shift(-1);if(hit(5))this.game.player.shift(1);
      if(hit(2))this.game.requestPit();if(hit(3))this.game.pickTyre();if(hit(8))this.toggleHelp();if(hit(9))this.pause();
      if(hit(12))this.line=!this.line;if(hit(13))this.game.player.toggleReverse();
      // Light steering or a feathered pedal drives the car, so it counts as using the pad.
      if(pad.busy||stick(pad.x)||pedal(6)||pedal(7))noteDevice('pad',pad.family);
      this.lastButtons=pressed;}
    const steer=Number(held.has('right'))-Number(held.has('left'))+stick(pad?.x||0);
    return {digital:held.has('right')||held.has('left'),steer:clamp(steer,-1,1),throttle:Math.max(+held.has('throttle'),pedal(7)),brake:Math.max(+held.has('brake'),pedal(6)),
      boost:held.has('boost')||v(0)>.5,drs:held.has('drs')||v(1)>.5};
  }
  pause(){if(this.paused||!this.active||this.game.state==='finished')return;
    this.paused=true;cancelAnimationFrame(this.frameId);this.keys.clear();this.touches.clear();audio.silence();rumble(this.pad);this.hooks.pause(this);}
  resume(){if(!this.paused||!this.active)return;this.haptics?.reset();this.triggers?.reset();this.paused=false;this.padLost=false;this.lastButtons=null;this.previous=0;this.frameId=requestAnimationFrame(this.frame);}
  async restoreGraphics(){
    if(this.recovering)return;
    this.recovering=true;audio.silence();this.keys.clear();this.touches.clear();
    // A lost context gets one fresh WebGL 2 scene. A second loss settles on the 2D canvas.
    const lite=this.restored;this.restored=true;
    try{this.world.dispose();}catch(error){console.warn('Context cleanup',error.message);}
    const replacement=await World.create($('viewport'),this.game,{...graphicsPrefs(),lite});
    if(!this.active){replacement.dispose();return;}
    this.world=replacement;this.recovering=false;this.resize();this.previous=0;this.acc=0;
    this.game.say('Graphics restored · '+replacement.backend,3);
    if(!this.paused)this.frameId=requestAnimationFrame(this.frame);
  }
  hud(){
    const g=this.game,d=g.player;
    put('position',g.practice?'FP':g.qualifying?'Q':'P'+(g.order.indexOf(d)+1));document.querySelector('.bigtime small').hidden=!!g.qualifying;put('lapNum','LAP '+Math.min(g.laps,d.completed+1)+' / '+g.laps);
    put('lapTime',formatTime(Math.max(0,g.raceTime-d.lapStart)));put('sector','SECTOR '+g.sector);
    const ahead=g.order[g.order.indexOf(d)-1],gap=ahead?Math.max(0,ahead.distance-d.distance)/Math.max(d.speed,25):null;
    let interval=g.state==='grid'?'STARTING GRID':ahead?ahead.id+'  +'+gap.toFixed(1)+'s':'RACE LEADER';
    if(g.practice)interval='SOLO PRACTICE';
    else if(g.qualifying){
      const ref=g.track.referenceTime(d.distance),delta=g.raceTime-ref;
      interval=ref===null?'FLYING LAP':'VER REF  '+(delta>=0?'+':'−')+Math.abs(delta).toFixed(2)+'s';
    }
    put('interval',interval);
    put('tyres','<i style="--tyre:'+tyreColor[d.tyre]+'"></i>'+d.tyre+' · '+Math.round(100-d.wear*100)+'%','innerHTML');
    put('condition',(d.damage>.025?'Wing '+Math.round((1-d.damage)*100)+'% · ':'')+Math.round(d.tyres.temp.reduce((a,b)=>a+b)/4)+' °C');
    put('deploy',d.pit?'PIT LIMITER':d.reverse?'REVERSE':d.requested?'BOX · '+g.nextTyre:d.drs?'DRS OPEN':g.drsReady?'DRS AVAILABLE':'ERS '+Math.round(d.energy*100)+'%');
    g.track.drawMap($('raceMap'),d.distance,'#ffd21f',g.ai);
    const [left,right]=proximity(g),traffic=$('traffic');
    if(this.left!==left){traffic.firstElementChild.dataset.level=left;this.left=left;}
    if(this.right!==right){traffic.lastElementChild.dataset.level=right;this.right=right;}
    const cue=this.line&&brakingCue(g),panel=$('brakeCue');
    panel.hidden=!cue;
    if(cue){
      const prompt=cue.distance?cue.distance+' m':'Brake';
      if(panel.firstElementChild.textContent!==prompt){
        panel.firstElementChild.textContent=prompt;
        panel.classList.toggle('urgent',!cue.distance);
      }
      const target=cue.kmh+' km/h';
      if(panel.lastElementChild.textContent!==target)panel.lastElementChild.textContent=target;
    }
    $('startLights').hidden=g.state!=='grid';[...$('startLights').children].forEach((l,i)=>l.classList.toggle('on',i<g.lights));
    $('keys').classList.toggle('show',this.help??(g.state==='grid'||g.raceTime<7||!!g.practice));
    put('perf',this.readout?this.world.backend+(this.world.status?' · '+this.world.status:''):'');
    put('radio',g.state==='grid'?'Hold throttle for lights out':g.raceTime<1?'GO':d.pit&&!d.pit.serviced&&d.speed<.5?'Changing tyres':g.clock<g.messageUntil?g.message:'');
  }
  frame(now){
    if(this.paused||!this.active||this.recovering)return;
    if(this.world.lost){void this.restoreGraphics();return;}
    // Hold an even half rate when the display refreshes faster than the scene can be drawn.
    if(this.world.cadence>1&&(this.held=(this.held+1)%this.world.cadence)){this.frameId=requestAnimationFrame(this.frame);return;}
    const dt=this.previous?(now-this.previous)/1000:0;this.previous=now;
    const drive=this.inputs();if(this.paused)return;
    this.acc+=Math.min(dt,.19);
    const live=this.game.player;
    while(this.acc>=STEP&&this.game.state!=='finished'){
      this.before.distance=live.distance;this.before.heading=live.heading+live.bodyYaw;this.before.offset=live.offset;
      this.game.tick(STEP,drive);this.acc-=STEP;
    }
    const d=this.pose,alpha=Math.min(1,this.acc/STEP);
    d.distance=this.before.distance+(live.distance-this.before.distance)*alpha;d.offset=this.before.offset+(live.offset-this.before.offset)*alpha;
    d.heading=this.before.heading+wrap(live.heading+live.bodyYaw-this.before.heading)*alpha;
    for(const c of this.game.ai){
      c.renderDistance=c.oldDistance===undefined?c.distance:c.oldDistance+(c.distance-c.oldDistance)*alpha;
      c.renderOffset=c.oldOffset===undefined?c.offset:c.oldOffset+(c.offset-c.oldOffset)*alpha;
    }
    if(this.training){
      const stage=this.training.update(live,drive);
      if(stage===4||this.game.state==='finished'){this.endPractice();return;}
      const device=input.device,shown=device+input.family;
      if(stage!==this.shownStage||shown!==this.shownDevice){
        this.shownStage=stage;this.shownDevice=shown;
        $('coachStep').textContent='FIRST DRIVE   '+(stage+1)+' / 4';
        [$('coachTitle').textContent,$('coachHint').textContent]=this.training.prompt(device,padLabels(input.family));
      }
    }
    this.eye.update(d,Math.min(.1,dt));
    let light;
    try{light=this.world.render(d,this.eye,this.line,dt);}
    catch(error){
      if(this.world.backend==='Canvas')throw error;
      console.warn(this.world.backend+' frame failed',error.message);void this.restoreGraphics();return;
    }
    this.cockpit.draw(d,this.eye,light);audio.update(d);
    if((this.haptics||this.triggers)&&input.device==='pad'){
      const mix=this.haptics?this.haptics.update(d,dt):{};
      if(this.triggers)mix.triggers=this.triggers.update(d,dt);
      if(now>=this.shakeAfter){rumble(this.pad,mix);this.shakeAfter=now+33;}
    }
    if(now>=this.hudAfter){this.hud();if(!this.world.mirrors)updateMirrors(this.game);this.hudAfter=now+80;}
    if(this.game.state==='finished'){audio.silence();rumble(this.pad);this.game.settle();this.phase='results';this.paused=true;
      this.hooks.save(this,true).then(()=>{if(this.active)this.hooks.finish(this);});return;}
    if(now>=this.nextSave){this.hooks.save(this,false);this.nextSave=now+500;}
    this.frameId=requestAnimationFrame(this.frame);
  }
  dispose(){this.active=false;cancelAnimationFrame(this.frameId);audio.silence();rumble(this.pad);this.abort.abort();this.world.dispose();$('coach').hidden=true;$('radio').hidden=false;$('race').hidden=true;$('garage').hidden=false;}
}
