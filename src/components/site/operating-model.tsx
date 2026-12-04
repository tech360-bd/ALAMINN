"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowRight, Pause, Play } from "lucide-react";

/**
 * Operating model — the hero's CSS-only 3D diagram.
 *
 * One core ("Al Aminn") sits at the centre of a platform, with the eight
 * domains of the operating model on a ring around it. The scene is plain
 * HTML positioned with CSS 3D transforms: no WebGL, no canvas, no runtime
 * dependency. Because it is markup, the server HTML already contains the
 * finished diagram, so it is complete without JavaScript.
 *
 * Motion is deliberately small: the orbit ring turns slowly, the core
 * lifts, and a pulse travels along each link. Moving the pointer over the
 * scene tilts it a few degrees. All of it stops when the visitor prefers
 * reduced motion, when the hero is scrolled out of view, and when the
 * "Pause motion" button is pressed.
 */

/** The eight domains, in the order they were published. Angles are in degrees. */
const DOMAINS = [
  { id: "operations", label: "Operations", angle: -90 },
  { id: "sales", label: "Sales", angle: -45 },
  { id: "education", label: "Education", angle: 0 },
  { id: "partnerships", label: "Partnerships", angle: 45 },
  { id: "ai", label: "AI", angle: 90 },
  { id: "crm", label: "CRM", angle: 135 },
  { id: "marketing", label: "Marketing", angle: 180 },
  { id: "teams", label: "Teams", angle: 225 },
] as const;

/** Stage geometry, in em. The stage font-size is 1.3889cqi, so 72em is the scene width. */
const CENTER = 36;
const RING = 24;
const FLOOR = 0.15;
const NODE_TOP = 1.1;
const LABEL_Z = 4.4;
/** Stacked plates below the top one give the platform its thickness. */
const PLATE_LAYERS = [6, 5, 4, 3, 2, 1, 0].map((depth) => ({
  depth,
  z: -(depth + 1) * 0.5,
}));

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const getReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;
const getServerReducedMotion = () => false;

const subscribeNothing = () => () => {};
const getClientMounted = () => true;
const getServerMounted = () => false;

const em = (value: number) => `${Number(value.toFixed(3))}em`;
const polar = (angle: number, radius: number) => {
  const rad = (angle * Math.PI) / 180;
  return {
    x: CENTER + radius * Math.cos(rad),
    y: CENTER + radius * Math.sin(rad),
  };
};

export function OperatingModel() {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const offscreenRef = useRef(false);
  const [paused, setPaused] = useState(false);

  // `false` on the server and during hydration, so both renders match.
  const mounted = useSyncExternalStore(
    subscribeNothing,
    getClientMounted,
    getServerMounted,
  );
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );
  const motionOff = !mounted || reducedMotion || paused;

  const setTilt = useCallback((x: number, y: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.setProperty("--om-tilt-x", `${x.toFixed(2)}deg`);
    stage.style.setProperty("--om-tilt-y", `${y.toFixed(2)}deg`);
  }, []);

  // Pause or play every looping animation in the hero, and stop the
  // animation while the hero is outside the viewport.
  useEffect(() => {
    const section = rootRef.current?.closest("section");
    if (!section) return;
    pausedRef.current = paused;
    const sync = () => {
      section.setAttribute(
        "data-motion",
        pausedRef.current || offscreenRef.current ? "paused" : "running",
      );
    };
    sync();
    const observer = new IntersectionObserver(([entry]) => {
      offscreenRef.current = !entry.isIntersecting;
      sync();
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [paused]);

  // A paused or reduced-motion scene must not stay tilted.
  useEffect(() => {
    if (motionOff) setTilt(0, 0);
  }, [motionOff, setTilt]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (motionOff || event.pointerType === "touch") return;
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      setTilt(-y * 3, x * 4);
    });
  };

  return (
    <figure className="m-0" data-hero-chrome>
      <figcaption className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-600 dark:text-ink-300">
          Operating model
        </span>
        <span className="font-display text-lg font-bold tracking-tight text-ink-900 dark:text-ink-100">
          Complexity
          <ArrowRight
            className="mx-1.5 inline h-4 w-4 text-orange-600"
            aria-hidden="true"
          />
          <span className="sr-only">to</span>
          Clarity
        </span>
      </figcaption>

      <div
        ref={rootRef}
        className="om-scene"
        role="img"
        aria-label="Operating model: Al Aminn at the centre of eight connected domains — Operations, Sales, Education, Partnerships, AI, CRM, Marketing and Teams."
        onPointerMove={onPointerMove}
        onPointerLeave={() => setTilt(0, 0)}
      >
        <div className="om-view">
          <div ref={stageRef} className="om-stage">
            <div className="om-plate-shadow" />
            {PLATE_LAYERS.map((layer) => (
              <div
                key={layer.depth}
                className="om-plate"
                style={
                  {
                    transform: `translateZ(${em(layer.z)})`,
                    "--om-depth": layer.depth,
                  } as React.CSSProperties
                }
              />
            ))}
            <div className="om-plate om-plate--top" />

            <div className="om-ring om-ring--inner" />
            <div className="om-ring om-ring--orbit">
              <span className="om-anim" />
            </div>
            <div className="om-core-shadow om-anim" />

            {DOMAINS.map((domain, index) => (
              <div
                key={`link-${domain.id}`}
                className="om-link"
                style={{
                  transform: `translate3d(${em(CENTER)}, ${em(CENTER)}, ${em(FLOOR)}) rotateZ(${domain.angle}deg)`,
                }}
              >
                <span
                  className="om-link__pulse om-anim"
                  style={{ animationDelay: `${(index * 0.55).toFixed(2)}s` }}
                />
              </div>
            ))}

            {DOMAINS.map((domain) => {
              const point = polar(domain.angle, RING);
              return (
                <div
                  key={domain.id}
                  className="om-node"
                  style={{
                    transform: `translate3d(${em(point.x)}, ${em(point.y)}, ${em(FLOOR)})`,
                  }}
                >
                  <span className="om-node__base" />
                  <span
                    className="om-node__side"
                    style={{ transform: `translateZ(${em(NODE_TOP / 2)})` }}
                  />
                  <span
                    className="om-node__top"
                    style={{ transform: `translateZ(${em(NODE_TOP)})` }}
                  />
                  <span
                    className="om-node__stem"
                    style={{
                      height: em(LABEL_Z - NODE_TOP),
                      transform: `translateZ(${em(NODE_TOP)}) rotateX(90deg)`,
                    }}
                  />
                  <span
                    className="om-node__label"
                    style={{
                      transform: `translateZ(${em(LABEL_Z)}) rotateZ(32deg) rotateX(-58deg)`,
                    }}
                  >
                    <span className="om-node__text">{domain.label}</span>
                  </span>
                </div>
              );
            })}

            <div
              className="om-core"
              style={{
                transform: `translate3d(${em(CENTER)}, ${em(CENTER)}, ${em(FLOOR)})`,
              }}
            >
              <span className="om-core__stem" />
              <span className="om-core__lift om-anim">
                <span className="om-core__orb">
                  <span className="om-core__name">Al Aminn</span>
                  <span className="om-core__tag">Center</span>
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600 dark:text-ink-300">
          <li className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full bg-gradient-to-br from-blue-400 to-blue-700"
              aria-hidden="true"
            />
            Core
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full bg-blue-600"
              aria-hidden="true"
            />
            Domain
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-4 rounded-full bg-blue-500"
              aria-hidden="true"
            />
            Link
          </li>
        </ul>

        {mounted && !reducedMotion && (
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink-200 bg-white/80 px-3 text-xs font-semibold text-ink-700 backdrop-blur transition-colors hover:border-blue-300 hover:text-blue-700 dark:border-white/10 dark:bg-ink-900/80 dark:text-ink-200 dark:hover:border-blue-400 dark:hover:text-blue-200"
          >
            {paused ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {paused ? "Play motion" : "Pause motion"}
          </button>
        )}
      </div>
    </figure>
  );
}
