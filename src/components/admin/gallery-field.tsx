"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";
import { UploadButton } from "./upload-button";
import { type GalleryItem, parseGallery, serializeGallery } from "@/lib/journal/visibility";

/**
 * A list of pictures with a description each. The value is the stored
 * gallery: a JSON array of `{ url, alt, focus }`. Uploads follow the
 * visibility the caller passes; the default is private.
 */
export function GalleryField({
  id,
  label,
  value,
  onChange,
  category,
  uploadVisibility = "private",
  help,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  category?: string;
  uploadVisibility?: "public" | "unlisted" | "private";
  help?: string;
}) {
  const [address, setAddress] = useState("");
  const items = parseGallery(value);
  const set = (next: GalleryItem[]) => onChange(serializeGallery(next));

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <Label htmlFor={id}>{label}</Label>
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={`${item.url}-${index}`} className="flex flex-wrap items-center gap-3 rounded-lg border p-2">
              <img src={item.url} alt="" className="h-14 w-20 rounded border object-cover" />
              <Input
                className="min-w-[12rem] flex-1"
                value={item.alt}
                placeholder="Describe the picture"
                aria-label={`Description of picture ${index + 1}`}
                onChange={(e) =>
                  set(items.map((entry, i) => (i === index ? { ...entry, alt: e.target.value } : entry)))
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove picture ${index + 1}`}
                onClick={() => set(items.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <UploadButton
          category={category}
          visibility={uploadVisibility}
          label="Add picture"
          onUploaded={(asset) => set([...items, { url: asset.url, alt: "", focus: null }])}
        />
        <Input
          id={id}
          className="min-w-[12rem] flex-1"
          value={address}
          placeholder="Or paste an address that starts with / or https://"
          onChange={(e) => setAddress(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            const url = address.trim();
            if (!url.startsWith("/") && !url.startsWith("https://")) return;
            set([...items, { url, alt: "", focus: null }]);
            setAddress("");
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </div>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}
