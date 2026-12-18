import {WebGLRenderer,type WebGLRendererParameters} from 'three';
import {read} from './data.ts';

export interface GraphicsSettings { quality:string; lite?:boolean }
const cpu=/swiftshader|llvmpipe|software|lavapipe/i;
let glSoftware:boolean|undefined;
export const graphicsPrefs=()=>({quality:read('quality','auto')});

// WebGL 2 is the only 3D renderer. Without it the caller draws the circuit on a 2D canvas.
export function createGraphics(settings:GraphicsSettings){
  if(settings.lite||new URLSearchParams(location.search).has('lite'))return;
  let renderer;
  try{
    const params:WebGLRendererParameters={alpha:false,powerPreference:'high-performance',antialias:glSoftware!==true&&settings.quality!=='performance'};
    renderer=new WebGLRenderer(params);
    const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
    glSoftware=!!info&&cpu.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
    if(glSoftware&&params.antialias){
      renderer.dispose();renderer.forceContextLoss();
      renderer=new WebGLRenderer({...params,antialias:false});
    }
    return {renderer,software:glSoftware};
  }catch(error){renderer?.dispose();console.warn('WebGL initialization',error instanceof Error?error.message:error);}
}

const tiers={
  performance:{pixels:1.6e6,shadow:0,samples:0,probe:0,floor:.5},
  medium:{pixels:2.5e6,shadow:1024,samples:0,probe:0,floor:.55},
  high:{pixels:4.2e6,shadow:2048,samples:0,probe:64,floor:.6},
  ultra:{pixels:8.3e6,shadow:3840,samples:2,probe:128,floor:.7},
  extreme:{pixels:14.7e6,shadow:3840,samples:4,probe:256,floor:.8}
};
export function graphicsTier(name:string,cpu:boolean,mobile:boolean){
  const selected=Object.hasOwn(tiers,name)?name as keyof typeof tiers:cpu||mobile?'performance':'high';
  const tier=tiers[selected];
  return {...tier,low:!tier.shadow,ultra:tier.shadow>=3840,pixels:cpu&&selected==='performance'?285000:tier.pixels};
}
export type Tier=ReturnType<typeof graphicsTier>;
