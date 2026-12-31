import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ColorVariant {
  name: string;
  hex: string;
  image?: string;
}

const ColorVariantEditor = ({
  variants,
  onChange,
}: {
  variants: ColorVariant[];
  onChange: (next: ColorVariant[]) => void;
}) => {
  const add = () => onChange([...variants, { name: "", hex: "#000000", image: "" }]);
  const update = (i: number, field: keyof ColorVariant, value: string) => {
    const next = [...variants];
    next[i] = { ...next[i], [field]: value };
    onChange(next);
  };
  const remove = (i: number) => onChange(variants.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-sm font-semibold text-foreground">Color Variants</Label>
        <Button type="button" variant="outline" size="sm" onClick={add} className="gap-1.5 h-9 px-3.5">
          <Plus className="h-3.5 w-3.5" /> Add Color
        </Button>
      </div>

      {variants.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No color variants added. Click &quot;Add Color&quot; to start.
        </p>
      ) : (
        <div className="space-y-2.5">
          {variants.map((v, i) => (
            <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end border border-border rounded-lg p-3">
              <div className="sm:col-span-4 space-y-1">
                <Label className="text-xs">Color Name</Label>
                <Input value={v.name} onChange={(e) => update(i, "name", e.target.value)} placeholder="Black" />
              </div>
              <div className="sm:col-span-3 space-y-1">
                <Label className="text-xs">Hex</Label>
                <div className="flex gap-1.5">
                  <input type="color" value={v.hex} onChange={(e) => update(i, "hex", e.target.value)} className="h-10 w-10 rounded border border-input p-0.5 bg-background cursor-pointer" />
                  <Input value={v.hex} onChange={(e) => update(i, "hex", e.target.value)} />
                </div>
              </div>
              <div className="sm:col-span-4 space-y-1">
                <Label className="text-xs">Image URL (optional)</Label>
                <Input value={v.image || ""} onChange={(e) => update(i, "image", e.target.value)} placeholder="https://..." />
              </div>
              <div className="sm:col-span-1 flex justify-end">
                <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} className="text-destructive">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ColorVariantEditor;
