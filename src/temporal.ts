import * as T from 'three';

// Pixel offsets from bases 2 and 3. A centred sequence leaves the optical
// axis fixed over a complete cycle, including when the car is stationary.
const offsets=[[0,-1/6],[-.25,1/6],[.25,-7/18],[-.375,-1/18],[.125,5/18],[-.125,-5/18],[.375,1/18],[0,7/18]];
const resolve=`
  varying vec2 coord;
  uniform sampler2D current,depthMap,previous;
  uniform mat4 reprojection;
  uniform vec2 pixel,jitter;
  uniform float trust;
  void main(){
    float d=texture2D(depthMap,coord).r;
    vec4 back=reprojection*vec4(coord*2.-1.,d*2.-1.,1.);
    vec2 old=back.xy/max(back.w,.0001)*.5+.5;
    // The near field moves with the chassis, not the static world.
    bool cockpit=d<.967;
    if(cockpit)old=coord+jitter;
    vec4 history=texture2D(previous,old);
    vec3 c=texture2D(current,coord).rgb;
    vec3 lo=c,hi=c,mean=vec3(0.);
    for(int i=0;i<4;i++){
      vec2 shift=i==0?vec2(1,0):i==1?vec2(-1,0):i==2?vec2(0,1):vec2(0,-1);
      vec3 tap=texture2D(current,coord+pixel*shift).rgb;
      mean+=tap*.25;lo=min(lo,tap);hi=max(hi,tap);
    }
    float valid=step(max(abs(old.x-.5),abs(old.y-.5)),.4999);
    float expected=cockpit?d:back.z/max(back.w,.0001)*.5+.5;
    valid*=1.-smoothstep(.0007,.0025+(.99-d)*.001,abs(history.a-expected));
    float speed=length((coord-old)/pixel);
    float blend=trust*valid*mix(.67,.31,smoothstep(1.,13.,speed));
    vec3 sharp=clamp(c+.35*(c-mean),lo,hi);
    gl_FragColor=vec4(mix(sharp,clamp(history.rgb,lo,hi),blend),d);
  }`;

export class Temporal{
  read=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  write=this.read.clone();
  previous=new T.Matrix4();
  inverse=new T.Matrix4();
  offset=new T.Vector2();
  samples=0;
  uniforms={
    current:{value:null as T.Texture|null},previous:{value:this.read.texture},depthMap:{value:null as T.DepthTexture|null},
    reprojection:{value:new T.Matrix4()},pixel:{value:new T.Vector2()},jitter:{value:new T.Vector2()},trust:{value:0}
  };
  material:T.ShaderMaterial;
  constructor(vertexShader:string){
    this.material=new T.ShaderMaterial({vertexShader,fragmentShader:resolve,uniforms:this.uniforms,depthWrite:false,depthTest:false});
  }
  resize(w:number,h:number){
    this.read.setSize(w,h);this.write.setSize(w,h);
    this.uniforms.pixel.value.set(1/w,1/h);this.samples=0;
  }
  begin(camera:T.PerspectiveCamera,reset:boolean){
    if(reset)this.samples=0;
    const [x,y]=offsets[this.samples%offsets.length],u=this.uniforms;
    u.jitter.value.set(x,y).sub(this.offset).multiply(u.pixel.value);
    this.offset.set(x,y);
    const e=camera.projectionMatrix.elements;
    e[8]+=2*x*u.pixel.value.x;e[9]+=2*y*u.pixel.value.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  accumulate(camera:T.PerspectiveCamera,frame:T.WebGLRenderTarget){
    const u=this.uniforms;
    this.inverse.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    u.reprojection.value.multiplyMatrices(this.previous,this.inverse);
    this.previous.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    camera.updateProjectionMatrix();
    u.trust.value=this.samples++?1:0;
    u.previous.value=this.read.texture;u.current.value=frame.texture;u.depthMap.value=frame.depthTexture;
    const target=this.write;this.write=this.read;this.read=target;
    return target;
  }
  dispose(){this.material.dispose();this.read.dispose();this.write.dispose();}
}
