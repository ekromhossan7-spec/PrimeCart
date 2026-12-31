import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const SizeVariantEditor = ({ sizes, onChange }: { sizes: string[]; onChange: (next: string[]) => void }) => {
  const [input, setInput] = useState("");

  const addValues = (raw: string) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const merged = [...sizes];
    for (const part of parts) {
      if (!merged.includes(part)) merged.push(part);
    }
    onChange(merged);
    setInput("");
  };

  return (
    <div className="space-y-2.5">
      <p className="text-xs text-muted-foreground">
        Add available sizes (e.g. S, M, L, XL or 40, 42, 44). Press Enter or comma to add.
      </p>
      {sizes.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {sizes.map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-secondary text-secondary-foreground border border-primary/20 text-xs font-semibold"
            >
              {s}
              <button
                type="button"
                onClick={() => onChange(sizes.filter((x) => x !== s))}
                className="hover:text-destructive transition-colors"
                aria-label={`Remove ${s}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          value={input}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(",")) {
              addValues(val);
            } else {
              setInput(val);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addValues(input);
            }
          }}
          placeholder="Type a size and press Enter"
        />
        <Button type="button" variant="outline" onClick={() => addValues(input)} className="gap-1 shrink-0">
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
    </div>
  );
};

export default SizeVariantEditor;
