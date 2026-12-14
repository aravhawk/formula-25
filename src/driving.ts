import {read,write} from './data.ts';

// Presets only set the controls the driver can also change individually.
// Derive the selected preset so a change from the pause menu counts too.
export const presets={
  Guided:{brakeAssist:'on',traction:'full',abs:'on',steering:'on',gearbox:'auto',starts:'auto',line:'on'},
  Sport:{brakeAssist:'off',traction:'medium',abs:'on',steering:'on',gearbox:'auto',starts:'auto',line:'on'},
  Simulation:{brakeAssist:'off',traction:'off',abs:'off',steering:'off',gearbox:'manual',starts:'clutch',line:'off'}
} as const;
export type Preset=keyof typeof presets;
export type DrivingSettings={-readonly [K in keyof typeof presets.Sport]:(typeof presets)[Preset][K]};
export type Assists=ReturnType<typeof assistsFor>;
export function drivingSettings():DrivingSettings{
  return Object.fromEntries(Object.entries(presets.Sport).map(([key,fallback])=>{
    const value=read(key,fallback);
    return [key,Object.values(presets).some(p=>p[key as keyof DrivingSettings]===value)?value:fallback];
  })) as DrivingSettings;
}
export function presetName(settings:DrivingSettings){
  return (Object.keys(presets) as Preset[]).find(name=>Object.entries(presets[name]).every(([k,v])=>settings[k as keyof DrivingSettings]===v))||'Custom';
}
export function choosePreset(name:string){
  if(!Object.hasOwn(presets,name))return;
  for(const [key,value] of Object.entries(presets[name as Preset]))write(key,value);
}
export function assistsFor(settings:DrivingSettings){
  return {tc:{full:1,medium:.5,off:0}[settings.traction],abs:settings.abs==='on',
    steer:settings.steering==='on',brake:settings.brakeAssist==='on'};
}
