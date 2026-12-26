import type {Session} from './session.ts';
import {element as $,listeners} from './dom.ts';
import {lapReview,reviewMarkup} from './lap-review.ts';
import {clamp} from './data.ts';
import {icon} from './garage.ts';
import {DriverView} from './driver-view.ts';
import {updateMirrors} from './mirrors.ts';

const controls=`
  <div class="replay-top">
    <h2 id="replayTitle"><b>Replay</b><span id="replayVenue"></span></h2>
    <div class="replay-actions">
      <button id="replayTrace" title="Telemetry (T)" aria-label="Telemetry" aria-pressed="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h4l3-8 5 16 3-10 2 2h3"/></svg><span>Telemetry</span></button>
      <button id="replayBack" aria-label="Close replay">${icon('x')}</button>
    </div>
  </div>
  <div class="replay-dock">
    <div class="replay-readings">
      <strong id="replaySpeed"></strong><span>km/h</span>
      <b id="replayGear"></b><span>Gear</span>
      <div class="replay-inputs"><div>THR <i><b id="replayGas"></b></i></div><div>BRK <i><b id="replayBrake"></b></i></div></div>
      <time id="replayTime"></time>
    </div>
    <input id="replaySeek" type="range" min="0" step="0.01" aria-label="Replay position">
    <div class="replay-controls">
      <button id="replayPlay"></button>
      <button id="replayRewind" aria-label="Back three seconds">−3 s</button>
      <button id="replayForward" aria-label="Forward three seconds">+3 s</button>
      <button id="replayRate" aria-label="Change playback speed"></button>
      <button id="frameBack" aria-label="Previous frame" title="Previous frame (Shift + ←)">${icon('left')}</button>
      <button id="frameForward" aria-label="Next frame" title="Next frame (Shift + →)">${icon('right')}</button>
    </div>
  </div>`;

export function offerReplay(session:Session){
  const {replay}=session;
  if(replay.duration<.5||session.recovering||session.world.lost)return;
  const button=document.createElement('button');button.id='watchReplay';
  const pause=document.getElementById('resume');
  if(pause){
    button.className='menu-item';
    button.innerHTML='<span>'+(session.game.qualifying?'Lap replay':'Instant replay')+'</span><em>'+replay.duration.toFixed(1)+' s</em>';
    pause.after(button);
  }else{
    button.className='secondary';button.textContent='Watch replay';
    $('sheetBody').querySelector('.sheet-actions')!.append(button);
  }
  button.onclick=()=>{if(!session.playback)open(session,button);};
}

function open(session:Session,button:HTMLButtonElement){
  const {game,world,replay,audio}=session;
  const scene=replay.scene(game),duration=replay.duration;
  const eye=new DriverView(session.eye.motion,session.eye.fovName);
  const dialog=$('sheet'),panel=document.createElement('div'),abort=new AbortController();
  const listen=listeners(abort.signal);
  const scroll=dialog.scrollTop;
  panel.className='replay';panel.innerHTML=controls+reviewMarkup;
  dialog.append(panel);dialog.classList.add('cinema');dialog.setAttribute('aria-labelledby','replayTitle');
  $('race').classList.add('cinema');
  $('replayVenue').textContent=game.event.city;
  const seek=$('replaySeek'),toggle=$('replayPlay'),rate=$('replayRate');
  seek.max=String(duration);toggle.focus({preventScroll:true});
  let position=Math.max(0,duration-10),playing=false,scale=1,frame:number,previous=0;
  const trace=lapReview(panel,game,replay,listen,time=>{if(playing)play(false);jump(time);});
  function telemetry(){
    const shown=trace.toggle();
    $('replayTrace').setAttribute('aria-pressed',String(shown));
    if(shown)trace.update(scene.player,position);
  }
  function stop(){
    if(abort.signal.aborted)return;
    cancelAnimationFrame(frame);abort.abort();audio.silence();playing=false;
    session.playback=null;
    // Restore the image behind the pause menu as well as the simulation.
    // Avoid another render if closing because the renderer itself failed.
    if(session.active&&!world.lost&&world.game===game)jump(duration);
    panel.remove();dialog.classList.remove('cinema');dialog.setAttribute('aria-labelledby','dialogTitle');
    $('race').classList.remove('cinema');
    dialog.scrollTop=scroll;
    if(session.active)button.focus({preventScroll:true});
  }
  function draw(dt:number){
    if(world.lost){stop();return;}
    const d=replay.seek(scene,position);
    eye.update(d,dt);eye.shutter=playing?scale:0;
    // Keep live timing and checkpoints authoritative, even if the renderer
    // fails or a browser lifecycle event pauses playback.
    world.game=scene;
    try{
      const light=world.render(d,eye,false,dt);
      session.cockpit.draw(d,eye,light,scene,world);
      if(!world.mirrors)updateMirrors(scene,d,false);
    }catch(error){
      console.warn('Replay renderer',error instanceof Error?error.message:error);stop();return;
    }finally{world.game=game;}
    if(abort.signal.aborted)return;
    if(playing)audio.update(d,scene,scale);
    $('replayGas').style.transform='scaleX('+d.throttle+')';
    $('replayBrake').style.transform='scaleX('+d.braking+')';
    trace.update(d,position);
    seek.value=String(position);seek.style.setProperty('--played',position/duration*100+'%');
    $('replaySpeed').textContent=String(Math.round(d.speed*3.6));
    $('replayGear').textContent=d.reverse?'R':String(d.gear);
    $('replayTime').textContent=position.toFixed(2)+' / '+duration.toFixed(2)+' s';
  }
  function tick(now:number){
    const dt=previous?Math.min((now-previous)*.001,.1)*scale:0;
    previous=now;position=Math.min(duration,position+dt);
    draw(dt);
    if(abort.signal.aborted)return;
    if(position>=duration)play(false);
    else frame=requestAnimationFrame(tick);
  }
  function play(run:boolean){
    cancelAnimationFrame(frame);previous=0;playing=run;
    if(run){
      if(position>=duration)jump(0);
      frame=requestAnimationFrame(tick);
    }else{audio.silence();draw(0);}
    toggle.innerHTML=icon(run?'pause':position>=duration?'restart':'play');
    toggle.setAttribute('aria-label',run?'Pause replay':'Play replay');
  }
  function jump(t:number){
    position=clamp(t,0,duration);previous=0;
    world.plumes?.rebuild(replay,scene,position);draw(0);
  }
  function step(direction:-1|1){
    if(playing)play(false);
    jump(replay.stepTime(position,direction));
  }
  function speed(){
    scale=scale===1?.5:scale===.5?.25:1;
    rate.textContent=scale+'×';rate.setAttribute('aria-label','Playback speed · '+scale+'×');
  }
  function command(action:string){
    if(action==='back')stop();
    else if(action==='start')play(!playing);
    else if(action==='tabPrev'||action==='tabNext')step(action==='tabPrev'?-1:1);
    else if(action==='circuitPrev'||action==='circuitNext')jump(position+(action==='circuitPrev'?-3:3));
    else if(action==='controls')speed();
    else if(action==='telemetry')telemetry();
    else return false;
    return true;
  }
  session.playback={stop,command};
  toggle.onclick=()=>play(!playing);
  $('replayRewind').onclick=()=>jump(position-3);
  $('replayForward').onclick=()=>jump(position+3);
  $('replayBack').onclick=stop;
  $('replayTrace').onclick=telemetry;
  seek.oninput=()=>jump(+seek.value);
  rate.onclick=speed;
  $('frameBack').onclick=()=>step(-1);$('frameForward').onclick=()=>step(1);
  listen(dialog,'keydown',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const key=event.code;
    if(key==='Space'){if(!event.repeat)play(!playing);}
    else if(key==='KeyT'){if(!event.repeat)telemetry();}
    else if(key==='ArrowLeft'||key==='ArrowRight'){
      const direction=key==='ArrowLeft'?-1:1;
      if(event.shiftKey)step(direction);else jump(position+direction);
    }
    else return;
    event.preventDefault();
  });
  listen(window,'blur',()=>play(false));listen(window,'resize',()=>draw(0));
  listen(document,'visibilitychange',()=>{if(document.hidden)play(false);});
  rate.textContent='1×';jump(position);
  if(!abort.signal.aborted)play(session.eye.motion);
}
