/** Every bot is a small ghost: one silhouette, its own colour, eyes and tilt, all chosen from the bot id. */

const COLOURS = ["#c6f24e", "#4cb3f0", "#f2b33d", "#f0705a", "#5fd4a4", "#f08cb4", "#f5b78a", "#a9d6f5"];

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export const ghostColour = (id: string) => (id === "default" ? COLOURS[0] : COLOURS[hash(id) % COLOURS.length]);

/** Display name from an id: "research-bot" becomes "Research Bot". */
export const botName = (id: string) => id.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export function Ghost({ id, size = 36, awake = true, className = "" }: { id: string; size?: number; awake?: boolean; className?: string }) {
  const h = hash(id + "eyes");
  const eyes = h % 5;
  const tilt = ((hash(id + "tilt") % 13) - 6) * (id === "default" ? 0 : 1);
  const fill = ghostColour(id);
  const ink = "#0c0d0f";
  const eye = (cx: number, open: boolean) =>
    open ? <ellipse cx={cx} cy={18} rx={eyes === 1 ? 2.2 : 2.7} ry={eyes === 1 ? 3.4 : 2.7} fill={ink} /> : <path d={`M${cx - 2.6} 18.5h5.2`} stroke={ink} strokeWidth={2} strokeLinecap="round" />;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className={className}
      style={{ opacity: awake ? 1 : 0.55, transform: `rotate(${tilt}deg)`, transition: "opacity 300ms" }}
      aria-hidden="true"
    >
      <path d="M8 19a12 12 0 0 1 24 0v15.5l-4-3-4 3-4-3-4 3-4-3-4 3z" fill={fill} />
      {eyes === 2 ? (
        <>
          {eye(15, false)}
          {eye(25, false)}
        </>
      ) : eyes === 3 ? (
        <>
          {eye(15, true)}
          {eye(25, false)}
        </>
      ) : eyes === 4 ? (
        <>
          <circle cx={15} cy={18} r={1.8} fill={ink} />
          <circle cx={25} cy={18} r={1.8} fill={ink} />
        </>
      ) : (
        <>
          {eye(15, true)}
          {eye(25, true)}
        </>
      )}
    </svg>
  );
}
