"use client";

import { Fragment, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { adminFetch, slugify } from "./lib";
import { GalleryField } from "./gallery-field";
import { ImageField } from "./image-field";
import { ProjectGalleryField } from "./project-gallery-field";

type FieldBase = { name: string; label: string; required?: boolean; help?: string; /** Optional heading this field is listed under. */ group?: string };

export type Field =
  | (FieldBase & { type: "text" | "email" | "tel" | "number" | "url" | "textarea"; placeholder?: string; rows?: number })
  | (FieldBase & { type: "select"; options: { value: string; label: string }[] })
  | (FieldBase & { type: "checkbox" })
  | (FieldBase & { type: "date" })
  | (FieldBase & {
      /**
       * A picture. `name` holds the address; the other keys, when given,
       * hold the description for screen readers, the focal point, the
       * optional caption and the frame it is shown in. A key that is left
       * out is neither shown nor written.
       */
      type: "image";
      altKey?: string;
      focusKey?: string;
      captionKey?: string;
      ratioKey?: string;
      category?: string;
    })
  | (FieldBase & { type: "gallery"; category?: string })
  /** A project's pictures: `{ url, alt, focus, caption, credit, mobileUrl, placement }`. */
  | (FieldBase & { type: "project-gallery"; category?: string });

export type SaveResult = { data: unknown; warnings: string[] };

/**
 * Generic create/edit dialog used by most admin pages.
 * On save: PUT (if id) or POST (if not) to endpoint, then onSaved(result).
 *
 * Mount the dialog only while it is open (`{open && <ResourceDialog … />}`)
 * so every record starts from its own `initial` values.
 */
export function ResourceDialog({
  open, onClose, onSaved, endpoint, title, fields, initial, id, renderPreview, description, transform,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (result: SaveResult) => void;
  endpoint: string;            // e.g. "/api/v1/admin/contacts"
  title: string;
  fields: Field[];
  initial?: Record<string, unknown>;
  id?: string;                 // when set → PUT /endpoint/[id], else POST /endpoint
  /** Optional preview of the record exactly as the public page will show it. */
  renderPreview?: (values: Record<string, unknown>) => React.ReactNode;
  description?: string;
  /** Last change to the payload before it is sent (e.g. renaming a field). */
  transform?: (payload: Record<string, unknown>) => Record<string, unknown>;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(initial || {});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");

  function set(name: string, v: unknown) {
    setValues((s) => ({ ...s, [name]: v }));
  }

  const text = (name: string): string => {
    const value = values[name];
    return typeof value === "string" ? value : value == null ? "" : String(value);
  };

  /** Uploads follow the record's own visibility; otherwise they stay private. */
  const uploadVisibility: "public" | "unlisted" | "private" =
    values.visibility === "public" || values.visibility === "unlisted" ? values.visibility : "private";

  async function save() {
    setLoading(true);
    setError(null);
    try {
      // Auto-slug if a slug field is present and tied to a name or title field
      let payload: Record<string, unknown> = { ...values };
      if ("slug" in payload && !payload.slug && (payload.name || payload.title)) {
        payload.slug = slugify(String(payload.name || payload.title));
      }
      if (transform) payload = transform(payload);
      const url = id ? `${endpoint}/${id}` : endpoint;
      const method = id ? "PUT" : "POST";
      const env = await adminFetch(url, { method, body: JSON.stringify(payload) });
      const warnings = Array.isArray(env.meta?.warnings) ? (env.meta.warnings as string[]) : [];
      onSaved?.({ data: env.data, warnings });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setLoading(false);
    }
  }

  function renderField(f: Field) {
    const v = values[f.name] ?? (f.type === "checkbox" ? false : "");

    if (f.type === "image") {
      const { altKey, focusKey, captionKey, ratioKey } = f;
      return (
        <ImageField
          key={f.name}
          id={f.name}
          label={f.label}
          category={f.category}
          uploadVisibility={uploadVisibility}
          help={f.help}
          showFocus={Boolean(focusKey)}
          showCaption={Boolean(captionKey)}
          showRatio={Boolean(ratioKey)}
          value={{
            url: text(f.name),
            alt: altKey ? text(altKey) : "",
            focus: focusKey ? text(focusKey) : "",
            caption: captionKey ? text(captionKey) : "",
            ratio: ratioKey ? text(ratioKey) || "16:10" : "",
          }}
          onChange={(next) =>
            setValues((s) => {
              const patch: Record<string, unknown> = { [f.name]: next.url };
              if (altKey) patch[altKey] = next.alt;
              if (focusKey) patch[focusKey] = next.focus;
              if (captionKey) patch[captionKey] = next.caption;
              if (ratioKey) patch[ratioKey] = next.ratio;
              return { ...s, ...patch };
            })
          }
        />
      );
    }

    if (f.type === "project-gallery") {
      return (
        <ProjectGalleryField
          key={f.name}
          id={f.name}
          label={f.label}
          category={f.category}
          uploadVisibility={uploadVisibility}
          help={f.help}
          value={text(f.name)}
          onChange={(next) => set(f.name, next)}
        />
      );
    }

    if (f.type === "gallery") {
      return (
        <GalleryField
          key={f.name}
          id={f.name}
          label={f.label}
          category={f.category}
          uploadVisibility={uploadVisibility}
          help={f.help}
          value={text(f.name)}
          onChange={(next) => set(f.name, next)}
        />
      );
    }

    return (
      <div key={f.name} className="grid gap-2">
        <Label htmlFor={f.name}>
          {f.label}{f.required && <span className="text-destructive ml-1">*</span>}
        </Label>
        {f.type === "textarea" ? (
          <Textarea
            id={f.name}
            value={String(v)}
            onChange={(e) => set(f.name, e.target.value)}
            placeholder={f.placeholder ?? ""}
            rows={f.rows ?? 4}
          />
        ) : f.type === "select" ? (
          <Select value={String(v)} onValueChange={(val) => set(f.name, val)}>
            {/* The id ties the trigger to its label, so the label names the control. */}
            <SelectTrigger id={f.name}><SelectValue placeholder="Select..." /></SelectTrigger>
            <SelectContent>
              {f.options.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : f.type === "checkbox" ? (
          <input
            id={f.name}
            type="checkbox"
            checked={Boolean(v)}
            onChange={(e) => set(f.name, e.target.checked)}
            className="h-4 w-4"
          />
        ) : (
          <Input
            id={f.name}
            type={f.type}
            value={String(v)}
            onChange={(e) => set(f.name, e.target.value)}
            placeholder={"placeholder" in f ? f.placeholder ?? "" : ""}
          />
        )}
        {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? "Fill in the fields below. Required fields are marked with *."}
          </DialogDescription>
        </DialogHeader>

        {renderPreview && (
          <div className="flex gap-2 border-b pb-3">
            <Button
              type="button"
              size="sm"
              variant={tab === "edit" ? "default" : "outline"}
              onClick={() => setTab("edit")}
            >
              Edit
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === "preview" ? "default" : "outline"}
              onClick={() => setTab("preview")}
            >
              Preview
            </Button>
          </div>
        )}

        {error && <div className="text-sm text-destructive">{error}</div>}

        {tab === "preview" && renderPreview ? (
          <div className="py-2">{renderPreview(values)}</div>
        ) : (
          <div className="grid gap-4 py-2">
            {fields.map((f, index) => {
              const previous = fields[index - 1];
              const heading = f.group && f.group !== previous?.group ? (
                <h3
                  key={`group-${f.group}`}
                  className="border-b pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  {f.group}
                </h3>
              ) : null;
              return (
                <Fragment key={f.name}>
                  {heading}
                  {renderField(f)}
                </Fragment>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button onClick={save} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
            {id ? "Save changes" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
