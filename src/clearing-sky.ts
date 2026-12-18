import * as T from 'three';

// Blend the panoramas in linear light without rebuilding a cube map every
// frame. The direction is evaluated separately for the road and mirrors.
export function panorama(scene:T.Scene,wet:T.Texture,dry:T.Texture,sun:T.Vector3,water:number){
  const uniforms={sunDirection:{value:sun.clone().normalize()},water:{value:water},storm:{value:wet},clearSky:{value:dry},mixSky:{value:0},
    orientation:{value:new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromEuler(scene.backgroundRotation).invert())}};
  const material=new T.ShaderMaterial({uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 ray,worldRay;
      uniform mat3 orientation;
      void main(){
        ray=orientation*position;worldRay=position;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`,
    fragmentShader:`
      #include <common>
      varying vec3 ray,worldRay;
      uniform sampler2D storm,clearSky;
      uniform float mixSky,water;
      uniform vec3 sunDirection;
      void main(){
        vec2 coord=equirectUv(normalize(ray));
        vec3 base=mix(texture2D(storm,coord),texture2D(clearSky,coord),mixSky).rgb;
        vec3 v=normalize(worldRay);
        float mu=clamp(dot(v,sunDirection),-1.,1.);
        float altitude=max(.0,v.y);
        float airMass=1./sqrt(.004+altitude*altitude);
        vec3 transmittance=exp(-vec3(.035,.072,.148)*airMass);
        float rayleigh=.75*(1.+mu*mu);
        float mie=.36/pow(1.64-1.6*mu,1.5);
        float visibility=1.-water*(1.-mixSky);
        vec3 scatter=(1.-transmittance)*rayleigh*vec3(.48,.61,.91);
        vec3 amber=mix(vec3(1.,.48,.18),vec3(1.,.91,.75),smoothstep(.12,.52,sunDirection.y));
        vec3 sky=base*(.66+.28*transmittance)+scatter*.31+amber*(.064*mie+.021*airMass);
        gl_FragColor=vec4(mix(base,sky,visibility),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const box=new T.Mesh(new T.BoxGeometry(2,2,2),material);
  box.frustumCulled=false;box.renderOrder=-100;scene.add(box);
  return uniforms.mixSky;
}

interface Forecast { water:number; night:boolean; dusk:boolean; forest:boolean; software:boolean }
export function clearingSky(scene:T.Scene,sky:T.Texture,dry:T.Texture,sun:T.DirectionalLight,ambient:T.HemisphereLight,road:T.MeshPhongMaterial|T.MeshStandardMaterial,{water,night,dusk,forest,software}:Forecast){
  const blend=night?null:panorama(scene,sky,dry,sun.position,water);
  const fog=scene.fog as T.FogExp2,initialFog=fog.density;
  const painted:[T.Color,T.Color,T.Color][]=[];
  const tint=(target:T.Color,value:T.ColorRepresentation)=>painted.push([target,target.clone(),new T.Color(value)]);
  tint(road.color,0xb8bdc3);
  if(software&&road instanceof T.MeshPhongMaterial)tint(road.specular,0x080909);
  if(!night){
    tint(fog.color,dusk?0xe3b393:0xc4d0d8);
    tint(sun.color,dusk?0xffb06f:forest?0xffd099:0xffe2bc);
    tint(ambient.color,0xc8deff);
  }
  const dark=sun.intensity,bright=dusk?4.28:forest?5.84:4.1;
  let last:number|undefined;
  const illuminate=(amount:number)=>{
    if(amount===last)return;
    last=amount;
    fog.density=initialFog-water*amount*(night?.0022:.003);
    for(const [target,a,b] of painted)target.lerpColors(a,b,amount);
    if(road instanceof T.MeshPhongMaterial)road.shininess=70-64*amount;
    else{
      road.bumpScale=.021-.009*amount;
      road.envMapIntensity=.55-.46*amount;
    }
    if(!night){
      blend!.value=amount;
      sun.intensity=dark+(bright-dark)*amount;
      ambient.intensity=1.98-.71*amount;
    }
  };
  illuminate.dispose=()=>{if(dusk)dry.dispose();};
  return illuminate;
}
