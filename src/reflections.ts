import * as T from 'three';

// Update a face per frame. The first capture fills the entire cube. Use
// raw radiance for the tight lacquer lobe and keep the HDR for diffuse IBL.
export class Reflections{
  target:T.WebGLCubeRenderTarget;
  camera:T.CubeCamera;
  sample:T.IUniform<T.CubeTexture|null>;
  face=0;
  constructor(size:number){
    this.target=new T.WebGLCubeRenderTarget(size,{type:T.HalfFloatType});
    this.camera=new T.CubeCamera(.4,235,this.target);
    this.camera.layers.enable(1);
    this.sample={value:this.target.texture};
  }
  bind(group:T.Object3D){
    const finishes=new Set<T.MeshPhysicalMaterial>();
    group.traverse(o=>{
      if(o instanceof T.Mesh&&o.material instanceof T.MeshPhysicalMaterial)finishes.add(o.material);
    });
    for(const mat of finishes){
      const compile=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey();
      mat.customProgramCacheKey=()=>key+'-lacquer';
      mat.onBeforeCompile=(shader,renderer)=>{
        compile(shader,renderer);shader.uniforms.localLight=this.sample;
        shader.fragmentShader='uniform samplerCube localLight;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
          vec3 V=normalize(vViewPosition);
          vec3 reflectedRay=inverseTransformDirection(reflect(-V,normal),viewMatrix);
          float fresnel=.04+.96*pow(1.-saturate(dot(normal,V)),5.);
          outgoingLight+=textureCube(localLight,reflectedRay).rgb*material.clearcoat*fresnel*.68;
          #include <opaque_fragment>
        `);
      };
    }
  }
  capture(renderer:T.WebGLRenderer,scene:T.Scene,car:T.Group,cut:boolean){
    const {camera,target}=this;
    camera.position.copy(car.position);camera.position.y+=.94;
    const old=renderer.getRenderTarget(),shadow=renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate=false;car.visible=false;this.sample.value=null;
    try{
      if(cut)camera.update(renderer,scene);
      else{
        camera.updateMatrixWorld();
        renderer.setRenderTarget(target,this.face);
        renderer.render(scene,camera.children[this.face] as T.Camera);
        this.face=(this.face+1)%6;
      }
    }finally{
      this.sample.value=target.texture;car.visible=true;renderer.shadowMap.autoUpdate=shadow;
      renderer.setRenderTarget(old);
    }
  }
  dispose(){this.target.dispose();}
}
