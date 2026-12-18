import {Temporal} from './temporal.ts';
import type {DriverView} from './driver-view.ts';
import type {Drive} from './physics.ts';
import * as T from 'three';
import {clamp,type RaceEvent} from './data.ts';

// Scene colour stays in linear HDR until the final exposure. At quarter
// resolution the alpha channel carries the visible sky, then the amount
// of sun that reaches each ray through the silhouettes of trees and stands.
const vertexShader=`
  varying vec2 coord;
  void main(){
    coord=position.xy*.5+.5;
    gl_Position=vec4(position.xy,0.,1.);
  }`;
const highlights=`
  varying vec2 coord;
  uniform sampler2D frame,depthMap;
  uniform vec2 pixel;
  vec4 sampleLight(vec2 p){
    vec3 light=min(vec3(7.),texture2D(frame,p).rgb);
    float peak=max(light.r,max(light.g,light.b));
    return vec4(light*smoothstep(.68,2.3,peak),step(.999995,texture2D(depthMap,p).r));
  }
  void main(){
    vec2 diag=vec2(pixel.x,-pixel.y);
    gl_FragColor=.25*(sampleLight(coord-pixel)+sampleLight(coord+pixel)+
                       sampleLight(coord-diag)+sampleLight(coord+diag));
  }`;
const diffusion=`
  varying vec2 coord;
  uniform sampler2D source;
  uniform vec2 pixel,sun;
  uniform float direct;
  vec3 spread(vec2 stepSize){
    vec3 c=texture2D(source,coord+stepSize).rgb+texture2D(source,coord-stepSize).rgb;
    stepSize=vec2(stepSize.y,-stepSize.x);
    return c+texture2D(source,coord+stepSize).rgb+texture2D(source,coord-stepSize).rgb;
  }
  void main(){
    vec3 glow=.16*texture2D(source,coord).rgb+
              .14*spread(pixel*vec2(4.,4.))+.07*spread(pixel*vec2(0.,12.));
    float rays=0.;
    if(direct>0.){
      // Short, jittered samples reduce banding as branches move past the sun.
      float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      vec2 v=sun-coord;
      for(int i=0;i<18;i++){
        float t=(float(i)+offset)/18.;
        vec2 p=coord+v*t;
        float sky=texture2D(source,p).a;
        rays+=sky*(1.-.52*t);
      }
      rays*=direct/13.32;
    }
    gl_FragColor=vec4(glow,rays);
  }`;
const exposure=`
  varying vec2 coord;
  uniform sampler2D frame,depthMap,light;
  uniform vec2 pixel,sun,extent,vanish;
  uniform vec3 tint;
  uniform float direct,travel,night;
  void main(){
    vec2 edge=coord*2.-1.;
    float depth=texture2D(depthMap,coord).r;
    float z=.09/(1.-depth+depth*(.09/3400.));
    vec3 colour=texture2D(frame,coord).rgb;
    // Reproject along the direction of travel. The central car and the
    // cockpit remain sharp, as do the horizon and distant braking boards.
    float shutter=travel*smoothstep(.37,.98,abs(edge.x))*
                  smoothstep(1.7,3.1,z)*(1.-smoothstep(54.,170.,z));
    if(shutter>.0001){
      vec2 delta=(coord-vanish)*(shutter/(z+shutter));
      delta/=max(1.,length(delta/pixel)*pixel.y*63.);
      colour=(colour+texture2D(frame,coord-delta*.25).rgb+
             texture2D(frame,coord+delta*.25).rgb+
             texture2D(frame,coord-delta*.50).rgb+
             texture2D(frame,coord+delta*.50).rgb)*.2;
    }
    vec4 scatter=texture2D(light,coord);
    colour+=scatter.rgb*mix(.069,.18,night);
    if(direct>0.){
      vec2 angular=(coord-sun)*extent;
      float radius=length(angular);
      float openSky=step(.999995,depth);
      float disk=1.-smoothstep(.005,.0075,radius);
      float air=1.-exp(-z*.047);
      float haze=exp(-2.8*radius)*(.059+.42*air);
      float glare=exp(-6.6*radius)*1.09+exp(-21.*radius)*2.8;
      colour+=tint*(scatter.a*(haze+glare*.32)+
                    direct*openSky*(disk*15.+glare));
    }
    float lum=dot(colour,vec3(.2126,.7152,.0722));
    colour=mix(vec3(lum),colour,mix(.91,.98,night));
    colour*=1.-.095*smoothstep(.42,1.93,dot(edge,edge));
    gl_FragColor=vec4(colour,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

type ExposureUniforms=Record<'frame'|'source'|'light',T.IUniform<T.Texture>>
  & Record<'pixel'|'extent'|'sun'|'vanish',T.IUniform<T.Vector2>>
  & Record<'direct'|'travel'|'night',T.IUniform<number>>
  & {depthMap:T.IUniform<T.DepthTexture|null>;tint:T.IUniform<T.Color>};

export class Optics{
  temporal=new Temporal(vertexShader);
  frame:T.WebGLRenderTarget;
  source:T.WebGLRenderTarget;
  light:T.WebGLRenderTarget;
  sunlight:T.Vector3;
  ray:T.Vector3;
  strength:number;
  screen:T.Scene;
  camera:T.OrthographicCamera;
  uniforms:ExposureUniforms;
  passes:T.ShaderMaterial[];
  quad:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  declare visor?:T.Points<T.BufferGeometry,T.ShaderMaterial>;
  constructor(renderer:T.WebGLRenderer,event:RaceEvent,direction:T.Vector3,msaa:number){
    const samples=Math.min(msaa,renderer.capabilities.maxSamples);
    this.frame=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType,samples,depthTexture:new T.DepthTexture(8,8)});
    this.source=new T.WebGLRenderTarget(2,2,{type:T.HalfFloatType,depthBuffer:false});
    this.light=this.source.clone();
    const night=event.light==='night',dusk=event.light==='dusk';
    this.sunlight=direction.clone().normalize();this.ray=new T.Vector3();
    this.strength=night?0:dusk?.96:.64;
    this.screen=new T.Scene();this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.uniforms={
      frame:{value:this.frame.texture},depthMap:{value:this.frame.depthTexture},
      source:{value:this.source.texture},light:{value:this.light.texture},
      pixel:{value:new T.Vector2()},extent:{value:new T.Vector2()},sun:{value:new T.Vector2()},
      vanish:{value:new T.Vector2()},direct:{value:0},travel:{value:0},night:{value:night?1:0},
      tint:{value:new T.Color(dusk?0xffaf64:0xffdb9f)}
    };
    this.passes=[highlights,diffusion,exposure].map(fragmentShader=>new T.ShaderMaterial({
      uniforms:this.uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false
    }));
    const triangle=new T.BufferGeometry();
    triangle.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.quad=new T.Mesh(triangle,this.passes[0]);this.quad.frustumCulled=false;this.screen.add(this.quad);
  }
  resize(w:number,h:number){
    this.temporal.resize(w,h);this.frame.setSize(w,h);
    this.source.setSize(Math.ceil(w/4),Math.ceil(h/4));
    this.light.setSize(this.source.width,this.source.height);
    this.uniforms.pixel.value.set(1/w,1/h);
  }
  draw(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,eye:DriverView,drive:Drive,shelter:number,clear:number,cut:boolean){
    this.temporal.begin(camera,cut);
    renderer.setRenderTarget(this.frame);renderer.render(scene,camera);
    this.camera.layers.set(0);this.quad.material=this.temporal.material;
    const result=this.temporal.accumulate(camera,this.frame);
    renderer.setRenderTarget(result);renderer.render(this.screen,this.camera);
    this.uniforms.frame.value=result.texture;
    const u=this.uniforms,dir=this.ray.copy(this.sunlight).transformDirection(camera.matrixWorldInverse);
    const f=camera.projectionMatrix.elements,uv=u.sun.value;
    u.extent.value.set(2/f[0],2/f[5]);
    const divisor=Math.max(-dir.z,.01);
    uv.set(.5+.5*f[0]*dir.x/divisor,.5+.5*f[5]*dir.y/divisor);
    const edge=Math.max(Math.abs(.5-uv.x),Math.abs(.5-uv.y));
    u.direct.value=dir.z<0?this.strength*clear*clamp((.90-edge)*3.1,0,1)*(1-shelter):0;
    const moving=eye.motion&&!drive.reverse;
    const fwd=drive.circuit.at(drive.distance).yaw+drive.heading-drive.bodyYaw-eye.yaw;
    u.vanish.value.set(.5+.5*f[0]*clamp(fwd,-.4,.4),.5+.5*f[5]*Math.sin(-eye.pitch));
    u.travel.value=moving?clamp((drive.speed-18)/74,0,1)*drive.speed*(eye.shutter??1)/165:0;
    for(const [i,target] of [this.source,this.light,null].entries()){
      this.quad.material=this.passes[i];
      // Only the final pass samples the scene through the visor. It
      // must never feed droplets back into the light diffusion buffer.
      this.camera.layers.set(0);
      if(!target)this.camera.layers.enable(1);
      renderer.setRenderTarget(target);renderer.render(this.screen,this.camera);
    }
  }
  dispose(){
    if(this.visor){this.visor.geometry.dispose();this.visor.material.dispose();}
    this.temporal.dispose();this.frame.dispose();this.light.dispose();this.source.dispose();
    this.quad.geometry.dispose();this.passes.forEach(pass=>pass.dispose());
  }
}
