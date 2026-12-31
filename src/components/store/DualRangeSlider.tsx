interface DualRangeSliderProps {
  min: number;
  max: number;
  value: [number, number];
  onChange: (val: [number, number]) => void;
}

const DualRangeSlider = ({ min, max, value, onChange }: DualRangeSliderProps) => {
  const safeMax = Math.max(max, min + 1);
  const leftPct = ((value[0] - min) / (safeMax - min)) * 100;
  const rightPct = 100 - ((value[1] - min) / (safeMax - min)) * 100;

  return (
    <div className="space-y-3">
      <div className="relative h-2 rounded-full bg-muted">
        <div
          className="absolute h-2 rounded-full bg-primary"
          style={{ left: `${leftPct}%`, right: `${rightPct}%` }}
        />
        <input
          type="range"
          min={min}
          max={safeMax}
          value={value[0]}
          onChange={(e) => onChange([Math.min(Number(e.target.value), value[1]), value[1]])}
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
          aria-label="Minimum price"
        />
        <input
          type="range"
          min={min}
          max={safeMax}
          value={value[1]}
          onChange={(e) => onChange([value[0], Math.max(Number(e.target.value), value[0])])}
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
          aria-label="Maximum price"
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
        <span>৳{value[0].toLocaleString()}</span>
        <span>৳{value[1].toLocaleString()}</span>
      </div>
    </div>
  );
};

export default DualRangeSlider;
