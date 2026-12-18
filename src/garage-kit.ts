import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import decoder from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import wrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

// Let Vite fingerprint both decoder files and include them in the offline install.
export async function garageKit(){
  const manager=new T.LoadingManager();
  manager.setURLModifier(path=>path==='draco_decoder.wasm'?decoder:path==='draco_wasm_wrapper.js'?wrapper:path);
  const draco=new DRACOLoader(manager).setWorkerLimit(2);
  const loader=new GLTFLoader().setDRACOLoader(draco);
  async function model(file:string){
    const {scene}=await loader.loadAsync('./models/'+file+'.glb');
    const parts:Record<string,T.BufferGeometry>={};
    scene.traverse(o=>{
      if(o instanceof T.Mesh){
        o.geometry.name=o.name;parts[o.name]=o.geometry;
        o.material.dispose();
      }
    });
    return parts;
  }
  const map=async(name:string)=>{
    const tex=await new T.TextureLoader().loadAsync('./textures/'+name+'.webp');
    tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=4;
    return tex;
  };
  try{
    const [driver,rival,circuit,twill,resin,rotor]=await Promise.all([
      model('driver'),model('rival'),model('circuit'),map('twill'),map('resin'),map('rotor')
    ]);
    return {driver,rival,circuit,twill,resin,rotor};
  }finally{draco.dispose();}
}
export type GarageKit=Awaited<ReturnType<typeof garageKit>>;
