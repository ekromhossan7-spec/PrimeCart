import { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadImage } from "@/lib/api";
import { toast } from "sonner";

interface SingleImageUploadProps {
  image: string;
  onChange: (url: string) => void;
  buttonLabel?: string;
  placeholder?: string;
}

const SingleImageUpload = ({
  image,
  onChange,
  buttonLabel = "Upload Image",
  placeholder = "Or paste image URL (https://...)",
}: SingleImageUploadProps) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      onChange(url);
      toast.success("Image uploaded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {image ? (
          <div className="relative h-20 w-32 rounded-lg border border-border overflow-hidden bg-muted shrink-0">
            <img src={image} alt="Uploaded" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
            <button
              type="button"
              onClick={() => onChange("")}
              className="absolute top-1 right-1 h-5 w-5 rounded-full bg-destructive text-white flex items-center justify-center"
              aria-label="Remove image"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-1.5">
          <Upload className="h-3.5 w-3.5" />
          {uploading ? "Uploading..." : buttonLabel}
        </Button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      </div>
      <Input value={image} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
};

export default SingleImageUpload;
