import {element as $,type ShowDialog} from './dom.ts';
import {controllers,wheelProfile,WheelInput,neutral,movement,saveWheel,pressedButton,
  wheelActions,bindWheelButton,clearWheelButton,validWheel,type WheelAction,type Neutral,type WheelDraft,type Control} from './wheel-input.ts';

interface Calibration {show:ShowDialog; close:()=>void; changed:()=>void}
type BindingButton=HTMLButtonElement & {dataset:{action:WheelAction}};

const steps=[
  ['rest','Centre the wheel','Press a button on each device, then move each pedal through its full travel. Release both pedals and centre the rim before recording.'],
  ['left','Turn left','Hold the wheel at your preferred full left lock. To match the cockpit wheel in Simulation, use 110° from centre.'],
  ['right','Turn right','Turn to the same angle on the right and hold it. Keep both pedals released.'],
  ['throttle','Full throttle','Centre the rim. Press the accelerator as far as you want it to travel, keeping the brake released.'],
  ['brake','Full brake','Release the accelerator. Press the brake to the pressure you want to count as full braking.']
] as const;
const meter=(key:string,label:string)=>'<div class="wheel-meter" id="meter-'+key+'"><b>'+label+'</b><div><i></i></div><span>0%</span></div>';
const binding=(key:string,label:string)=>'<button data-action="'+key+'" aria-pressed="false">'+label+'<kbd>Assign</kbd></button>';
const mapping=(b?:Control)=>b?'Button '+(b.index+1):'Assign';
const html='<div id="wheelSetup"><p id="wheelDevices"></p><div id="wheelSteps" aria-hidden="true">'+
  steps.map(()=>'<i></i>').join('')+'</div><p id="wheelNote" class="sheet-text"></p>'+
  '<div id="wheelValues">'+meter('steer','Steering')+meter('throttle','Throttle')+meter('brake','Brake')+'</div>'+
  '<div id="wheelBindings" hidden>'+Object.entries(wheelActions).map(([k,label])=>binding(k,label)).join('')+'</div>'+
  '<p id="wheelStatus" role="status"></p><div class="sheet-actions">'+
  '<button class="primary" id="wheelRecord" data-first></button><button id="wheelReset" class="secondary">Start over</button>'+
  '<button id="wheelRemove" class="secondary" hidden>Clear calibration</button></div></div>';

function meterValue(key:string,value:number){
  const root=$('meter-'+key),bar=root.querySelector('i')!,out=root.querySelector('span')!;
  const n=Math.round(100*value),label=(key==='steer'&&n>0?'+':'')+n+'%';
  if(out.textContent===label)return;
  out.textContent=label;
  bar.style.width=Math.abs(n)*(key==='steer'?.5:1)+'%';
  bar.style.left=(key==='steer'?50+Math.min(n,0)*.5:0)+'%';
}

// While capturing, the wheel can report a D-pad or trigger on any raw
// axis. Use keyboard, mouse or touch to advance each step deliberately.
export function calibrate({show,close,changed}:Calibration){
  let index:number=wheelProfile?steps.length:0,rest:Neutral[]=[],draft:WheelDraft=wheelProfile?structuredClone(wheelProfile):{buttons:{}};
  let handler:WheelInput|null,frame:number,choice:WheelAction|null=null,previous:Neutral[]=[],stored=false;
  show('Wheel & pedals','Calibrate',html,()=>{
    cancelAnimationFrame(frame);
    if(stored)changed();
  },'narrow steering-sheet');
  const primary=$('wheelRecord'),reset=$('wheelReset'),remove=$('wheelRemove');
  const buttons=$('wheelBindings').querySelectorAll<BindingButton>('button'),status=$('wheelStatus');
  const review=()=>index===steps.length;
  const select=(key:WheelAction|null)=>{
    choice=key;previous=neutral(controllers());
    for(const b of buttons){
      const id=b.dataset.action;
      b.setAttribute('aria-pressed',String(id===choice));
      b.querySelector('kbd')!.textContent=id===choice?'Listening':mapping(draft.buttons[id]);
    }
    status.textContent=choice?'Press the button to assign. Select the action again to clear it.':'';
  };
  const refresh=()=>{
    const done=review();
    $('dialogTag').textContent='Wheel & pedals'+(done?'':'   /   '+(index+1)+' of '+steps.length);
    $('dialogTitle').textContent=done?'Check inputs':steps[index][1];
    $('wheelNote').textContent=done?'Test the pedals and steering. Select an action to bind a button or paddle. The keyboard remains available.':steps[index][2];
    $('wheelSteps').hidden=done;
    [...$('wheelSteps').children].forEach((el,i)=>el.classList.toggle('on',i<=index));
    $('wheelBindings').hidden=!done;
    reset.hidden=index===0;remove.hidden=!wheelProfile||!done;
    primary.textContent=done?'Save calibration':index?'Record position':'Record centre';
    handler=done&&validWheel(draft)?new WheelInput(draft):null;
    select(null);
    for(const key of ['steer','throttle','brake'] as const)meterValue(key,0);
    primary.focus({preventScroll:true});
  };
  const save=(value:WheelDraft|null)=>{
    if(!saveWheel(value)){status.textContent='Could not save. Check browser storage and try again.';return;}
    stored=true;close();
  };
  for(const b of buttons)b.onclick=()=>{
    if(choice===b.dataset.action){
      delete draft.buttons[choice];select(null);
    }else select(b.dataset.action);
  };
  reset.onclick=()=>{index=0;draft={buttons:{...draft.buttons}};refresh();};
  remove.onclick=()=>save(null);
  primary.onclick=()=>{
    const pads=controllers();
    if(review()){save(draft);return;}
    if(!index){
      if(!pads.some(p=>p.axes.length)){
        status.textContent='No wheel detected. Connect a browser-compatible device and press a button on it.';return;
      }
      rest=neutral(pads);
    }else{
      const key=steps[index][0],b=movement(rest,pads,key,draft);
      if(!b){
        status.textContent='No matching movement detected. Hold the control in position while recording, or start over.';return;
      }
      if(key==='left')draft.steering={...b,left:b.end};
      else if(key==='right')draft.steering!.end=b.end;
      else if(key==='throttle'||key==='brake'){
        draft[key]=b;
        clearWheelButton(draft,b);
      }
    }
    index++;refresh();
  };
  const poll=()=>{
    if(!document.getElementById('wheelSetup')||!$('sheet').open)return;
    const pads=controllers();
    const state=handler?.read(pads);
    const headline=handler&&!state?'Reconnect the wheel and pedals':pads.length?pads.map(p=>p.id).join('   ·   '):'Waiting for a controller';
    if($('wheelDevices').textContent!==headline)$('wheelDevices').textContent=headline;
    if(review()){
      for(const key of ['steer','throttle','brake'] as const)meterValue(key,state?.[key]||0);
      if(choice){
        const press=pressedButton(pads,draft,previous);
        if(press){bindWheelButton(draft,choice,press);select(null);}
        else previous=neutral(pads);
      }
      for(const b of buttons)b.classList.toggle('lit',!!state?.buttons[b.dataset.action]);
    }else if(index){
      const key=steps[index][0],b=movement(rest,pads,key,draft);
      const amount=b?Math.min(1,Math.abs(b.end-b.rest)/(1+Math.abs(b.rest))):0;
      const steer=key==='left'||key==='right';
      meterValue(steer?'steer':key,key==='left'?-amount:amount);
    }
    frame=requestAnimationFrame(poll);
  };
  refresh();poll();
}
