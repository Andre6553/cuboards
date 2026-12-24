import type { KitchenScene, SceneBox } from './kitchenScene';

export interface Camera3d {
  yawDeg: number;
  pitchDeg: number;
  distance: number;
}

export const CAMERA_ANGLES: { id: string; label: string; yawOffsetDeg: number; pitchDeg: number }[] = [
  { id: 'in', label: 'Inside', yawOffsetDeg: 0, pitchDeg: 14 },
  { id: 'fl', label: 'Front left', yawOffsetDeg: -28, pitchDeg: 22 },
  { id: 'fr', label: 'Front right', yawOffsetDeg: 28, pitchDeg: 22 },
  { id: 'bl', label: 'Back left', yawOffsetDeg: 148, pitchDeg: 20 },
  { id: 'br', label: 'Back right', yawOffsetDeg: -148, pitchDeg: 20 },
  { id: 'high', label: 'High', yawOffsetDeg: -16, pitchDeg: 40 },
];

export function cameraYawForAngle(frontYawDeg: number, angleId: string): number {
  const angle = CAMERA_ANGLES.find((a) => a.id === angleId) ?? CAMERA_ANGLES[0];
  return frontYawDeg + angle.yawOffsetDeg;
}

interface Face {
  pts: { x: number; y: number; z: number }[];
  color: string;
  depth: number;
  stroke: boolean;
}

function rotY(x: number, y: number, yaw: number): { x: number; y: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c - y * s, y: x * s + y * c };
}

function cameraWorld(
  cam: Camera3d,
  target: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const yaw = (cam.yawDeg * Math.PI) / 180;
  const pitch = (cam.pitchDeg * Math.PI) / 180;
  const ry = -cam.distance * Math.cos(pitch);
  const dz = cam.distance * Math.sin(pitch);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: target.x + ry * s,
    y: target.y + ry * c,
    z: target.z + dz,
  };
}

function project(
  p: { x: number; y: number; z: number },
  cam: Camera3d,
  target: { x: number; y: number; z: number },
  w: number,
  h: number,
): { x: number; y: number; z: number } {
  const yaw = (cam.yawDeg * Math.PI) / 180;
  const pitch = (cam.pitchDeg * Math.PI) / 180;
  const dx = p.x - target.x;
  const dy = p.y - target.y;
  const dz = p.z - target.z;
  const r = rotY(dx, dy, yaw);
  const y2 = r.y * Math.cos(pitch) - dz * Math.sin(pitch);
  const z2 = r.y * Math.sin(pitch) + dz * Math.cos(pitch);
  const zCam = y2 + cam.distance;
  const f = Math.min(w, h) * 0.95;
  const scale = f / Math.max(80, zCam);
  return { x: w / 2 + r.x * scale, y: h * 0.54 - z2 * scale, z: zCam };
}

function facesOf(box: SceneBox): { x: number; y: number; z: number }[][] {
  if (box.footprint && box.footprint.length >= 3) {
    const fp = box.footprint;
    const faces: { x: number; y: number; z: number }[][] = [];
    for (let i = 0; i < fp.length; i++) {
      const a = fp[i];
      const b = fp[(i + 1) % fp.length];
      faces.push([
        { x: a.x, y: a.y, z: box.z0 },
        { x: b.x, y: b.y, z: box.z0 },
        { x: b.x, y: b.y, z: box.z1 },
        { x: a.x, y: a.y, z: box.z1 },
      ]);
    }
    faces.push(fp.map((p) => ({ x: p.x, y: p.y, z: box.z1 })));
    faces.push([...fp].reverse().map((p) => ({ x: p.x, y: p.y, z: box.z0 })));
    return faces;
  }
  const { x0, x1, y0, y1, z0, z1 } = box;
  return [
    [
      { x: x0, y: y0, z: z0 },
      { x: x1, y: y0, z: z0 },
      { x: x1, y: y0, z: z1 },
      { x: x0, y: y0, z: z1 },
    ],
    [
      { x: x1, y: y0, z: z0 },
      { x: x1, y: y1, z: z0 },
      { x: x1, y: y1, z: z1 },
      { x: x1, y: y0, z: z1 },
    ],
    [
      { x: x1, y: y1, z: z0 },
      { x: x0, y: y1, z: z0 },
      { x: x0, y: y1, z: z1 },
      { x: x1, y: y1, z: z1 },
    ],
    [
      { x: x0, y: y1, z: z0 },
      { x: x0, y: y0, z: z0 },
      { x: x0, y: y0, z: z1 },
      { x: x0, y: y1, z: z1 },
    ],
    [
      { x: x0, y: y0, z: z1 },
      { x: x1, y: y0, z: z1 },
      { x: x1, y: y1, z: z1 },
      { x: x0, y: y1, z: z1 },
    ],
    [
      { x: x0, y: y1, z: z0 },
      { x: x1, y: y1, z: z0 },
      { x: x1, y: y0, z: z0 },
      { x: x0, y: y0, z: z0 },
    ],
  ];
}

function faceNormal(pts: { x: number; y: number; z: number }[]): { x: number; y: number; z: number } {
  const ax = pts[1].x - pts[0].x;
  const ay = pts[1].y - pts[0].y;
  const az = pts[1].z - pts[0].z;
  const bx = pts[2].x - pts[0].x;
  const by = pts[2].y - pts[0].y;
  const bz = pts[2].z - pts[0].z;
  return { x: ay * bz - az * by, y: az * bx - ax * bz, z: ax * by - ay * bx };
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  const n = hex.replace('#', '');
  const full = n.length === 3 ? n.split('').map((c) => c + c).join('') : n;
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function lit(hex: string, ndotl: number, kind: SceneBox['kind']): string {
  const { r, g, b } = parseHex(hex);
  const metal = kind === 'handle';
  const ambient = metal ? 0.55 : 0.62;
  const diffuse = metal ? 0.45 : 0.42;
  const spec = metal ? Math.pow(Math.max(0, ndotl), 18) * 0.55 : Math.pow(Math.max(0, ndotl), 28) * 0.08;
  const k = ambient + diffuse * Math.max(0, ndotl);
  return `rgb(${Math.min(255, Math.round(r * k + 255 * spec))},${Math.min(255, Math.round(g * k + 255 * spec))},${Math.min(255, Math.round(b * k + 255 * spec))})`;
}

export function sceneCameraDistance(scene: KitchenScene): number {
  const span = Math.max(scene.maxX - scene.minX, scene.maxY - scene.minY, 900);
  return span * 1.38;
}

function boxCenter(box: SceneBox): { x: number; y: number; z: number } {
  return {
    x: (box.x0 + box.x1) / 2,
    y: (box.y0 + box.y1) / 2,
    z: (box.z0 + box.z1) / 2,
  };
}

export function drawKitchenScene(
  ctx: CanvasRenderingContext2D,
  scene: KitchenScene,
  cam: Camera3d,
  width: number,
  height: number,
) {
  ctx.clearRect(0, 0, width, height);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#cfd8e3');
  sky.addColorStop(0.45, '#e7edf2');
  sky.addColorStop(1, '#efe8dc');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const target = {
    x: scene.lookX,
    y: scene.lookY,
    z: scene.lookZ,
  };
  const eye = cameraWorld(cam, target);
  const yaw = (cam.yawDeg * Math.PI) / 180;
  const pitch = (cam.pitchDeg * Math.PI) / 180;
  const viewLight = { x: -0.35, y: -0.15, z: 0.85 };
  const lightLen = Math.hypot(viewLight.x, viewLight.y, viewLight.z);
  const lx = viewLight.x / lightLen;
  const ly = viewLight.y / lightLen;
  const lz = viewLight.z / lightLen;

  const targetDepth = project(target, cam, target, width, height).z;
  const ordered = [...scene.boxes].sort((a, b) => {
    const da = project(boxCenter(a), cam, target, width, height).z;
    const db = project(boxCenter(b), cam, target, width, height).z;
    return db - da;
  });

  const faces: Face[] = [];
  for (const box of ordered) {
    if (box.kind === 'wall') {
      const wallDepth = project(boxCenter(box), cam, target, width, height).z;
      if (wallDepth < targetDepth - 80) continue;
    }
    for (const pts of facesOf(box)) {
      const n = faceNormal(pts);
      const len = Math.hypot(n.x, n.y, n.z) || 1;
      const nx = n.x / len;
      const ny = n.y / len;
      const nz = n.z / len;
      const cx = (pts[0].x + pts[2].x) / 2;
      const cy = (pts[0].y + pts[2].y) / 2;
      const cz = (pts[0].z + pts[2].z) / 2;
      const facing = nx * (eye.x - cx) + ny * (eye.y - cy) + nz * (eye.z - cz);
      if (facing <= 0 && box.kind !== 'floor') continue;
      const rotated = rotY(nx, ny, yaw);
      const ny2 = rotated.y * Math.cos(pitch) - nz * Math.sin(pitch);
      const nz2 = rotated.y * Math.sin(pitch) + nz * Math.cos(pitch);
      const projected = pts.map((p) => project(p, cam, target, width, height));
      const depth = projected.reduce((s, p) => s + p.z, 0) / projected.length;
      const ndotl = rotated.x * lx + ny2 * ly + nz2 * lz;
      faces.push({
        pts: projected,
        color: lit(box.color, ndotl, box.kind),
        depth,
        stroke: box.kind !== 'floor' && box.kind !== 'wall',
      });
    }
  }

  faces.sort((a, b) => b.depth - a.depth);
  for (const face of faces) {
    ctx.beginPath();
    ctx.moveTo(face.pts[0].x, face.pts[0].y);
    for (let i = 1; i < face.pts.length; i++) ctx.lineTo(face.pts[i].x, face.pts[i].y);
    ctx.closePath();
    ctx.fillStyle = face.color;
    ctx.fill();
    if (face.stroke) {
      ctx.strokeStyle = 'rgba(48, 38, 28, 0.22)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }
}
