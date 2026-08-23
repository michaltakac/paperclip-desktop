// The 3D centerpiece: a rotating wireframe globe ringed by reticles, with one
// glowing node per agent placed deterministically on the surface and pulsing
// when the agent is running. Drag to spin; auto-rotates otherwise.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { agentStatusColor } from "../lib/status";

export interface GlobeAgent {
  id: string;
  status: string;
}

const GLOBE_RADIUS = 1.5;

// Stable point on a sphere from an id (so a node keeps its place across renders).
function spherePoint(id: string, radius: number): THREE.Vector3 {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  }
  const phi = Math.acos(1 - 2 * ((h % 1000) / 1000));
  const theta = (((h >>> 10) % 1000) / 1000) * Math.PI * 2;
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

const RINGS = [
  { r: 2.0, tilt: Math.PI / 2.2, speed: 0.0042 },
  { r: 2.35, tilt: Math.PI / 1.7, speed: -0.0031 },
  { r: 2.72, tilt: Math.PI / 3, speed: 0.0022 },
];

export function CoreGlobe({ agents, colorHex }: { agents: GlobeAgent[]; colorHex: string }) {
  const mountRef = useRef<HTMLDivElement>(null);

  // Re-init when the agent set/status or theme color changes (both are infrequent).
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const color = new THREE.Color(colorHex);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 0, 5.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);
    const dom = renderer.domElement;
    dom.style.cursor = "grab";

    const globe = new THREE.Group();
    scene.add(globe);

    const sphereGeo = new THREE.IcosahedronGeometry(GLOBE_RADIUS, 4);
    const wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(sphereGeo),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.14 }),
    );
    globe.add(wire);

    const points = new THREE.Points(
      sphereGeo,
      new THREE.PointsMaterial({ color, size: 0.022, transparent: true, opacity: 0.55 }),
    );
    globe.add(points);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 32, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16 }),
    );
    globe.add(core);

    const rings = RINGS.map((cfg) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(cfg.r, 0.006, 8, 128),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42 }),
      );
      ring.rotation.x = cfg.tilt;
      ring.userData.speed = cfg.speed;
      scene.add(ring);
      return ring;
    });

    const nodeGeo = new THREE.SphereGeometry(0.046, 12, 12);
    const nodes = agents.map((agent) => {
      const mesh = new THREE.Mesh(
        nodeGeo,
        new THREE.MeshBasicMaterial({ color: new THREE.Color(agentStatusColor(agent.status)) }),
      );
      mesh.position.copy(spherePoint(agent.id, GLOBE_RADIUS + 0.02));
      globe.add(mesh);
      return { mesh, phase: Math.random() * Math.PI * 2, pulse: agent.status === "running" };
    });

    // Pointer drag to spin (with a tiny clamp on the vertical axis).
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.style.cursor = "grabbing";
      dom.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      globe.rotation.y += (e.clientX - lastX) * 0.005;
      globe.rotation.x = THREE.MathUtils.clamp(
        globe.rotation.x + (e.clientY - lastY) * 0.005,
        -0.6,
        0.6,
      );
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      dom.style.cursor = "grab";
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        /* pointer already released */
      }
    };
    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointerleave", onUp);

    let raf = 0;
    let t = 0;
    const tick = () => {
      t += 0.016;
      if (!dragging) globe.rotation.y += 0.0016;
      for (const ring of rings) ring.rotation.z += ring.userData.speed as number;
      core.scale.setScalar(1 + Math.sin(t * 1.5) * 0.05);
      for (const n of nodes) {
        n.mesh.scale.setScalar(n.pulse ? 1 + Math.sin(t * 4 + n.phase) * 0.55 : 1);
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };

    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointerleave", onUp);
      scene.traverse((obj) => {
        const mesh = obj as Partial<THREE.Mesh>;
        mesh.geometry?.dispose?.();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose?.();
      });
      sphereGeo.dispose();
      nodeGeo.dispose();
      renderer.dispose();
      dom.remove();
    };
  }, [agents, colorHex]);

  return <div className="hud-core__canvas" ref={mountRef} />;
}
