// Simulação física em tempo real (integração Verlet + restrições estruturais/cisalhamento/dobra + colisão corporal)
// para capas esvoaçantes de robôs (cavaleiro clássico e dorso personalizado "capa").
// Núcleo físico 100% puro e determinístico (testável em node:test) + camada de malha Three.js sem alocações por frame.

import * as THREE from 'three';
import type { Vec3 } from '../model/contract.ts';

export interface ClothConfig {
  readonly cols: number;
  readonly rows: number;
  /** Largura no topo (ombros) em metros. */
  readonly topWidth: number;
  /** Largura na barra inferior (bainha) em metros. */
  readonly bottomWidth: number;
  /** Comprimento vertical total da capa em metros. */
  readonly length: number;
  /** Ponto central de fixação superior no espaço do peito. */
  readonly anchor: Vec3;
}

export interface ClothCollider {
  readonly center: Vec3;
  readonly radius: number;
}

interface Constraint {
  readonly a: number;
  readonly b: number;
  readonly rest: number;
  readonly stiffness: number;
}

export class CapeClothSim {
  readonly cols: number;
  readonly rows: number;
  readonly vertexCount: number;
  /** Posições atuais [x, y, z, ...]. */
  readonly pos: Float32Array;
  /** Posições do passo anterior [x, y, z, ...] para integração Verlet. */
  readonly prev: Float32Array;
  /** Vértices fixos (1 = preso no fecho dos ombros, 0 = livre). */
  readonly pinned: Uint8Array;
  /** Posições de ancoragem dos vértices presos. */
  readonly anchorPos: Float32Array;
  readonly indices: Uint16Array;
  readonly uvs: Float32Array;

  private readonly constraints: Constraint[] = [];
  private time = 0;

  constructor(config: ClothConfig) {
    this.cols = Math.max(4, config.cols);
    this.rows = Math.max(4, config.rows);
    this.vertexCount = this.cols * this.rows;
    this.pos = new Float32Array(this.vertexCount * 3);
    this.prev = new Float32Array(this.vertexCount * 3);
    this.pinned = new Uint8Array(this.vertexCount);
    this.anchorPos = new Float32Array(this.vertexCount * 3);
    this.uvs = new Float32Array(this.vertexCount * 2);

    const [ax, ay, az] = config.anchor;
    for (let r = 0; r < this.rows; r += 1) {
      const v = r / (this.rows - 1);
      const rowWidth = config.topWidth + (config.bottomWidth - config.topWidth) * Math.pow(v, 0.85);
      // Leve caimento inicial para trás (-Z) para partir já fora das costas do tronco
      const zCurve = az - v * 0.14 - Math.sin(v * Math.PI) * 0.03;
      const yPos = ay - v * config.length;

      for (let c = 0; c < this.cols; c += 1) {
        const u = c / (this.cols - 1);
        const idx = r * this.cols + c;
        const xNorm = u * 2 - 1; // -1 .. +1
        // Arco natural nos ombros para abraçar o manto blindado
        const shoulderWrapZ = (1 - xNorm * xNorm) * -0.028 + Math.abs(xNorm) * 0.015;
        const x = ax + xNorm * (rowWidth * 0.5);
        const y = yPos - (1 - Math.abs(xNorm)) * 0.012 * (1 - v);
        const z = zCurve + shoulderWrapZ;

        this.pos[idx * 3] = x;
        this.pos[idx * 3 + 1] = y;
        this.pos[idx * 3 + 2] = z;
        this.prev[idx * 3] = x;
        this.prev[idx * 3 + 1] = y;
        this.prev[idx * 3 + 2] = z;
        this.anchorPos[idx * 3] = x;
        this.anchorPos[idx * 3 + 1] = y;
        this.anchorPos[idx * 3 + 2] = z;

        this.uvs[idx * 2] = u;
        this.uvs[idx * 2 + 1] = 1 - v;
        if (r === 0) {
          this.pinned[idx] = 1;
        }
      }
    }

    // Restrições estruturais (horizontal/vertical), cisalhamento (diagonais) e dobra (salto de 2)
    const addDist = (a: number, b: number, stiffness: number): void => {
      const dx = (this.pos[b * 3] ?? 0) - (this.pos[a * 3] ?? 0);
      const dy = (this.pos[b * 3 + 1] ?? 0) - (this.pos[a * 3 + 1] ?? 0);
      const dz = (this.pos[b * 3 + 2] ?? 0) - (this.pos[a * 3 + 2] ?? 0);
      const rest = Math.hypot(dx, dy, dz);
      if (rest > 1e-5) {
        this.constraints.push({ a, b, rest, stiffness });
      }
    };

    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < this.cols; c += 1) {
        const i = r * this.cols + c;
        if (c + 1 < this.cols) addDist(i, i + 1, 1.0);
        if (r + 1 < this.rows) addDist(i, i + this.cols, 1.0);
        if (c + 1 < this.cols && r + 1 < this.rows) {
          addDist(i, i + this.cols + 1, 0.72);
          addDist(i + 1, i + this.cols, 0.72);
        }
        if (c + 2 < this.cols) addDist(i, i + 2, 0.35);
        if (r + 2 < this.rows) addDist(i, i + this.cols * 2, 0.42);
      }
    }

    // Triângulos (2 por célula do grid)
    const quadCount = (this.cols - 1) * (this.rows - 1);
    this.indices = new Uint16Array(quadCount * 6);
    let ptr = 0;
    for (let r = 0; r < this.rows - 1; r += 1) {
      for (let c = 0; c < this.cols - 1; c += 1) {
        const a = r * this.cols + c;
        const b = a + 1;
        const d = a + this.cols;
        const e = d + 1;
        this.indices[ptr++] = a;
        this.indices[ptr++] = d;
        this.indices[ptr++] = b;
        this.indices[ptr++] = b;
        this.indices[ptr++] = d;
        this.indices[ptr++] = e;
      }
    }
  }

  /** Avança a física da capa em `dt` segundos com gravidade local, fluxo de ar/vento e colisores esféricos. */
  step(
    dt: number,
    gravityLocal: Vec3,
    airflowLocal: Vec3,
    windStrength: number,
    colliders: readonly ClothCollider[],
    floorY = -1.25,
  ): void {
    const clampedDt = Math.min(0.033, Math.max(0.001, dt));
    const substeps = 2;
    const h = clampedDt / substeps;
    const h2 = h * h;
    const damping = 0.968;

    for (let s = 0; s < substeps; s += 1) {
      this.time += h;

      // 1. Integração Verlet com forças de gravidade + vento turbulento em ondas
      for (let r = 0; r < this.rows; r += 1) {
        const vFrac = r / (this.rows - 1);
        for (let c = 0; c < this.cols; c += 1) {
          const i = r * this.cols + c;
          const o = i * 3;
          if (this.pinned[i]) {
            this.pos[o] = this.anchorPos[o]!;
            this.pos[o + 1] = this.anchorPos[o + 1]!;
            this.pos[o + 2] = this.anchorPos[o + 2]!;
            this.prev[o] = this.anchorPos[o]!;
            this.prev[o + 1] = this.anchorPos[o + 1]!;
            this.prev[o + 2] = this.anchorPos[o + 2]!;
            continue;
          }

          const x = this.pos[o]!;
          const y = this.pos[o + 1]!;
          const z = this.pos[o + 2]!;
          const vx = (x - this.prev[o]!) * damping;
          const vy = (y - this.prev[o + 1]!) * damping;
          const vz = (z - this.prev[o + 2]!) * damping;

          this.prev[o] = x;
          this.prev[o + 1] = y;
          this.prev[o + 2] = z;

          // Rajadas orgânicas em ondas viajantes (ondulação de tecido real!)
          const uFrac = c / (this.cols - 1);
          const wave1 = Math.sin(this.time * 4.6 - vFrac * 4.2 + uFrac * 3.1);
          const wave2 = Math.cos(this.time * 7.3 - vFrac * 6.5 - uFrac * 4.7) * 0.5;
          const gust = (0.7 + 0.3 * Math.sin(this.time * 1.9)) * windStrength;
          const flutterWeight = 0.25 + 0.75 * vFrac;

          const ax = gravityLocal[0] + (airflowLocal[0] + wave1 * 1.35 * gust) * flutterWeight;
          const ay = gravityLocal[1] + (airflowLocal[1] + wave2 * 0.45 * gust) * flutterWeight;
          const az = gravityLocal[2] + (airflowLocal[2] - (1.45 + 0.75 * wave1 + 0.4 * wave2) * gust) * flutterWeight;

          this.pos[o] = x + vx + ax * h2;
          this.pos[o + 1] = y + vy + ay * h2;
          this.pos[o + 2] = z + vz + az * h2;
        }
      }

      // 2. Relaxação de restrições (4 iterações: tecido firme sem esticar como borracha)
      const iterations = 4;
      for (let iter = 0; iter < iterations; iter += 1) {
        for (let k = 0; k < this.constraints.length; k += 1) {
          const con = this.constraints[k]!;
          const oa = con.a * 3;
          const ob = con.b * 3;
          const dx = this.pos[ob]! - this.pos[oa]!;
          const dy = this.pos[ob + 1]! - this.pos[oa + 1]!;
          const dz = this.pos[ob + 2]! - this.pos[oa + 2]!;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 1e-6) continue;
          const diff = ((dist - con.rest) / dist) * con.stiffness;
          const pinA = this.pinned[con.a] === 1;
          const pinB = this.pinned[con.b] === 1;
          if (pinA && pinB) continue;
          if (pinA) {
            this.pos[ob] = this.pos[ob]! - dx * diff;
            this.pos[ob + 1] = this.pos[ob + 1]! - dy * diff;
            this.pos[ob + 2] = this.pos[ob + 2]! - dz * diff;
          } else if (pinB) {
            this.pos[oa] = this.pos[oa]! + dx * diff;
            this.pos[oa + 1] = this.pos[oa + 1]! + dy * diff;
            this.pos[oa + 2] = this.pos[oa + 2]! + dz * diff;
          } else {
            const half = diff * 0.5;
            this.pos[oa] = this.pos[oa]! + dx * half;
            this.pos[oa + 1] = this.pos[oa + 1]! + dy * half;
            this.pos[oa + 2] = this.pos[oa + 2]! + dz * half;
            this.pos[ob] = this.pos[ob]! - dx * half;
            this.pos[ob + 1] = this.pos[ob + 1]! - dy * half;
            this.pos[ob + 2] = this.pos[ob + 2]! - dz * half;
          }
        }

        // 3. Colisão com o corpo do robô e chão (zero penetração nas costas ou pernas!)
        for (let i = 0; i < this.vertexCount; i += 1) {
          if (this.pinned[i]) continue;
          const o = i * 3;
          let x = this.pos[o]!;
          let y = this.pos[o + 1]!;
          let z = this.pos[o + 2]!;

          for (let c = 0; c < colliders.length; c += 1) {
            const col = colliders[c]!;
            const dx = x - col.center[0];
            const dy = y - col.center[1];
            const dz = z - col.center[2];
            const d = Math.hypot(dx, dy, dz);
            if (d < col.radius) {
              if (d > 1e-5) {
                const push = col.radius / d;
                x = col.center[0] + dx * push;
                y = col.center[1] + dy * push;
                z = Math.min(col.center[2] + dz * push, col.center[2] - 0.02);
              } else {
                z = col.center[2] - col.radius;
              }
            }
          }
          if (y < floorY) {
            y = floorY;
          }
          this.pos[o] = x;
          this.pos[o + 1] = y;
          this.pos[o + 2] = z;
        }
      }
    }
  }
}

/** Malha viva Three.js conectada a um CapeClothSim (reutiliza BufferAttribute sem alocações por frame). */
export interface LiveCapeCloth {
  readonly sim: CapeClothSim;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshPhysicalMaterial;
  readonly colliders: readonly ClothCollider[];
  readonly floorY: number;
  update(dt: number, chestWorldQuat: THREE.Quaternion, airflow: Vec3, windStrength: number): void;
  dispose(): void;
}

const _invQuat = new THREE.Quaternion();
const _gravVec = new THREE.Vector3();

function createCapeFabricTexture(colorHex: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const base = new THREE.Color(colorHex);
  const dark = base.clone().multiplyScalar(0.76);
  const trim = new THREE.Color('#f5c84c');

  // Gradiente sutil do topo (ombros) até a bainha inferior
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, `#${base.getHexString()}`);
  grad.addColorStop(0.72, `#${base.getHexString()}`);
  grad.addColorStop(1, `#${dark.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Trama de tecido sutil
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.04)';
  for (let x = 0; x < size; x += 6) ctx.fillRect(x, 0, 1, size);

  // Friso dourado bordado nas bordas laterais e na bainha inferior (silhueta de manto real!)
  ctx.strokeStyle = `#${trim.getHexString()}`;
  ctx.lineWidth = 5;
  ctx.strokeRect(8, -6, size - 16, size - 8);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 245, 200, 0.55)';
  ctx.strokeRect(15, -6, size - 30, size - 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createLiveCapeCloth(
  config: ClothConfig,
  colorHex: string,
  colliders: readonly ClothCollider[],
  floorY: number,
): LiveCapeCloth {
  const sim = new CapeClothSim(config);
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(sim.pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(sim.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(sim.indices, 1));
  geometry.computeVertexNormals();

  // Pré-aquece 28 passos para a capa já surgir naturalmente caída com dobras suaves no frame 0!
  for (let i = 0; i < 28; i += 1) {
    sim.step(1 / 60, [0, -9.8, 0], [0.25, 0, -1.1], 1.15, colliders, floorY);
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  const fabricTex = createCapeFabricTexture(colorHex);
  const material = new THREE.MeshPhysicalMaterial({
    color: fabricTex ? new THREE.Color('#ffffff') : new THREE.Color(colorHex),
    map: fabricTex,
    roughness: 0.78,
    metalness: 0.06,
    sheen: 0.58,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color('#fff5e6'),
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'capa_fisica';
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return {
    sim,
    mesh,
    geometry,
    material,
    colliders,
    floorY,
    update(dt, chestWorldQuat, airflow, windStrength) {
      // Converte gravidade do mundo [0, -9.8, 0] para o espaço local do osso do peito
      _invQuat.copy(chestWorldQuat).invert();
      _gravVec.set(0, -9.8, 0).applyQuaternion(_invQuat);
      sim.step(dt, [_gravVec.x, _gravVec.y, _gravVec.z], airflow, windStrength, colliders, floorY);
      posAttr.needsUpdate = true;
      geometry.computeVertexNormals();
    },
    dispose() {
      geometry.dispose();
      fabricTex?.dispose();
      material.dispose();
    },
  };
}
