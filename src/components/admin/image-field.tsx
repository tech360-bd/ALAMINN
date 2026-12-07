"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UploadButton } from "./upload-button";
import { COVER_RATIOS } from "@/lib/journal/visibility";

export interface ImageValue {
  url: string;
  alt: string;
  focus: string;
  caption: string;
  ratio: string;
}

/**
 * One picture with everything the site needs to show it well: the address,
 * the description for screen readers, the focal point, an optional caption
 * and (optionally) the frame it is shown in. Uploads follow the visibility
 * the caller passes; the default is private.
 */
export function ImageField({
  id,
  label,
  value,
  onChange,
  category,
  uploadVisibility = "private",
  showRatio = true,
  showFocus = true,
  showCaption = true,
  help,
}: {
  id: string;
  label: string;
  value: ImageValue;
  onChange: (next: ImageValue) => void;
  category?: string;
  uploadVisibility?: "public" | "unlisted" | "private";
  showRatio?: boolean;
  /** Hide the focal point for a record that has nowhere to store one. */
  showFocus?: boolean;
  /** Hide the caption for a record that has nowhere to store one. */
  showCaption?: boolean;
  help?: string;
}) {
  const set = (patch: Partial<ImageValue>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap items-start gap-4">
        {value.url ? (
          <img
            src={value.url}
            alt=""
            className="h-24 w-40 rounded-lg border object-cover"
            style={value.focus ? { objectPosition: value.focus } : undefined}
          />
        ) : (
          <div className="flex h-24 w-40 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
            No picture
          </div>
        )}
        <div className="flex flex-col gap-2">
          <UploadButton
            category={category}
            visibility={uploadVisibility}
            label="Upload picture"
            onUploaded={(asset) => set({ url: asset.url })}
          />
          {value.url && (
            <Button type="button" size="sm" variant="outline" onClick={() => set({ url: "" })}>
              Remove picture
            </Button>
          )}
        </div>
      </div>
      <Input
        id={id}
        value={value.url}
        placeholder="Or paste an address that starts with / or https://"
        onChange={(e) => set({ url: e.target.value })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-alt`}>Alt text</Label>
          <Input
            id={`${id}-alt`}
            value={value.alt}
            placeholder="Describe the picture for screen readers"
            onChange={(e) => set({ alt: e.target.value })}
          />
        </div>
        {showFocus && (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-focus`}>Focal point</Label>
            <Input
              id={`${id}-focus`}
              value={value.focus}
              placeholder="50% 50%"
              onChange={(e) => set({ focus: e.target.value })}
            />
          </div>
        )}
        {showCaption && (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-caption`}>Caption (optional)</Label>
            <Input
              id={`${id}-caption`}
              value={value.caption}
              onChange={(e) => set({ caption: e.target.value })}
            />
          </div>
        )}
        {showRatio && (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-ratio`}>Display ratio</Label>
            <Select value={value.ratio || "16:10"} onValueChange={(ratio) => set({ ratio })}>
              <SelectTrigger id={`${id}-ratio`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {COVER_RATIOS.map((ratio) => (
                  <SelectItem key={ratio} value={ratio}>{ratio}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}
