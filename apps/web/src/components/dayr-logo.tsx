export function Spark({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${r / 10})`}
      fill="currentColor"
      stroke="none"
      d="M0-10C1.3-3.4 3.4-1.3 10 0 3.4 1.3 1.3 3.4 0 10-1.3 3.4-3.4 1.3-10 0-3.4-1.3-1.3-3.4 0-10Z"
    />
  );
}

export function OrbitMark({ starClassName }: { starClassName?: string }) {
  return (
    <>
      <path d="M13 3.2A6.5 6.5 0 1 0 18 9.5M5 9.5V21M9 3.5V21M16 14l6 7" strokeWidth="2" />
      <g className={starClassName}>
        <Spark x={18.3} y={4.4} r={3.6} />
      </g>
    </>
  );
}

export function DayRWordmark() {
  return (
    <span className="whitespace-nowrap">
      <span className="sr-only">DayR</span>
      <span aria-hidden="true">Dayℝ</span>
    </span>
  );
}

export function DayRLogo({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="1.5 -0.5 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <OrbitMark />
    </svg>
  );
}
