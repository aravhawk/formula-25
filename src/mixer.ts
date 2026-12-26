import type {Circuit} from './circuit.ts';
import type {Session} from './session.ts';
import {element as $,type ShowDialog} from './dom.ts';
import {audio} from './audio.ts';
import {Drive} from './physics.ts';
import {RB21,clamp,read} from './data.ts';
import {channels,levels,saveLevels,type Channel,type Levels} from './levels.ts';

interface MixOptions {
  show:ShowDialog;
  close:()=>void;
  track:Circuit|null;
  water:number;
  session?:Session;
  back?:()=>void;
}
type Slider=HTMLInputElement & {dataset:{channel:Channel}};

const field=([id,title]:[Channel,string])=>'<label for="mix-'+id+'"><span>'+title+'</span>'+
  '<input id="mix-'+id+'" data-channel="'+id+'" type="range" min="0" max="100" step="5" value="'+levels[id]+'">'+
  '<output for="mix-'+id+'"></output></label>';

// The garage sound check follows the selected circuit's speed trace.
// Reuse the real gearbox and pass one car, without touching a race save.
export function soundCheck(track:Circuit,water:number){
  const d=new Drive(track,RB21),car={offset:-2.8,distance:0,speed:0};
  const game={player:d,ai:[car],water,rain:water,track,state:'race' as const};
  const speedAt=(s:number)=>{
    const u=s/track.step,i=Math.floor(u),v=track.telemetrySpeed;
    return (v[i%v.length]+(v[(i+1)%v.length]-v[i%v.length])*(u-i))/3.6;
  };
  d.speed=speedAt(0);d.updateGear();
  let previous=0;
  return (time:number)=>{
    const dt=time-previous;previous=time;
    d.distance+=d.speed*dt;
    d.speed=speedAt(d.distance);
    const a=(speedAt(d.distance+9)-d.speed)*d.speed/9;
    d.throttle=clamp(.55+a*.22,0,1);d.braking=clamp(-a*.045,0,1);
    d.lateralG=track.at(d.distance).curvature*d.speed*d.speed/9.81;
    d.shiftCut=Math.max(0,d.shiftCut-dt);d.updateGear();
    car.distance=d.distance+24-7*time;car.speed=Math.max(0,d.speed-7);
    return game;
  };
}

function recording(replay:Session['replay'],game:Session['game'],clip:number){
  const scene=replay.scene(game);
  return (time:number)=>{
    replay.seek(scene,replay.duration-clip+time);
    return scene;
  };
}

function stereoMeter(output:AudioNode,ctx:AudioContext){
  const split=ctx.createChannelSplitter(2),readings=new Float32Array(512);
  output.connect(split);
  const meters=[...$('mixMeter').querySelectorAll('i')].map((bar,i)=>{
    const analyser=ctx.createAnalyser();analyser.fftSize=readings.length;
    split.connect(analyser,i);return {analyser,bar};
  });
  return {
    sample(){
      for(const {analyser,bar} of meters){
        analyser.getFloatTimeDomainData(readings);
        let peak=0;
        for(const sample of readings)peak=Math.max(peak,Math.abs(sample));
        const level=clamp(1+20*Math.log10(peak+.0001)/48,0,1);
        bar.style.transform='scaleX('+(1-level)+')';
      }
    },
    close(){
      output.disconnect(split);split.disconnect();
      for(const {bar} of meters)bar.style.transform='';
    }
  };
}

export function mixPanel({show,close,track,water,session,back}:MixOptions){
  const replay=session?.replay,recorded=replay&&replay.duration>1.5,muted=read('mute',false);
  const clip=recorded?Math.min(8,replay.duration):8;
  const label=recorded?'Replay audio · Last '+clip.toFixed(1)+' s':'Sound check · '+(track?.event.city||'Track');
  const body='<div class="audio-mix">'+(Object.entries(channels) as [Channel,string][]).map(field).join('')+
    '<div class="mix-check"><span id="mixLabel">'+(muted?'Sound is off':label)+'</span>'+
    '<div id="mixMeter" aria-hidden="true"><b>L</b><div><i></i></div><b>R</b><div><i></i></div></div></div>'+
    '<div class="sheet-actions"><button class="primary" id="mixDone" data-first>Done</button>'+
    '<button id="mixPlay" class="secondary"'+(muted||!track?' disabled':'')+'>Preview</button>'+
    '<button id="mixReset" class="secondary">Reset levels</button></div></div>';
  let playing:symbol|null=null,frame:number|null=null,meter:ReturnType<typeof stereoMeter>|null;
  const stop=()=>{
    if(!playing)return;
    playing=null;
    if(frame!==null)cancelAnimationFrame(frame);
    frame=null;meter?.close();meter=null;
    audio.silence();play.textContent='Preview';
  };
  show(session?'Paused':'Settings','Audio mix',body,()=>{
    window.removeEventListener('blur',stop);stop();back?.();
  },'narrow');
  const play=$('mixPlay'),sliders=document.querySelectorAll<Slider>('.audio-mix input');
  const sync=()=>{
    for(const slider of sliders){
      const value=levels[slider.dataset.channel];
      slider.value=String(value);(slider.nextElementSibling as HTMLOutputElement).value=value+'%';
      slider.setAttribute('aria-valuetext',value+'%');
      slider.style.setProperty('--level',value+'%');
    }
  };
  const apply=(values:Levels|null)=>{
    if(!saveLevels(values))$('mixLabel').textContent='Levels changed for this visit';
    sync();audio.applyMix();
  };
  for(const slider of sliders)slider.oninput=()=>apply({...levels,[slider.dataset.channel]:Number(slider.value)});
  $('mixReset').onclick=()=>apply(null);
  $('mixDone').onclick=close;
  window.addEventListener('blur',stop);
  play.onclick=async()=>{
    if(playing){stop();return;}
    if(!track)return;
    const previewId=Symbol();
    playing=previewId;play.textContent='Stop';
    audio.muted=false;await audio.arm();
    if(playing!==previewId)return;
    if(!audio.out||audio.ctx.state!=='running'){
      $('mixLabel').textContent='Audio unavailable';stop();return;
    }
    const preview=recorded&&session?recording(replay,session.game,clip):soundCheck(track,water);
    const current=meter=stereoMeter(audio.output,audio.ctx);
    const start=performance.now();
    const tick=(now:number)=>{
      const time=Math.max(0,(now-start)/1000);
      if(time>=clip){stop();return;}
      const g=preview(time);
      audio.update(g.player,g);current.sample();
      frame=requestAnimationFrame(tick);
    };
    tick(start);
  };
  sync();
}
