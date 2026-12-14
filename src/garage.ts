import type {Mode} from './checkpoint.ts';
import {element as $,type ShowDialog} from './dom.ts';
import {compounds,conditions,wings,setupFor,type Setup,type Weather,type Compound,type Wing} from './setup.ts';
import {startFuel} from './power-unit.ts';
import {personalBest} from './time-trial.ts';
import {formatTime,type RaceEvent} from './data.ts';

interface SetupOptions {
  event:RaceEvent;
  laps:number;
  setup:Setup;
  qualifying:boolean;
  show:ShowDialog;
  close:()=>void;
  commit:(setup:Setup)=>void;
}
type Selector=keyof typeof notes;
const adjustments=['tyre','wing','bias'] as const;

export const icon=(name:string)=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const notes={
  format:['Race the main event.','Shorter distance with a separate starting grid.'],
  distance:['A standing start and one lap to the flag.','A short race with room to make a move.','Half of the scheduled laps, rounded up.','Run the full event and plan your pit stops.'],
  difficulty:['More forgiving pace through corners.','Competitive pace over a race distance.','Fast rivals and less room for error.'],
  grid:['','One flying lap against the selected rival pace.'],
  weather:['Dry asphalt and slick tyres.','Intermediate tyres fitted. DRS disabled.','Full wet tyres fitted. DRS disabled.','Start on intermediates. The rain stops and a dry line forms.']
};
const symbols={format:'race',distance:'distance',difficulty:'rivals',grid:'grid',weather:'sun'};
const compoundName={SOFT:'Soft',MEDIUM:'Medium',HARD:'Hard',INTER:'Inter',WET:'Wet'};
const ring=(key:Compound)=>'<i class="rubber" style="--tyre:'+compounds[key].color+'">'+key[0]+'</i>';

// Keep the native controls as the source of truth for saved setups. The same
// choices are reachable by mouse, touch, directional gamepad and keyboard.
function picker(select:HTMLSelectElement,button:HTMLButtonElement,show:ShowDialog,close:()=>void){
  const label=select.getAttribute('aria-label')!,choices=[...select.options];
  const html=choices.map((opt,i)=>{
    const title=select.id==='grid'&&i===0?opt.dataset.short:opt.textContent;
    const hint=select.id==='grid'&&i===0?opt.textContent!.split(' · ')[1]:notes[select.id as Selector][i];
    return '<button class="pick-row" data-option="'+i+'" aria-pressed="'+opt.selected+'"'+(opt.selected?' data-first':'')+'><span>'+
      title+'<small>'+hint+'</small></span>'+icon('check')+'</button>';
  }).join('');
  show('Race setup',label,html,null,'picker');
  const rect=button.getBoundingClientRect(),sheet=$('sheet');
  sheet.style.setProperty('--x',rect.x+'px');
  sheet.style.setProperty('--y',innerHeight-rect.y+8+'px');
  for(const row of sheet.querySelectorAll<HTMLButtonElement>('[data-option]')){
    row.onclick=()=>{
      const next=Number(row.dataset.option);
      close();
      if(next===select.selectedIndex)return;
      select.selectedIndex=next;
      select.dispatchEvent(new Event('change'));
    };
  }
}
function field(id:Selector,show:ShowDialog,close:()=>void){
  const control=$(id);
  let button=control.nextElementSibling as HTMLButtonElement|null;
  if(!button){
    button=document.createElement('button');
    button.className='field';button.id=id+'Button';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>picker(control,button!,show,close);
    control.hidden=true;control.after(button);
  }
  const opt=control.selectedOptions[0],symbol=id==='weather'&&control.value!=='dry'?'rain':symbols[id];
  button.innerHTML='<span>'+icon(symbol)+control.getAttribute('aria-label')+'</span><strong>'+(opt.dataset.short||opt.textContent)+'</strong>'+icon('down');
  button.disabled=control.disabled;
  button.title=opt.textContent!;
}
function artwork(event:RaceEvent,weather:Weather){
  const {round,land,light}=event;
  if(weather!=='dry')return light==='night'?'storm':weather==='rain'?'wet':'clearing';
  if(light==='night')return land==='desert'?'floodlit':'night';
  if(light==='dusk')return 'dusk';
  if(round===8)return 'harbour';
  if([3,7,11,13,14,16].includes(round))return 'forest';
  if([1,10,17,21].includes(round))return 'day';
  return 'stadium';
}
export function updateConsole(event:RaceEvent,mode:Mode,show:ShowDialog,close:()=>void){
  const trial=mode==='trial',weather=$('weather').value;
  for(const id of ['distance','difficulty','grid'])$(id+'Wrap').hidden=trial;
  for(const id of Object.keys(symbols) as Selector[])field(id,show,close);
  $('bestLap').hidden=!trial;
  if(trial){
    const best=personalBest(event,weather);
    $('pbTime').textContent=best?formatTime(best.time):'–:––.–––';
    $('ghostStatus').textContent=best?'Ghost loaded · 1 flying lap':'Set a clean lap to save a ghost';
  }
  const art=artwork(event,weather);
  const src='/assets/paddock-'+art+'.webp',image=$('raceArt');
  if(image.getAttribute('src')!==src){
    const next=new Image();
    next.id='raceArt';next.alt='';next.src=src;
    // Keep the previous artwork visible until the new image has decoded.
    image.dataset.next=src;
    next.decode().then(()=>{
      if(image.dataset.next!==src||!image.isConnected)return;
      image.replaceWith(next);
    }).catch(()=>{});
  }else delete image.dataset.next;
  $('garage').dataset.mode=mode;
  $('garage').dataset.weather=weather;
}

function choices<T extends string|number>(id:string,values:T[],current:T,format:(key:T)=>string){
  const options=values.map(key=>'<button data-value="'+key+'" aria-pressed="'+(key===current)+'">'+format(key)+'</button>').join('');
  return '<div class="chips" id="'+id+'" role="group" aria-labelledby="'+id+'Label">'+options+'</div>';
}
export function openSetup({event,laps,setup,qualifying,show,close,commit}:SetupOptions){
  const draft=setupFor(setup),air=conditions[draft.weather];
  const group=<K extends typeof adjustments[number]>(key:K,title:string,values:Setup[K][],format:(value:Setup[K])=>string)=>'<div class="tune-group"><h3 id="'+key+'Label">'+title+'</h3>'+
    choices(key,values,draft[key],format)+'<p id="'+key+'Info"></p></div>';
  show('RB21  /  '+event.city,'Car setup',
    '<div class="engineer-strip">'+icon(air.water?'rain':'sun')+air.label+' <span>'+air.temperature+' °C track</span><span>'+startFuel(event.length,laps).toFixed(1)+' kg fuel</span></div>'+
    group('tyre',qualifying?'Race tyres':'Starting tyres',['SOFT','MEDIUM','HARD','INTER','WET'],k=>ring(k)+compoundName[k])+
    group('wing','Aerodynamic balance',Object.keys(wings) as Wing[],k=>wings[k].label)+
    group('bias','Front brake bias',[56,59,62,65],n=>n+'%')+
    '<div class="sheet-actions"><button class="primary" id="applySetup" data-first>Apply setup'+icon('check')+'</button><button class="secondary" id="resetSetup">Recommended</button></div>',
    null,'narrow setup-sheet');
  const update=()=>{
    for(const key of adjustments){
      for(const b of $(key).querySelectorAll('button'))b.setAttribute('aria-pressed',String(String(draft[key])===b.dataset.value));
    }
    const wrong=air.water?draft.tyre!==air.tyre:['INTER','WET'].includes(draft.tyre);
    $('tyreInfo').classList.toggle('caution',wrong);
    $('tyreInfo').textContent=wrong?'Grip warning. '+compoundName[air.tyre]+' tyres suit these conditions better.':
      {SOFT:'Maximum grip on a short run. Wears quickly.',MEDIUM:'Balanced grip and wear on dry asphalt.',HARD:'Longer stints with less initial grip.',INTER:'Shallow grooves clear light surface water.',WET:'Deep grooves for standing water at speed.'}[draft.tyre];
    if(draft.weather==='clearing'&&!wrong)$('tyreInfo').textContent= laps===1?'Expect a drying line during the lap.':'The rain will stop. Plan a switch to slicks as the line dries.';
    if(qualifying)$('tyreInfo').textContent+=' Qualifying uses '+(air.water?compoundName[air.tyre].toLowerCase():'soft')+' tyres.';
    $('wingInfo').textContent={speed:'Less drag on the straights. Brake earlier for fast turns.',balanced:'A compromise between corner speed and straight-line speed.',grip:'More grip at speed. Expect a lower top speed.'}[draft.wing];
    $('biasInfo').textContent=draft.bias<60?'More rear braking helps the car turn in. Watch for rear lock-up.':'More front braking keeps the rear stable. Watch for front lock-up.';
  };
  for(const key of adjustments){
    for(const b of $(key).querySelectorAll('button'))b.onclick=()=>{
      if(key==='bias')draft.bias=Number(b.dataset.value);
      else if(key==='tyre')draft.tyre=b.dataset.value as Compound;
      else draft.wing=b.dataset.value as Wing;
      update();
    };
  }
  $('resetSetup').onclick=()=>{Object.assign(draft,setupFor({weather:draft.weather,tyre:laps===1&&!air.water?'SOFT':air.tyre}));update();};
  $('applySetup').onclick=()=>{commit(draft);close();};
  update();
}
