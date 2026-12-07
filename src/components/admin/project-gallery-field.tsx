"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { UploadButton } from "./upload-button";
import {
  parseProjectGallery,
  PROJECT_GALLERY_PLACEMENTS,
  serializeProjectGallery,
  type ProjectGalleryPlacement,
  type ProjectPictureItem,
} from "@/lib/projects/fields";

/**
 * A project's own pictures: screenshots, demos and inline pictures.
 *
 * The value is the stored gallery — a JSON array of
 * `{ url, alt, focus, caption, credit, mobileUrl, placement }`. Every
 * picture can carry a description for screen readers, a focal point, a
 * caption, a credit, a separate phone version and the part of the page it
 * belongs to. The order here is the order on the page. Uploads follow the
 * visibility the caller passes; the default is private.
 */

const PLACEMENT_LABEL: Record<ProjectGalleryPlacement, string> = {
  demo: "Screenshots and demos",
  overview: "Inside the overview",
  architecture: "Inside the architecture part",
};

const EMPTY: ProjectPictureItem = {
  url: "",
  alt: "",
  focus: null,
  caption: null,
  credit: null,
  mobileUrl: null,
  placement: "demo",
};

export function ProjectGalleryField({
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
  const items = parseProjectGallery(value);
  const set = (next: ProjectPictureItem[]) => onChange(serializeProjectGallery(next));
  const patch = (index: number, change: Partial<ProjectPictureItem>) =>
    set(items.map((entry, i) => (i === index ? { ...entry, ...change } : entry)));
  const move = (index: number, step: -1 | 1) => {
    const target = index + step;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    set(next);
  };

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <Label htmlFor={id}>{label}</Label>

      {items.length > 0 && (
        <ol className="space-y-3">
          {items.map((item, index) => (
            <li key={`${item.url}-${index}`} className="grid gap-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-start gap-3">
                <img
                  src={item.url}
                  alt=""
                  className="h-20 w-32 shrink-0 rounded border object-cover"
                  style={item.focus ? { objectPosition: item.focus } : undefined}
                />
                <div className="min-w-[12rem] flex-1 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-alt-${index}`}>Alt text</Label>
                      <Input
                        id={`${id}-alt-${index}`}
                        value={item.alt}
                        placeholder="Describe the picture for screen readers"
                        onChange={(e) => patch(index, { alt: e.target.value })}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-focus-${index}`}>Focal point</Label>
                      <Input
                        id={`${id}-focus-${index}`}
                        value={item.focus ?? ""}
                        placeholder="50% 50%"
                        onChange={(e) => patch(index, { focus: e.target.value || null })}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-caption-${index}`}>Caption (optional)</Label>
                      <Input
                        id={`${id}-caption-${index}`}
                        value={item.caption ?? ""}
                        onChange={(e) => patch(index, { caption: e.target.value || null })}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-credit-${index}`}>Credit (optional)</Label>
                      <Input
                        id={`${id}-credit-${index}`}
                        value={item.credit ?? ""}
                        onChange={(e) => patch(index, { credit: e.target.value || null })}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-placement-${index}`}>Shown in</Label>
                  <Select
                    value={item.placement}
                    onValueChange={(placement) =>
                      patch(index, { placement: placement as ProjectGalleryPlacement })
                    }
                  >
                    <SelectTrigger id={`${id}-placement-${index}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROJECT_GALLERY_PLACEMENTS.map((placement) => (
                        <SelectItem key={placement} value={placement}>
                          {PLACEMENT_LABEL[placement]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-mobile-${index}`}>Phone version (optional)</Label>
                  <div className="flex gap-2">
                    <Input
                      id={`${id}-mobile-${index}`}
                      value={item.mobileUrl ?? ""}
                      placeholder="/ or https://"
                      onChange={(e) => patch(index, { mobileUrl: e.target.value || null })}
                    />
                    <UploadButton
                      category={category}
                      visibility={uploadVisibility}
                      label="Upload"
                      onUploaded={(asset) => patch(index, { mobileUrl: asset.url })}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Move picture ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Move picture ${index + 1} down`}
                  disabled={index === items.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove picture ${index + 1}`}
                  onClick={() => set(items.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <UploadButton
          category={category}
          visibility={uploadVisibility}
          label="Add picture"
          onUploaded={(asset) => set([...items, { ...EMPTY, url: asset.url }])}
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
            const sitePath = url.startsWith("/") && !url.startsWith("//");
            if (!sitePath && !url.startsWith("https://")) return;
            set([...items, { ...EMPTY, url }]);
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
