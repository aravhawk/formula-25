import type {SessionSaves} from './session-saves.ts';
import type {PlayerCar} from './field.ts';
import {element as $,listeners} from './dom.ts';
import {updateHud} from './hud.ts';
import {TimeTrial} from './time-trial.ts';
import {qualifyingBest} from './timing.ts';
import {FirstDrive} from './first-drive.ts';
import {audio,type MotorAudio} from './audio.ts';
import {DriverView,lenses,displays} from './driver-view.ts';
import {Cockpit} from './cockpit.ts';
import {updateMirrors} from './mirrors.ts';
import {graphicsPrefs} from './graphics.ts';
import {World,type RaceWorld} from './world.ts';
import {STEP,GrandPrix,FlyingLap} from './racing.ts';
import {clamp,read,write} from './data.ts';
import {input,noteDevice,fullscreen} from './menu.ts';
import {activePad,padLabels,rumble,stick,type Rumble} from './gamepad.ts';
import {Haptics} from './haptics.ts';
import {Triggers} from './triggers.ts';
import {dualsense} from './dualsense.ts';
import {wrap} from './physics.ts';
import {Replay} from './replay.ts';
import {offerReplay} from './playback.ts';
import {resumeStart,launchPending} from './launch.ts';
import {TouchControls} from './touch-controls.ts';
import {WheelInput,controllers,wheelLabel,type WheelAction} from './wheel-input.ts';
export {audio};

function resizeMap(){
  const canvas=$('raceMap');
  if(!canvas.clientWidth)return;
  const density=clamp(Math.ceil(canvas.clientWidth*(window.devicePixelRatio||1)/320),1,4);
  if(canvas.width!==320*density){
    canvas.width=320*density;canvas.height=198*density;
  }
}

const keyFor:Record<string,string>={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'throttle',KeyW:'throttle',ArrowDown:'brake',KeyS:'brake',ShiftLeft:'boost',ShiftRight:'boost',Space:'drs',KeyC:'mirrors'};
// Virtual keyboards may send a key without a physical scan code.
function driveKey({code,key}:KeyboardEvent){
  if(code&&code!=='Unidentified')return code;
  if(key===' ')return 'Space';
  if(key==='Shift')return 'ShiftLeft';
  if(key===',')return 'Comma';
  if(key==='.')return 'Period';
  return /^[a-z]$/i.test(key)?'Key'+key.toUpperCase():key;
}
interface SessionHooks {
  save:(session:Session,final:boolean)=>Promise<void>;
  pause:(session:Session)=>void;
  finish:(session:Session)=>void;
  briefing:(session:Session)=>void;
  takeover:()=>void;
}

export class Session{
  game:GrandPrix;
  hooks:SessionHooks;
  world:RaceWorld;
  cockpit:Cockpit;
  eye:DriverView;
  pose:PlayerCar;
  replay:Replay;
  before:{distance:number;heading:number;offset:number};
  line:boolean;
  keys:Set<string>;
  heldActions:Set<string>;
  lastButtons:boolean[]|null;
  haptics:Haptics|null;
  triggers:Triggers|null;
  abort:AbortController;
  phase:'driving'|'briefing'|'results';
  nextSave:number;
  paused:boolean;
  active:boolean;
  previous:number;
  acc:number;
  hudAfter:number;
  shakeAfter:number;
  held:number;
  restored:boolean;
  readout:boolean;
  touches:TouchControls;
  wheel:WheelInput;
  help:boolean|null;
  countdown:number;
  declare saves:SessionSaves;
  declare audio:MotorAudio;
  declare training?:FirstDrive;
  declare pad?:Gamepad;
  declare wheelButtons?:Partial<Record<WheelAction,boolean>>|null;
  declare playback?:{stop:()=>void;command:(action:string)=>boolean}|null;
  declare display:keyof typeof displays;
  declare compact:boolean;
  declare padLost?:boolean;
  declare checking?:boolean;
  declare recovering?:boolean;
  declare pendingStandings?:boolean;
  declare lastClutch?:boolean;
  declare shownDevice?:string;
  declare frameId:number;
  declare lastLights?:number;
  declare shownStage?:number|null;
  static async create(game:GrandPrix,hooks:SessionHooks){
    const cockpit=await Cockpit.create();
    const world=await World.create($('viewport'),game);
    return new Session(game,hooks,world,cockpit);
  }
  constructor(game:GrandPrix,hooks:SessionHooks,world:RaceWorld,cockpit:Cockpit){
    this.game=game;this.hooks=hooks;this.world=world;this.cockpit=cockpit;this.eye=new DriverView(read('headMotion','on')==='on'&&!matchMedia('(prefers-reduced-motion: reduce)').matches,read('fieldOfView','normal'));
    this.pose=Object.create(game.player);
    this.replay=new Replay();this.replay.record(game);
    this.before={distance:game.player.distance,heading:game.player.heading+game.player.bodyYaw,offset:game.player.offset};
    const level=read<string>('vibration','strong');
    this.line=true;this.keys=new Set();this.heldActions=new Set();this.lastButtons=null;this.haptics=level==='off'?null:new Haptics(level);this.triggers=read('triggers','on')==='on'&&dualsense.supported?new Triggers(level==='off'?'on':level):null;this.abort=new AbortController();
    this.phase='driving';this.nextSave=0;this.paused=true;this.active=true;this.previous=0;this.acc=0;this.hudAfter=0;this.shakeAfter=0;this.held=0;this.restored=false;this.readout=read<string>('readout','off')==='on';
    const on=listeners(this.abort.signal);
    on(window,'resize',()=>this.resize());on(window,'blur',()=>this.pause());
    on(document,'visibilitychange',()=>{if(document.hidden){if(this.paused)this.hooks.save(this,true);else this.pause();}});
    on(window,'pagehide',()=>this.hooks.save(this,true));
    on(document,'freeze',()=>this.hooks.save(this,true));
    on(window,'keydown',event=>{
      if(event.defaultPrevented||this.paused||!this.active||document.querySelector('dialog[open]'))return;
      const key=driveKey(event);
      if(event.target===$('mirrorButton')&&(key==='Enter'||key==='Space')){
        event.preventDefault();this.keys.add('KeyC');return;
      }
      if(key==='Space'&&event.target instanceof HTMLButtonElement)return;
      if(keyFor[key]){event.preventDefault();this.keys.add(key);}
      if(event.repeat)return;
      if(key==='Escape'||key==='KeyP'){event.preventDefault();this.pause();}
      if(key==='KeyV')this.cycleHud();
      if(key==='KeyM')this.cockpit.nextPage();
      if(key==='Comma'||key==='Period')this.game.adjustBias(key==='Comma'?-1:1);
      if(key==='KeyY'&&this.game.trial)this.restart();
      if(key==='KeyR')this.game.player.toggleReverse();
      if(key==='KeyQ')this.game.player.shift(-1);if(key==='KeyE')this.game.player.shift(1);
      if(key==='KeyB')this.game.requestPit();if(key==='KeyT')this.game.pickTyre();
      if(key==='KeyL')this.line=!this.line;
      if(key==='KeyH')this.toggleHelp();
      if(key==='KeyF')fullscreen();
    });
    on(window,'keyup',event=>{
      const key=driveKey(event);
      if(event.target===$('mirrorButton')&&(key==='Enter'||key==='Space'))this.keys.delete('KeyC');
      this.keys.delete(key);
    });
    on($('mirrorButton'),'blur',()=>this.keys.delete('KeyC'));
    // A pad that drops its Bluetooth link mid-corner stops the race instead of the car coasting on.
    on(window,'gamepaddisconnected',event=>{if(input.device==='pad'&&event.gamepad.index===this.pad?.index){this.padLost=true;this.pause();}});
    this.touches=new TouchControls($('race'),on);
    this.wheel=new WheelInput();
    on($('pause'),'click',event=>{if(event.detail)event.currentTarget.blur();this.pause();});
    on($('hudButton'),'click',event=>{if(event.detail)event.currentTarget.blur();this.cycleHud();});
    on($('wheelPage'),'click',event=>{if(event.detail)event.currentTarget.blur();this.cockpit.nextPage();});
    for(const b of document.querySelectorAll<HTMLElement>('[data-shift]')){
      on(b,'pointerdown',e=>{e.preventDefault();this.game.player.shift(Number(b.dataset.shift));});
      on(b,'click',e=>{if(!e.detail)this.game.player.shift(Number(b.dataset.shift));});
    }
    $('startLights').replaceChildren(...Array.from({length:5},()=>document.createElement('i')));
    $('hudVenue').textContent=game.event.city.toUpperCase();this.help=null;$('keys').classList.add('show');$('race').hidden=false;$('garage').hidden=true;
    if(game.practice){
      this.training=new FirstDrive();$('coach').hidden=false;
      on($('endPractice'),'click',()=>this.endPractice());
      $('radio').hidden=true;
    }
    this.checkMirrors(false);
    this.setHud(read('display','full'));
    this.countdown=game.qualifying&&!game.practice?2.5:0;
    $('race').classList.toggle('soft-halo',read('halo','soft')==='soft');
    this.resize();this.frame=this.frame.bind(this);
  }
  checkMirrors(active=false){
    if(this.checking===active)return;
    this.checking=this.eye.checking=active;
    $('race').classList.toggle('mirror-check',active);
    $('mirrorButton').setAttribute('aria-pressed',String(active));
    this.hudAfter=0;
  }
  cycleFov(){
    const names=Object.keys(lenses) as (keyof typeof lenses)[];
    this.eye.fovName=names[(names.indexOf(this.eye.fovName)+1)%names.length];
    write('fieldOfView',this.eye.fovName);
  }
  cycleHud(){
    const names=Object.keys(displays);
    this.setHud(names[(names.indexOf(this.display)+1)%names.length]);
    write('display',this.display);
  }
  setHud(display:string){
    this.display=Object.hasOwn(displays,display)?display as keyof typeof displays:'full';
    const title='Cycle HUD (V) · '+displays[this.display];
    $('hudButton').title=title;$('hudButton').setAttribute('aria-label',title);
    this.compact=this.display!=='full';
    $('race').classList.toggle('compact',this.compact);
    $('race').classList.toggle('wheel-only',this.display==='wheel');this.hudAfter=0;
    resizeMap();
  }
  offerReplay(){offerReplay(this);}
  // A retry reuses the circuit, GPU resources and save owner. Only the
  // simulation, interpolation and lap-specific effects start over.
  restart(){
    const old=this.game;
    const setup={...old.setup,bias:old.player.bias,manualStart:!!old.launch};
    const lap=old.trial?new TimeTrial(old.track,old.event,setup):old.qualifying?new FlyingLap(old.track,old.event,setup):
      new GrandPrix(old.track,old.event,old.laps,old.difficulty,old.player.slot,setup);
    lap.solids=old.solids;
    if(old.targets){
      lap.targets=old.targets;lap.targetTime=old.targetTime;lap.previousBest=qualifyingBest(old);
    }
    const d=lap.player;d.assists={...old.player.assists};d.manual=old.player.manual;
    if(old.practice&&lap instanceof FlyingLap){
      lap.startPractice();
      this.training=new FirstDrive();this.shownStage=null;
    }
    this.countdown=lap.qualifying&&!lap.practice?2.5:0;
    this.game=this.world.game=lap;
    this.replay=new Replay();this.replay.record(lap);
    this.world.marks?.clear();
    this.world.plumes?.clear();
    this.pose=Object.create(d);
    this.before={distance:d.distance,heading:d.heading,offset:d.offset};
    this.eye=new DriverView(this.eye.motion,this.eye.fovName);this.checkMirrors(false);
    this.acc=this.hudAfter=this.previous=this.nextSave=0;
    this.phase='driving';this.touches.clear();this.padLost=false;
    void this.hooks.save(this,true);
  }
  // H pins or hides the control card.
  toggleHelp(){this.help=!$('keys').classList.contains('show');$('keys').classList.toggle('show',this.help);}
  endPractice(){
    cancelAnimationFrame(this.frameId);audio.silence();rumble(this.pad);this.paused=true;
    this.phase='briefing';this.keys.clear();this.touches.clear();this.hooks.save(this,true);this.hooks.briefing(this);
  }
  resize(){
    if(this.recovering)return;
    const w=$('race').clientWidth,h=$('race').clientHeight;
    if(w&&h){this.world.resize(w,h);this.cockpit.resize(w,h);resizeMap();}
  }
  inputs(){
    const held=this.heldActions;
    held.clear();
    for(const key of this.keys)held.add(keyFor[key]);
    for(const action of this.touches.buttons)held.add(action);
    const pads=controllers(),wheel=this.wheel.read(pads),last=this.wheelButtons;
    this.wheelButtons=wheel?.buttons;
    if(last&&!wheel){this.padLost=true;this.pause();}
    if(wheel){
      const hit=(action:WheelAction)=>wheel.buttons[action]&&last&&!last[action];
      if(hit('down'))this.game.player.shift(-1);if(hit('up'))this.game.player.shift(1);
      if(hit('pit'))this.game.requestPit();if(hit('tyre'))this.game.pickTyre();
      if(hit('biasRear'))this.game.adjustBias(-1);if(hit('biasFront'))this.game.adjustBias(1);
      if(hit('reverse'))this.game.player.toggleReverse();
      if(hit('page'))this.cockpit.nextPage();if(hit('pause'))this.pause();
      for(const action of ['boost','drs','mirrors'] as const)if(wheel.buttons[action])held.add(action);
    }
    const pad=activePad(pads),v=(i:number)=>pad?.buttons[i]||0,pedal=(i:number)=>v(i)<.04?0:v(i);
    // Polling can lose the driving pad before its disconnect event arrives.
    const previous=this.pad;
    if(previous&&input.device==='pad'&&previous.index!==pad?.pad.index&&!pads.some(p=>p.index===previous.index)){
      this.padLost=true;this.pause();return null;
    }
    if(pad){const pressed=pad.buttons.map(value=>value>.5);
      // Buttons still held from the pause menu are not new presses.
      const hit=(i:number)=>pressed[i]&&this.lastButtons&&!this.lastButtons[i];
      if(hit(4))this.game.player.shift(-1);if(hit(5))this.game.player.shift(1);
      if(hit(2))this.game.requestPit();if(hit(3))this.game.pickTyre();if(hit(8))this.toggleHelp();if(hit(9))this.pause();
      if(hit(10))this.cockpit.nextPage();
      if(hit(15))this.cycleHud();
      if(hit(14)){if(this.game.trial)this.restart();else this.game.adjustBias();}
      if(hit(12))this.line=!this.line;if(hit(13))this.game.player.toggleReverse();
      // Light steering or a feathered pedal drives the car, so it counts as using the pad.
      if(pad.busy||stick(pad.x)||pedal(6)||pedal(7))noteDevice('pad',pad.family);
      this.lastButtons=pressed;}
    // WebHID trigger effects persist until the old pad receives an explicit stop.
    const nextPad=input.device==='pad'?pad?.pad:undefined;
    if(this.pad&&this.pad.index!==nextPad?.index)rumble(this.pad);
    this.pad=nextPad;
    const other=Number(held.has('right'))-Number(held.has('left'))+stick(pad?.x||0)+this.touches.steer;
    const usingWheel=!!wheel&&!other,steer=usingWheel?wheel.steer:other;
    const drs=held.has('drs')||v(1)>.5,launch=launchPending(this.game);
    return {wheel:usingWheel,digital:!usingWheel&&(input.device==='keys'||held.has('right')||held.has('left')),digitalThrottle:held.has('throttle')||this.touches.throttle>0,
      steer:clamp(steer,-1,1),throttle:Math.max(+held.has('throttle'),pedal(7),this.touches.throttle,wheel?.throttle||0),
      brake:Math.max(+held.has('brake'),pedal(6),this.touches.brake,wheel?.brake||0),
      boost:held.has('boost')||v(0)>.5,clutch:launch&&(drs||held.has('clutch')),drs:!launch&&drs,mirrors:held.has('mirrors')||v(11)>.5};
  }
  pause(){if(this.paused||!this.active||this.game.state==='finished')return;
    this.checkMirrors(false);this.paused=true;cancelAnimationFrame(this.frameId);this.keys.clear();this.touches.clear();audio.silence();rumble(this.pad);this.hooks.pause(this);}
  resume(){
    if(!this.paused||!this.active)return;
    resumeStart(this.game);this.haptics?.reset();this.triggers?.reset();this.paused=false;this.padLost=false;
    this.pad=undefined;this.lastButtons=this.wheelButtons=null;this.previous=0;
    if(document.hidden){this.pause();return;}
    if(!this.recovering)this.frameId=requestAnimationFrame(this.frame);
  }
  async restoreGraphics(){
    if(this.recovering)return;
    this.recovering=true;audio.silence();rumble(this.pad);this.keys.clear();this.touches.clear();
    // A lost context gets one fresh WebGL 2 scene. A second loss settles on the 2D canvas.
    const lite=this.restored;this.restored=true;
    try{this.world.dispose();}catch(error){console.warn('Context cleanup',error instanceof Error?error.message:error);}
    // Loading can outlive a restart or even the entire session. Mount only
    // after checking that this session still owns the viewport.
    const staging=document.createElement('div');
    const replacement=await World.create(staging,this.game,{...graphicsPrefs(),lite});
    if(!this.active){replacement.dispose();return;}
    $('viewport').replaceChildren(...staging.childNodes);
    this.game.solids=replacement.game.solids;replacement.game=this.game;
    this.world=replacement;this.recovering=false;resumeStart(this.game);this.resize();this.previous=0;this.acc=0;
    this.game.say('Graphics restored · '+replacement.backend,3);
    if(!this.paused)this.frameId=requestAnimationFrame(this.frame);
  }
  frame(now:number){
    if(this.paused||!this.active||this.recovering)return;
    if(this.world.lost){void this.restoreGraphics();return;}
    // Hold an even half rate when the display refreshes faster than the scene can be drawn.
    if(this.world.cadence&&this.world.cadence>1&&(this.held=(this.held+1)%this.world.cadence)){this.frameId=requestAnimationFrame(this.frame);return;}
    const dt=this.previous?(now-this.previous)/1000:0;this.previous=now;
    const drive=this.inputs();if(!drive||this.paused)return;
    const elapsed=Math.min(dt,.19);
    this.acc+=Math.max(0,elapsed-this.countdown);
    this.countdown=Math.max(0,this.countdown-elapsed);
    const live=this.game.player;
    while(this.acc>=STEP&&this.game.state!=='finished'){
      this.before.distance=live.distance;this.before.heading=live.heading+live.bodyYaw;this.before.offset=live.offset;
      this.game.tick(STEP,drive);this.acc-=STEP;
      this.replay.record(this.game);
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
      const device=this.wheelButtons&&input.device==='keys'?'rig':input.device,shown=device+input.family;
      if(stage!==this.shownStage||shown!==this.shownDevice){
        this.shownStage=stage;this.shownDevice=shown;
        $('coachStep').textContent='FIRST DRIVE   '+(stage+1)+' / 4';
        [$('coachTitle').textContent,$('coachHint').textContent]=this.training.prompt(device,padLabels(input.family),wheelLabel('boost','Shift'));
      }
    }
    this.checkMirrors(drive.mirrors);
    this.eye.update(d,Math.min(.1,dt));
    try{
      const light=this.world.render(d,this.eye,this.line&&!d.pit,dt);
      this.cockpit.draw(d,this.eye,light,this.game,this.world);
    }
    catch(error){
      if(this.world.backend==='Canvas')throw error;
      console.warn(this.world.backend+' frame failed',error instanceof Error?error.message:error);void this.restoreGraphics();return;
    }
    audio.update(d,this.game);
    if((this.haptics||this.triggers)&&input.device==='pad'){
      const mix:Rumble=this.haptics?this.haptics.update(d,dt):{};
      if(this.triggers)mix.triggers=this.triggers.update(d,dt);
      if(now>=this.shakeAfter){rumble(this.pad,mix);this.shakeAfter=now+33;}
    }
    if(now>=this.hudAfter||this.lastLights!==this.game.lights||this.lastClutch!==live.clutchHeld||this.game.state==='finished'){
      const button=this.wheelButtons&&this.wheel.profile?.buttons.drs;
      const clutch=button?'Button '+(button.index+1):input.device==='pad'?padLabels(input.family).east:input.device==='touch'?'Clutch':'Space';
      updateHud(this,clutch);if(!this.world.mirrors)updateMirrors(this.game,d,this.checking);
      this.lastLights=this.game.lights;this.lastClutch=live.clutchHeld;this.hudAfter=now+80;
    }
    if(this.game.state==='finished'){this.checkMirrors(false);audio.silence();rumble(this.pad);this.game.settle();this.phase='results';this.paused=true;
      this.hooks.save(this,true).then(()=>{if(this.active)this.hooks.finish(this);});return;}
    if(now>=this.nextSave){this.hooks.save(this,false);this.nextSave=now+500;}
    this.frameId=requestAnimationFrame(this.frame);
  }
  dispose(){
    this.active=false;this.playback?.stop();cancelAnimationFrame(this.frameId);this.touches.clear();audio.silence();rumble(this.pad);this.abort.abort();
    if(!this.recovering)this.world.dispose();
    $('coach').hidden=true;$('radio').hidden=false;$('race').hidden=true;$('garage').hidden=false;
  }
}
