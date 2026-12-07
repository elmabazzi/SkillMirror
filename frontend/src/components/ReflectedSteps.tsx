import type { CSSProperties } from "react";
import "./ReflectedSteps.css";

// The sign-up visual: the SkillMirror journey drawn with the logo's own language.
// Like the "Reflected Step" logo (brand book §4) it is a staircase in flat colour,
// Mist into Teal as in the dark-background logo, with the Amber block floating above
// the top step: the next step. Below a mirror line, a faint reflection.
// Decorative drawing; the step names and the caption are real text.

const steps = ["Snapshot", "S1", "S2", "S3", "Summary"];

// Geometry (viewBox units). Five joined steps on a baseline, each one step higher.
// Kept low and wide, so every step name has room under its step.
const VIEW_W = 280;
const VIEW_H = 164;
const X0 = 10;
const STEP_W = 48;
const RISE = 16;
const BASELINE = 126;
const BLOCK = 30; // the amber block, a little wider than half a step, as in the logo
const BLOCK_GAP = 12;

const columns = steps.map((_, i) => ({
  x: X0 + i * STEP_W,
  height: RISE * (i + 1),
}));
const last = columns[columns.length - 1];
const block = {
  x: last.x + (STEP_W - BLOCK) / 2,
  y: BASELINE - last.height - BLOCK_GAP - BLOCK,
};

const pct = (value: number, of: number) => `${(value / of) * 100}%`;

export function ReflectedSteps() {
  return (
    <figure className="reflected-steps">
      <div className="reflected-steps__art">
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} aria-hidden="true" focusable="false">
          <defs>
            {/* Mist into Teal, left to right: reflection becoming progress. */}
            <linearGradient id="rs-fill" x1={X0} x2={X0 + steps.length * STEP_W} y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" style={{ stopColor: "var(--sm-mist)" }} />
              <stop offset="1" style={{ stopColor: "var(--sm-reflection-teal)" }} />
            </linearGradient>
            {/* The reflection fades out quickly: subtle, not a second staircase. */}
            <linearGradient id="rs-fade" x1="0" x2="0" y1={BASELINE} y2={VIEW_H} gradientUnits="userSpaceOnUse">
              <stop offset="0" style={{ stopColor: "white", stopOpacity: 0.16 }} />
              <stop offset="1" style={{ stopColor: "white", stopOpacity: 0 }} />
            </linearGradient>
            <mask id="rs-reflection-mask" maskUnits="userSpaceOnUse" x="0" y={BASELINE} width={VIEW_W} height={VIEW_H - BASELINE}>
              <rect x="0" y={BASELINE} width={VIEW_W} height={VIEW_H - BASELINE} fill="url(#rs-fade)" />
            </mask>
            <linearGradient id="rs-line" x1="0" x2={VIEW_W} y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" style={{ stopColor: "var(--sm-mirror-indigo)", stopOpacity: 0 }} />
              <stop offset="0.2" style={{ stopColor: "var(--sm-mirror-indigo)" }} />
              <stop offset="0.6" style={{ stopColor: "var(--sm-reflection-teal)" }} />
              <stop offset="0.9" style={{ stopColor: "var(--sm-spark-amber)" }} />
              <stop offset="1" style={{ stopColor: "var(--sm-spark-amber)", stopOpacity: 0 }} />
            </linearGradient>
          </defs>

          {/* The staircase: one joined silhouette, like the logo's. */}
          <g className="reflected-steps__steps" fill="url(#rs-fill)">
            {columns.map((column, i) => (
              <rect
                key={i}
                className="reflected-steps__step"
                style={{ "--i": i } as CSSProperties}
                x={column.x}
                y={BASELINE - column.height}
                width={STEP_W + 0.5 /* no hairline gaps between joined steps */}
                height={column.height}
              />
            ))}
          </g>
          <rect
            className="reflected-steps__block"
            x={block.x}
            y={block.y}
            width={BLOCK}
            height={BLOCK}
            style={{ fill: "var(--sm-spark-amber)" }}
          />

          {/* The reflection: the same shapes mirrored in the baseline, fading out. */}
          <g mask="url(#rs-reflection-mask)" fill="url(#rs-fill)">
            {columns.map((column, i) => (
              <rect
                key={i}
                className="reflected-steps__reflection"
                style={{ "--i": i } as CSSProperties}
                x={column.x}
                y={BASELINE}
                width={STEP_W + 0.5}
                height={column.height}
              />
            ))}
          </g>

          {/* The mirror line. */}
          <rect x="0" y={BASELINE - 1} width={VIEW_W} height="2" fill="url(#rs-line)" />
        </svg>

        <span
          className="reflected-steps__next"
          aria-hidden="true"
          style={{ right: pct(VIEW_W - block.x + 10, VIEW_W), top: pct(block.y + 6, VIEW_H) }}
        >
          Your next step
        </span>

        <ol
          className="reflected-steps__labels"
          aria-label="Your journey"
          style={{
            left: pct(X0, VIEW_W),
            width: pct(steps.length * STEP_W, VIEW_W),
            top: pct(BASELINE + 10, VIEW_H),
          }}
        >
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <figcaption className="reflected-steps__caption">
        A 10-minute career snapshot, three realistic tasks, then a summary with three next steps.
      </figcaption>
    </figure>
  );
}
