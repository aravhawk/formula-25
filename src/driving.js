import {read,write} from './data.js';

// Presets only set the controls the driver can also change individually.
// Derive the selected preset so a change from the pause menu counts too.
export const presets={
  Guided:{brakeAssist:'on',traction:'full',abs:'on',steering:'on',gearbox:'auto',starts:'auto',line:'on'},
  Sport:{brakeAssist:'off',traction:'medium',abs:'on',steering:'on',gearbox:'auto',starts:'auto',line:'on'},
  Simulation:{brakeAssist:'off',traction:'off',abs:'off',steering:'off',gearbox:'manual',starts:'clutch',line:'off'}
};
export function drivingSettings(){
  return Object.fromEntries(Object.entries(presets.Sport).map(([key,fallback])=>{
    const value=read(key,fallback);
    return [key,Object.values(presets).some(p=>p[key]===value)?value:fallback];
  }));
}
export function presetName(settings){
  return Object.keys(presets).find(name=>Object.entries(presets[name]).every(([k,v])=>settings[k]===v))||'Custom';
}
export function choosePreset(name){
  if(!Object.hasOwn(presets,name))return;
  for(const [key,value] of Object.entries(presets[name]))write(key,value);
}
export function assistsFor(settings){
  return {tc:{full:1,medium:.5,off:0}[settings.traction],abs:settings.abs==='on',
    steer:settings.steering==='on',brake:settings.brakeAssist==='on'};
}
