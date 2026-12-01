import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export interface LoadedCharacter {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface CharacterInstance {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
  currentAction: string | null;
}

function createPoxelAnimations(): THREE.AnimationClip[] {
  function makeTrack(boneName: string, times: number[], eulers: [number, number, number][]) {
    const values: number[] = [];
    for (const [x, y, z] of eulers) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YXZ"));
      values.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.QuaternionKeyframeTrack(boneName + ".quaternion", times, values);
  }

  // Base rest quaternion for Poxel leg bones in player.fbx (points straight down)
  const restLegQ = new THREE.Quaternion(0.7071068, 0, -0.7071068, 0);

  function makeLegTrack(boneName: string, times: number[], anglesZ: number[]) {
    const values: number[] = [];
    for (const angleZ of anglesZ) {
      // Rotating around local Z axis swings the leg forward (+Z) and backward (-Z) in character space
      const qDelta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angleZ);
      const q = restLegQ.clone().multiply(qDelta);
      values.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.QuaternionKeyframeTrack(boneName + ".quaternion", times, values);
  }

  // 1. holding-right: aims blaster forward with grounded resting legs
  const holdingTracks = [
    makeTrack("ArmR1", [0, 1], [[1.4, 0, -0.2], [1.42, 0, -0.2]]),
    makeTrack("ArmR2", [0, 1], [[0.2, 0, 0], [0.22, 0, 0]]),
    makeTrack("ArmL1", [0, 1], [[1.3, 0, 0.35], [1.32, 0, 0.35]]),
    makeTrack("ArmL2", [0, 1], [[0.3, 0, 0], [0.32, 0, 0]]),
    makeLegTrack("LegL1", [0, 1], [0, 0]),
    makeLegTrack("LegR1", [0, 1], [0, 0]),
    makeTrack("Spine1", [0, 1], [[0, 0, 0], [0.03, 0, 0]]),
    makeTrack("Rig1", [0, 1], [[Math.PI / 2, 0, 0], [Math.PI / 2, 0, 0]]),
  ];
  const holdingClip = new THREE.AnimationClip("holding-right", 1, holdingTracks);

  // 2. sprint: energetic, grounded voxel walking/running stride (no 180-degree flips)
  const sprintTracks = [
    makeLegTrack("LegL1", [0, 0.15, 0.3, 0.45, 0.6], [0.42, 0, -0.42, 0, 0.42]),
    makeLegTrack("LegR1", [0, 0.15, 0.3, 0.45, 0.6], [-0.42, 0, 0.42, 0, -0.42]),
    makeTrack("ArmR1", [0, 0.3, 0.6], [[1.38, 0, -0.18], [1.44, 0, -0.2], [1.38, 0, -0.18]]),
    makeTrack("ArmL1", [0, 0.3, 0.6], [[1.22, 0, 0.32], [1.34, 0, 0.36], [1.22, 0, 0.32]]),
    makeTrack("Spine1", [0, 0.15, 0.3, 0.45, 0.6], [[0.03, 0.03, 0], [0, 0, 0], [0.03, -0.03, 0], [0, 0, 0], [0.03, 0.03, 0]]),
    makeTrack("Rig1", [0, 0.6], [[Math.PI / 2, 0, 0], [Math.PI / 2, 0, 0]]),
  ];
  const sprintClip = new THREE.AnimationClip("sprint", 0.6, sprintTracks);

  // 3. die: falls backward 90 degrees right where the player was standing and rests flat on ground
  const dieTracks: THREE.KeyframeTrack[] = [
    makeTrack("Rig1", [0, 0.35], [[Math.PI / 2, 0, 0], [0, 0, 0]]),
    makeTrack("ArmR1", [0, 0.35], [[1.4, 0, -0.2], [0.3, 0, -0.6]]),
    makeTrack("ArmL1", [0, 0.35], [[1.3, 0, 0.35], [0.3, 0, 0.6]]),
    makeLegTrack("LegL1", [0, 0.35], [0, 0.08]),
    makeLegTrack("LegR1", [0, 0.35], [0, -0.08]),
  ];
  const dieClip = new THREE.AnimationClip("die", 0.35, dieTracks);

  // 4. emote-no: punchy hit recoil
  const hitTracks = [
    makeTrack("Spine2", [0, 0.08, 0.2], [[0, 0, 0], [-0.15, 0.2, 0], [0, 0, 0]]),
    makeTrack("Neck1", [0, 0.08, 0.2], [[0, 0, 0], [0, -0.3, 0], [0, 0, 0]]),
  ];
  const hitClip = new THREE.AnimationClip("emote-no", 0.2, hitTracks);

  // 5. jump: airborne action pose with leg tuck and steady weapon grip
  const jumpTracks = [
    makeLegTrack("LegL1", [0, 0.4], [-0.35, -0.25]),
    makeLegTrack("LegR1", [0, 0.4], [0.3, 0.2]),
    makeTrack("ArmR1", [0, 0.4], [[1.4, 0, -0.2], [1.4, 0, -0.2]]),
    makeTrack("ArmL1", [0, 0.4], [[1.25, 0, 0.35], [1.25, 0, 0.35]]),
    makeTrack("Spine1", [0, 0.4], [[0.05, 0, 0], [0.05, 0, 0]]),
    makeTrack("Rig1", [0, 0.4], [[Math.PI / 2, 0, 0], [Math.PI / 2, 0, 0]]),
  ];
  const jumpClip = new THREE.AnimationClip("jump", 0.4, jumpTracks);

  return [holdingClip, sprintClip, dieClip, hitClip, jumpClip];
}

class GameAssetsLoader {
  private loader = new GLTFLoader();
  private fbxLoader = new FBXLoader();
  private textureLoader = new THREE.TextureLoader();
  private cache = new Map<string, Promise<any>>();
  private poxelBasePromise: Promise<THREE.Group> | null = null;
  private poxelSkinTextures = new Map<string, THREE.Texture>();

  private loadGltf(url: string) {
    if (!this.cache.has(url)) {
      const promise = this.loader.loadAsync(url).then((gltf) => {
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if ((mesh as THREE.Mesh).isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        return gltf;
      });
      this.cache.set(url, promise);
    }
    return this.cache.get(url)!;
  }

  private async loadPoxelBase(): Promise<THREE.Group> {
    if (!this.poxelBasePromise) {
      this.poxelBasePromise = this.fbxLoader.loadAsync(
        "/models/CharactersPoxel/player.fbx",
      );
    }
    return this.poxelBasePromise;
  }

  async loadPoxelCharacter(skinUrl: string): Promise<LoadedCharacter> {
    const base = await this.loadPoxelBase();
    const cloned = SkeletonUtils.clone(base) as THREE.Group;

    let texture = this.poxelSkinTextures.get(skinUrl);
    if (!texture) {
      texture = await this.textureLoader.loadAsync(skinUrl);
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.colorSpace = THREE.SRGBColorSpace;
      this.poxelSkinTextures.set(skinUrl, texture);
    }

    cloned.traverse((child) => {
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = child as THREE.SkinnedMesh;
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false;
        sm.material = new THREE.MeshStandardMaterial({
          map: texture,
          roughness: 0.85,
          metalness: 0.1,
        });
      }
    });

    // Wrap in a clean root group with identity scale (1, 1, 1).
    // The cloned FBX character mesh has POXEL_CHARACTER_SCALE applied to it.
    // This gives an exact mini-voxel height of ~0.77m (matching Poxel.io).
    // Overhead nametags and effects added to root stay in world scale meters!
    const root = new THREE.Group();
    cloned.scale.setScalar(POXEL_CHARACTER_SCALE);
    root.add(cloned);

    const animations = createPoxelAnimations();
    return { scene: root, animations };
  }

  async loadCharacter(url: string): Promise<LoadedCharacter> {
    if (url.endsWith(".png") || url.includes("Poxel") || !url.endsWith(".glb")) {
      const skinUrl = url.endsWith(".png")
        ? url
        : "/models/CharactersPoxel/green.png";
      return this.loadPoxelCharacter(skinUrl);
    }
    const gltf = await this.loadGltf(url);
    return { scene: gltf.scene, animations: gltf.animations };
  }

  async loadProp(url: string): Promise<THREE.Group> {
    const gltf = await this.loadGltf(url);
    return gltf.scene;
  }

  spawnCharacter(base: LoadedCharacter): CharacterInstance {
    const model = SkeletonUtils.clone(base.scene) as THREE.Object3D;
    model.traverse((obj) => {
      obj.userData.isCharacterPart = true;
    });
    const mixer = new THREE.AnimationMixer(model);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of base.animations) {
      actions[clip.name] = mixer.clipAction(clip);
    }
    return { model, mixer, actions, currentAction: null };
  }

  spawnProp(base: THREE.Group): THREE.Object3D {
    return SkeletonUtils.clone(base) as THREE.Object3D;
  }

  /** Plays the dedicated death animation cleanly, stopping all other tracks and clamping the pose on the ground. */
  playDeath(instance: CharacterInstance) {
    instance.mixer.stopAllAction();
    instance.model.position.y = 0;
    const rig = instance.model.getObjectByName("Rig1");
    if (rig) {
      rig.position.set(0, 0, 0);
    }
    const dieAction = instance.actions["die"];
    if (dieAction) {
      dieAction.reset();
      dieAction.setLoop(THREE.LoopOnce, 1);
      dieAction.clampWhenFinished = true;
      dieAction.play();
      instance.currentAction = "die";
    }
  }

  /** Cleans up death pose and transitions cleanly back to standing/holding action on respawn. */
  resetCharacterAfterDeath(instance: CharacterInstance, defaultAction = "holding-right") {
    instance.mixer.stopAllAction();
    const rig = instance.model.getObjectByName("Rig1");
    if (rig) {
      rig.position.set(0, 0, 0);
      rig.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0, "YXZ"));
    }
    const action = instance.actions[defaultAction];
    if (action) {
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      action.play();
      instance.currentAction = defaultAction;
    }
  }

  /** Cross-fades to a new animation by name. No-op if already playing it or clip missing. */
  playAction(instance: CharacterInstance, name: string, fadeTime = 0.2, loopOnce = false) {
    // If currently playing death animation, do NOT allow regular animations to interrupt it
    if (instance.currentAction === "die" && name !== "die") return;
    if (name === "die") {
      this.playDeath(instance);
      return;
    }
    if (instance.currentAction === name) return;
    const next = instance.actions[name];
    if (!next) return;
    const prev = instance.currentAction ? instance.actions[instance.currentAction] : null;

    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.fadeIn(fadeTime).play();
    prev?.fadeOut(fadeTime);
    instance.currentAction = name;
  }
}

export const POXEL_CHARACTER_SCALE = 0.0048;
export const gameAssets = new GameAssetsLoader();

export const ASSET_PATHS = {
  zombie: "/models/CharactersPoxel/green.png",
  characterMatt: "/models/CharactersPoxel/green.png",
  characterLis: "/models/CharactersPoxel/pink.png",
  characterSam: "/models/CharactersPoxel/green.png",
  characterShaun: "/models/CharactersPoxel/pink.png",
  poxelModel: "/models/CharactersPoxel/player.fbx",
  poxelGreen: "/models/CharactersPoxel/green.png",
  poxelPink: "/models/CharactersPoxel/pink.png",
  rifleWeapon: "/models/WeaponsBlocky/blasterA.glb",
  pistolWeapon: "/models/WeaponsBlocky/blasterF.glb",
  knifeWeapon: "/models/WeaponsBlocky/blasterC.glb",

  // Environment Structures & Props
  containerRed: "/models/Environment/glTF/Container_Red.gltf",
  containerGreen: "/models/Environment/glTF/Container_Green.gltf",
  waterTower: "/models/Environment/glTF/WaterTower.gltf",
  townSign: "/models/Environment/glTF/TownSign.gltf",
  barrel: "/models/Environment/glTF/Barrel.gltf",
  trafficBarrier1: "/models/Environment/glTF/TrafficBarrier_1.gltf",
  trafficBarrier2: "/models/Environment/glTF/TrafficBarrier_2.gltf",
  trafficBarrier: "/models/Environment/glTF/TrafficBarrier_1.gltf",
  plasticBarrier: "/models/Environment/glTF/PlasticBarrier.gltf",
  trafficCone: "/models/Environment/glTF/TrafficCone_1.gltf",
  cinderBlock: "/models/Environment/glTF/CinderBlock.gltf",
  pallet: "/models/Environment/glTF/Pallet.gltf",
  palletBroken: "/models/Environment/glTF/Pallet_Broken.gltf",
  chest: "/models/Environment/glTF/Chest.gltf",
  chestSpecial: "/models/Environment/glTF/Chest_Special.gltf",
  couch: "/models/Environment/glTF/Couch.gltf",
  pipes: "/models/Environment/glTF/Pipes.gltf",
  trashBag: "/models/Environment/glTF/TrashBag_1.gltf",
  streetLights: "/models/Environment/glTF/StreetLights.gltf",
  trafficLight: "/models/Environment/glTF/TrafficLight_1.gltf",
  fireHydrant: "/models/Environment/glTF/FireHydrant.gltf",
  wheelStack: "/models/Environment/glTF/Wheels_Stack.gltf",
  blood1: "/models/Environment/glTF/Blood_1.gltf",
  blood2: "/models/Environment/glTF/Blood_2.gltf",
  blood3: "/models/Environment/glTF/Blood_3.gltf",

  // Modular Streets
  street4Way: "/models/Environment/glTF/Street_4Way.gltf",
  streetStraight: "/models/Environment/glTF/Street_Straight.gltf",
  streetTurn: "/models/Environment/glTF/Street_Turn.gltf",
  streetT: "/models/Environment/glTF/Street_T.gltf",
  streetCrack1: "/models/Environment/glTF/Street_Straight_Crack1.gltf",
  streetCrack2: "/models/Environment/glTF/Street_Straight_Crack2.gltf",

  // Vehicles
  vehicleTruck: "/models/Vehicles/glTF/Vehicle_Truck.gltf",
  vehiclePickup: "/models/Vehicles/glTF/Vehicle_Pickup.gltf",
  vehiclePickupArmored: "/models/Vehicles/glTF/Vehicle_Pickup_Armored.gltf",
  vehicleSports: "/models/Vehicles/glTF/Vehicle_Sports.gltf",
} as const;

export const CHARACTER_ASSET_PATHS = [
  ASSET_PATHS.poxelGreen,
  ASSET_PATHS.poxelPink,
];

export const WEAPON_ASSET_BY_KEY: Record<string, string> = {
  rifle: ASSET_PATHS.rifleWeapon,
  pistol: ASSET_PATHS.pistolWeapon,
  knife: ASSET_PATHS.knifeWeapon,
};

const WEAPON_SOCKET_NAME: Record<string, string> = {
  rifle: "arm-right",
  pistol: "arm-right",
  knife: "arm-right",
};

const WEAPON_GRIP_OFFSET: Record<string, { position: [number, number, number]; rotation: [number, number, number] }> = {
  rifle: { position: [0, -0.95, 0.15], rotation: [0, 0, 0] },
  pistol: { position: [0, -0.95, 0.1], rotation: [0, 0, 0] },
  knife: { position: [0, -0.95, 0.1], rotation: [0, 0, 0] },
};

export function pickCharacterPath(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return CHARACTER_ASSET_PATHS[hash % CHARACTER_ASSET_PATHS.length];
}

/** Removes any previously attached weapon and parents the new one to the correct hand socket. */
export function attachWeaponToCharacter(
  character: CharacterInstance,
  weaponModel: THREE.Object3D,
  weaponKey: string,
) {
  const previous = character.model.userData.attachedWeapon as THREE.Object3D | undefined;
  if (previous) previous.parent?.remove(previous);

  // Check for Poxel character rig hand bone (ArmR2)
  const poxelHand = character.model.getObjectByName("ArmR2");
  if (poxelHand) {
    poxelHand.add(weaponModel);
    weaponModel.scale.setScalar(3.2); // Counteracts 0.275 arm scale to maintain 0.9 world scale
    if (weaponKey === "pistol") {
      weaponModel.position.set(0, 0.9, 0.2);
      weaponModel.rotation.set(-0.1, 0, 0);
    } else if (weaponKey === "knife") {
      weaponModel.position.set(0, 0.8, 0.15);
      weaponModel.rotation.set(-0.2, 0, 0);
    } else {
      weaponModel.position.set(0, 1.0, 0.2);
      weaponModel.rotation.set(-0.1, 0, 0);
    }
    character.model.userData.attachedWeapon = weaponModel;
    return;
  }

  // Fallback for legacy models with arm-right
  const socketName = WEAPON_SOCKET_NAME[weaponKey];
  const socket = socketName ? character.model.getObjectByName(socketName) : null;
  const parent = socket ?? character.model;

  parent.add(weaponModel);
  const offset = WEAPON_GRIP_OFFSET[weaponKey] ?? { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] };
  weaponModel.position.set(...offset.position);
  weaponModel.rotation.set(...offset.rotation);
  character.model.userData.attachedWeapon = weaponModel;
}

export interface PlayerNametag {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

export function createPlayerNametag(username: string, health: number): PlayerNametag {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.4, 0.38, 1);
  sprite.position.set(0, 1.95, 0);

  const nametag: PlayerNametag = { sprite, canvas, ctx, texture };
  drawNametagCanvas(nametag, username, health);
  return nametag;
}

export function drawNametagCanvas(nametag: PlayerNametag, username: string, health: number) {
  const { canvas, ctx, texture } = nametag;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Red indicator dot
  ctx.beginPath();
  ctx.arc(28, 22, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = "#ef4444";
  ctx.fill();

  // Username
  ctx.font = "bold 22px 'Space Grotesk', system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.strokeText(username, 40, 22);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(username, 40, 22);

  // Health bar container
  const barX = 24;
  const barY = 38;
  const barW = 208;
  const barH = 14;
  const r = 3;

  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, r);
  ctx.fill();

  // Health bar fill
  const pct = Math.max(0, Math.min(1, health / 100));
  if (pct > 0) {
    const fillW = Math.max(r * 2, barW * pct);
    ctx.fillStyle = pct > 0.45 ? "#22c55e" : pct > 0.2 ? "#eab308" : "#ef4444";
    ctx.beginPath();
    ctx.roundRect(barX, barY, fillW, barH, r);
    ctx.fill();
  }

  // Border
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, r);
  ctx.stroke();

  texture.needsUpdate = true;
}

export interface DamageIndicator {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
}

export function spawnDamageIndicator(
  scene: THREE.Scene,
  point: THREE.Vector3,
  damage: number,
  color = "#ffea00",
): DamageIndicator {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = "900 44px 'Space Grotesk', impact, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Black stroke for maximum punchy contrast
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#000000";
    ctx.strokeText(damage.toString(), 64, 34);

    // Vibrant arcade yellow fill matching client reference image
    ctx.fillStyle = color;
    ctx.fillText(damage.toString(), 64, 34);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.95, 0.48, 1);
  const spread = new THREE.Vector3(
    (Math.random() - 0.5) * 0.35,
    0.35 + Math.random() * 0.25,
    (Math.random() - 0.5) * 0.35,
  );
  sprite.position.copy(point).add(spread);

  scene.add(sprite);
  return { sprite, life: 0.85, maxLife: 0.85 };
}

export function updateDamageIndicator(
  indicator: DamageIndicator,
  delta: number,
  scene: THREE.Scene,
): boolean {
  indicator.life -= delta;
  if (indicator.life <= 0) {
    scene.remove(indicator.sprite);
    indicator.sprite.material.map?.dispose();
    indicator.sprite.material.dispose();
    return false;
  }
  const progress = 1 - indicator.life / indicator.maxLife;
  indicator.sprite.position.y += delta * 1.1; // float upward
  const bounce = 1 + 0.3 * Math.sin(Math.min(Math.PI, progress * 4));
  indicator.sprite.scale.set(0.95 * bounce, 0.48 * bounce, 1);
  indicator.sprite.material.opacity = Math.max(0, 1 - Math.pow(progress, 1.8));
  return true;
}

export function createMuzzleFlashSprite(): THREE.Sprite {
  const material = new THREE.SpriteMaterial({
    color: 0xffcc66,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.18, 0.18, 0.18);
  return sprite;
}

export function spawnTracer(scene: THREE.Scene, from: THREE.Vector3, to: THREE.Vector3) {
  const direction = to.clone().sub(from);
  const length = direction.length();
  if (length < 0.01) return null;
  const geometry = new THREE.CylinderGeometry(0.006, 0.006, length, 5, 1);
  const material = new THREE.MeshBasicMaterial({
    color: 0xfff3b0,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const tracer = new THREE.Mesh(geometry, material);
  tracer.position.copy(from.clone().add(to).multiplyScalar(0.5));
  tracer.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  scene.add(tracer);
  return { mesh: tracer, life: 0.08 };
}

export interface BulletImpact {
  group: THREE.Group;
  life: number;
  maxLife: number;
}

export function spawnBulletImpact(
  scene: THREE.Scene,
  point: THREE.Vector3,
  normal?: THREE.Vector3,
  color = 0xffe090,
  flashColor = 0xffaa44,
): BulletImpact {
  const group = new THREE.Group();
  group.position.copy(point);

  const sparkCount = 10;
  const positions = new Float32Array(sparkCount * 3);
  const velocities: THREE.Vector3[] = [];
  const baseNorm = normal ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < sparkCount; i++) {
    positions[i * 3] = 0;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = 0;
    const spread = new THREE.Vector3(
      (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 1.5,
    );
    velocities.push(baseNorm.clone().multiplyScalar(2.0 + Math.random() * 2.5).add(spread));
  }

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const sparkMat = new THREE.PointsMaterial({
    color,
    size: 0.04,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  group.add(sparkPoints);

  const flashMat = new THREE.SpriteMaterial({
    color: flashColor,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashSprite = new THREE.Sprite(flashMat);
  flashSprite.scale.set(0.3, 0.3, 0.3);
  group.add(flashSprite);

  scene.add(group);
  group.userData = { velocities, sparkGeo, sparkMat, flashMat, flashSprite };

  return { group, life: 0.15, maxLife: 0.15 };
}

export function updateBulletImpact(impact: BulletImpact, delta: number, scene: THREE.Scene): boolean {
  impact.life -= delta;
  if (impact.life <= 0) {
    const data = impact.group.userData;
    if (data) {
      data.sparkGeo?.dispose();
      data.sparkMat?.dispose();
      data.flashMat?.dispose();
    }
    scene.remove(impact.group);
    return false;
  }

  const alpha = impact.life / impact.maxLife;
  const data = impact.group.userData;
  if (data && data.velocities) {
    const attr = data.sparkGeo.getAttribute("position") as THREE.BufferAttribute;
    const array = attr.array as Float32Array;
    for (let i = 0; i < data.velocities.length; i++) {
      const v = data.velocities[i] as THREE.Vector3;
      v.y -= 9.8 * delta;
      array[i * 3] += v.x * delta;
      array[i * 3 + 1] += v.y * delta;
      array[i * 3 + 2] += v.z * delta;
    }
    attr.needsUpdate = true;
    data.sparkMat.opacity = alpha;
    data.flashMat.opacity = alpha * alpha;
    data.flashSprite.scale.setScalar(0.3 * alpha);
  }
  return true;
}