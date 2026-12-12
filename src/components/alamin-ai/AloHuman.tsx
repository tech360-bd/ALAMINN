"use client";

/**
 * AloHuman — procedural WebGL 3D digital human (Three.js via CDN) with a
 * 2D-canvas fallback. States: idle | listening | thinking | speaking.
 * Eyes follow the pointer; mouth animates while speaking; thinking adds a
 * pulsing halo + head sway. Ported from the ALO platform prototype.
 */
import { useEffect, useRef } from "react";

export type AloHumanState = "idle" | "listening" | "thinking" | "speaking";

declare global {
  interface Window {
    THREE?: any;
  }
}

export default function AloHuman({ state }: { state: AloHumanState }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<AloHumanState>(state);
  stateRef.current = state;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let raf = 0;
    let disposed = false;
    const pointer = { x: 0, y: 0 };
    const onPointer = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    const t0 = performance.now();

    const init2D = () => {
      const cv = document.createElement("canvas");
      cv.width = 360;
      cv.height = 420;
      host.appendChild(cv);
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const frame = (now: number) => {
        if (disposed) return;
        raf = requestAnimationFrame(frame);
        const t = (now - t0) / 1000;
        const st = stateRef.current;
        const cx = 180;
        const cy = 190 + Math.sin(t * 1.4) * 5;
        ctx.clearRect(0, 0, 360, 420);
        ctx.fillStyle = "#f2c9a4";
        ctx.beginPath();
        ctx.ellipse(cx, cy, 105, 128, 0, 0, 7);
        ctx.fill();
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.ellipse(cx, cy - 62, 108, 72, 0, Math.PI, 0);
        ctx.fill();
        const blink = t % 3.7 > 3.55 ? 0.1 : 1;
        [-42, 42].forEach((dx) => {
          ctx.fillStyle = "#fff";
          ctx.beginPath();
          ctx.ellipse(cx + dx, cy - 8, 17, 21 * blink, 0, 0, 7);
          ctx.fill();
          ctx.fillStyle = "#111827";
          ctx.beginPath();
          ctx.arc(cx + dx + pointer.x * 5, cy - 6 - pointer.y * 4, 8, 0, 7);
          ctx.fill();
        });
        const mo = st === "speaking" ? 6 + 10 * Math.abs(Math.sin(t * 11)) : st === "listening" ? 5 : 3;
        ctx.strokeStyle = "#7c2d3e";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 62, 26, mo, 0, 0, 7);
        ctx.stroke();
        if (st === "thinking") {
          ctx.strokeStyle = "rgba(56,189,248,.7)";
          ctx.beginPath();
          ctx.arc(cx, cy, 150 + 4 * Math.sin(t * 6), 0, 7);
          ctx.stroke();
        }
      };
      raf = requestAnimationFrame(frame);
    };

    const init3D = () => {
      const THREE = window.THREE;
      const W = host.clientWidth || 360;
      const H = host.clientHeight || 420;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setSize(W, H);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      host.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);
      cam.position.set(0, 0.1, 6.2);
      scene.add(new THREE.AmbientLight(0xffffff, 0.75));
      const key = new THREE.DirectionalLight(0xdfeaff, 0.9);
      key.position.set(3, 4, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x38bdf8, 0.7);
      rim.position.set(-4, 1, -2);
      scene.add(rim);
      const group = new THREE.Group();
      scene.add(group);
      const skin = new THREE.MeshPhongMaterial({ color: 0xf2c9a4, shininess: 18, specular: 0x553322 });
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.25, 48, 48), skin);
      head.scale.set(0.92, 1.12, 0.98);
      group.add(head);
      const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.9, 32, 32), skin);
      jaw.position.set(0, -0.62, 0.28);
      jaw.scale.set(0.78, 0.62, 0.8);
      group.add(jaw);
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(1.3, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshPhongMaterial({ color: 0x1e293b, shininess: 60 }),
      );
      hair.position.set(0, 0.22, -0.12);
      hair.scale.set(0.95, 1.1, 1.0);
      group.add(hair);
      const eyeMat = new THREE.MeshPhongMaterial({ color: 0x111827, shininess: 90 });
      const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const makeEye = (x: number) => {
        const g = new THREE.Group();
        const w = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 24), whiteMat);
        w.scale.set(1, 1.25, 0.5);
        g.add(w);
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 20), eyeMat);
        p.position.set(0, 0.02, 0.09);
        g.add(p);
        g.position.set(x, 0.18, 1.08);
        g.userData.pupil = p;
        group.add(g);
        return g;
      };
      const eL = makeEye(-0.42);
      const eR = makeEye(0.42);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 16), skin);
      nose.rotation.x = Math.PI / 2 + 0.5;
      nose.position.set(0, -0.18, 1.22);
      group.add(nose);
      const mouth = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.045, 12, 32, Math.PI),
        new THREE.MeshPhongMaterial({ color: 0x7c2d3e }),
      );
      mouth.position.set(0, -0.52, 1.13);
      mouth.rotation.set(0.15, 0, Math.PI);
      group.add(mouth);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.75, 0.03, 10, 80),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 }),
      );
      halo.rotation.x = Math.PI / 2.4;
      group.add(halo);
      const shoulders = new THREE.Mesh(
        new THREE.CylinderGeometry(0.85, 1.35, 1.1, 32),
        new THREE.MeshPhongMaterial({ color: 0x0f2a4d, shininess: 30 }),
      );
      shoulders.position.set(0, -1.85, 0);
      group.add(shoulders);

      const frame = (now: number) => {
        if (disposed) return;
        raf = requestAnimationFrame(frame);
        const t = (now - t0) / 1000;
        const st = stateRef.current;
        const speaking = st === "speaking";
        const mouthLevel = speaking ? 0.5 + 0.5 * Math.abs(Math.sin(t * 11)) : st === "listening" ? 0.12 : 0.05;
        const blink = t % 3.7 > 3.55 ? 0.12 : 1;
        group.position.y = Math.sin(t * 1.4) * 0.045;
        group.rotation.y = pointer.x * 0.28 + (st === "thinking" ? Math.sin(t * 0.8) * 0.12 : 0);
        group.rotation.x = pointer.y * 0.16 + (st === "listening" ? 0.07 : 0) + (st === "thinking" ? -0.06 : 0);
        [eL, eR].forEach((e: any) => {
          e.scale.y = blink;
          e.userData.pupil.position.x = pointer.x * 0.05;
          e.userData.pupil.position.y = -pointer.y * 0.04 + 0.02;
        });
        mouth.scale.set(1, 0.25 + mouthLevel * 1.5, 1);
        halo.material.opacity = st === "thinking" ? 0.5 + 0.4 * Math.sin(t * 6) : 0.4 + 0.15 * Math.sin(t * 2);
        halo.rotation.z = t * (st === "thinking" ? 0.7 : 0.15);
        renderer.render(scene, cam);
      };
      raf = requestAnimationFrame(frame);
    };

    const boot = () => {
      if (window.THREE) {
        try {
          init3D();
          return;
        } catch {
          /* fall through to 2D */
        }
      }
      init2D();
    };

    if (window.THREE) {
      boot();
    } else {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
      s.onload = boot;
      s.onerror = () => init2D();
      document.head.appendChild(s);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      host.innerHTML = "";
    };
  }, []);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={`ALO AI digital human (currently ${state})`}
      className="flex h-[360px] w-full items-center justify-center"
    />
  );
}
