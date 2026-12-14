import type {Circuit} from './circuit.ts';
import type {GrandPrix} from './racing.ts';
import type {Replay} from './replay.ts';
import type {Listen} from './dom.ts';
import type {PlayerCar} from './field.ts';
import {clamp,mod} from './data.ts';
import {referenceAt,lapDelta} from './time-trial.ts';

const colours={speed:'#eef6ff',reference:'#5bc7ff',throttle:'#52e9aa',brake:'#ff5c56'};
const sector=(track:Circuit,s:number)=>s<track.sectors[0]?1:s<track.sectors[1]?2:3;

// The reaction to the driver's pedals is easiest to see against time.
// Plot the previous best at the SAME piece of road as the current lap,
// so a slower opening sector doesn't displace every subsequent corner.
export function reviewTrace(game:GrandPrix,replay:Replay){
  const {track,ghost}=game,L=track.length,index=game.players.indexOf(game.player);
  const points=[],splits=[];
  const start=replay.at(0).time,duration=replay.duration;
  let last;
  for(let i=0;i<replay.size;i++){
    const frame=replay.at(i),car=frame.cars[index];
    const s=game.qualifying?clamp(car.distance,0,L):mod(car.distance,L);
    const section=sector(track,s),x=(frame.time-start)/duration;
    if(section!==last)splits.push({section,x});
    last=section;
    const speed=car.speed*3.6;
    let reference=null;
    if(ghost||game.targetTime){
      // Five-metre ghost gates quantise the timestamp to a millisecond.
      // A centred window spanning three gates suppresses the resulting jitter.
      const a=Math.max(0,s-7.5),b=Math.min(L,s+7.5);
      const dt=referenceAt(game,b)!-referenceAt(game,a)!;
      if(dt>0)reference=3.6*(b-a)/dt;
    }
    points.push({x,speed,reference,throttle:frame.throttle,brake:frame.braking});
  }
  return {points,splits};
}

// Rasterise the traces only on opening or resizing. Playback moves a
// separate cursor over the same pixels at the renderer's frame rate.
export function plot(canvas:HTMLCanvasElement,trace:ReturnType<typeof reviewTrace>){
  const {width:w,height:h}=canvas.getBoundingClientRect();
  const ratio=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  const c=canvas.getContext('2d')!;
  c.scale(ratio,ratio);
  const {points,splits}=trace,top=h*.63,pedals=h*.26;
  let peak=0;
  for(const p of points)peak=Math.max(peak,p.speed,p.reference||0);
  const range=Math.max(100,50*Math.ceil((peak+12)/50));
  c.lineWidth=1;c.strokeStyle='#bcd8ff23';
  c.font='600 10px monospace';c.fillStyle='#b3bdd0';c.textBaseline='middle';
  for(let row=0;row<=2;row++){
    const y=top*(1-row*.5);
    c.beginPath();c.moveTo(0,y+.5);c.lineTo(w,y+.5);c.stroke();
  }
  for(let i=0;i<splits.length;i++){
    const {section,x}=splits[i],end=splits[i+1]?.x??1;
    c.fillStyle=section%2?'#ffffff06':'#ffffff0d';c.fillRect(x*w,0,(end-x)*w,top);
    c.fillStyle='#dce8ff6e';if(x)c.fillRect(x*w,0,1,h);
    if((end-x)*w>39){
      c.fillStyle='#aab4c4';c.fillText('S'+section,x*w+6,top-8);
    }
  }
  function line(key:keyof typeof colours,base:number,height:number,width:number,fill=false){
    c.beginPath();
    for(const p of points)c.lineTo(p.x*w,base-height*(p[key]??0));
    c.lineJoin='round';c.lineWidth=width;c.strokeStyle=colours[key];c.stroke();
    if(fill){
      c.lineTo(w,h);c.lineTo(0,h);c.fillStyle=colours[key]+'38';c.fill();
    }
  }
  if(points[0].reference!=null)line('reference',top,top/range,1.4);
  line('speed',top,top/range,1.8);
  line('throttle',h-1,pedals,1.2,true);
  line('brake',h-1,pedals,1.2,true);
}

export const reviewMarkup=`
  <div class="lap-review" hidden>
    <div class="trace-line">
      <strong id="traceSector"></strong>
      <span class="trace-speed">Speed <b><span id="traceSpeed"></span> km/h</b></span>
      <span class="trace-throttle">THR <b id="traceThrottle"></b></span>
      <span class="trace-brake">BRK <b id="traceBrake"></b></span>
      <span class="trace-ghost" hidden><span id="traceSource">Ghost</span> <b id="traceDelta"></b></span>
      <b id="traceRpm"></b>
    </div>
    <div class="trace-chart">
      <canvas role="img" aria-label="Speed, throttle and brake traces by replay time"></canvas>
      <i class="trace-marker"></i>
      <input id="traceSeek" type="range" min="0" step="0.01" aria-label="Inspect telemetry at a time in the replay">
    </div>
  </div>`;

export function lapReview(panel:HTMLElement,game:GrandPrix,replay:Replay,listen:Listen,inspect:(time:number)=>void){
  const box=panel.querySelector<HTMLElement>('.lap-review')!;
  const marker=box.querySelector<HTMLElement>('.trace-marker')!,seek=box.querySelector<HTMLInputElement>('#traceSeek')!;
  const $=(id:string)=>box.querySelector('#trace'+id)!;
  const {duration}=replay,{track,ghost}=game;
  let trace:ReturnType<typeof reviewTrace>|undefined;
  box.querySelector<HTMLElement>('.trace-ghost')!.hidden=!(ghost||game.targetTime);
  if(game.targetTime)$('Source').textContent='P1';
  seek.max=String(duration);
  seek.oninput=()=>inspect(+seek.value);
  const resize=()=>{if(!box.hidden&&trace)plot(box.querySelector('canvas')!,trace);};
  listen(window,'resize',resize);
  function update(d:PlayerCar,time:number){
    if(box.hidden)return;
    const distance=game.qualifying?clamp(d.distance,0,track.length):mod(d.distance,track.length);
    marker.style.transform='translateX('+time/duration*100+'%)';
    seek.value=String(time);
    $('Sector').textContent='S'+sector(track,distance);
    $('Speed').textContent=String(Math.round(d.speed*3.6));
    $('Throttle').textContent=Math.round(d.throttle*100)+'%';
    $('Brake').textContent=Math.round(d.braking*100)+'%';
    $('Rpm').textContent=Math.round(d.engineRPM)+' RPM';
    if(ghost||game.targetTime){
      const gap=lapDelta(game,distance,replay.at(0).time+time)!;
      $('Delta').textContent=(gap<0?'−':'+')+Math.abs(gap).toFixed(3)+' s';
    }
  }
  function toggle(){
    box.hidden=!box.hidden;
    if(!box.hidden){trace??=reviewTrace(game,replay);resize();}
    return !box.hidden;
  }
  return {toggle,update};
}
