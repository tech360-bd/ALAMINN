"use client";

/**
 * Key-free growth tools for the SEO and Social workspaces.
 *
 * Every tool is rule-based: the hashtag generator works from the words in
 * the draft, the UTM builder normalises values, the alt-text checks follow
 * fixed accessibility rules and the keyword check reads the page's own
 * HTML. No AI provider, no trend data and no external service is involved.
 */

import { useState } from "react";
import Link from "next/link";
import {
  Copy,
  Hash,
  Image as ImageIcon,
  Link2,
  Loader2,
  SearchCheck,
} from "lucide-react";
import { toast } from "sonner";
import { adminFetch } from "@/components/admin/lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyKit,
  Field,
  Notice,
  Panel,
  SelectField,
  StatusBadge,
  errorMessage,
} from "./shared";
import type { SeoCheck } from "@/lib/kits/seo";
import type { AltAuditEntry, AltCheckResult } from "@/lib/seo/alt-text";
import type { KeywordCheckResult } from "@/lib/seo/keyword-check";
import type { UtmResult } from "@/lib/seo/utm-builder";
import type { HashtagPlatform, HashtagResult } from "@/lib/social/hashtags";

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied.");
  } catch {
    toast.error("Could not copy. Select the text and copy it manually.");
  }
}

function CheckList({ checks }: { checks: SeoCheck[] }) {
  return (
    <ul className="divide-y">
      {checks.map((check) => (
        <li key={check.id} className="flex items-start gap-3 px-5 py-3 text-xs">
          <StatusBadge status={check.status} />
          <div className="min-w-0">
            <p className="font-semibold">{check.label}</p>
            <p className="text-muted-foreground break-words">{check.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

type KeywordResponse = {
  path: string;
  url: string;
  keyword: KeywordCheckResult;
  onPage: { score: number; checks: SeoCheck[]; summary: string };
};

type AltAuditResponse = {
  total: number;
  pass: number;
  warn: number;
  fail: number;
  rows: AltAuditEntry[];
  audited: number;
  limit: number;
};

export function SeoGrowthTools() {
  const [utm, setUtm] = useState({
    url: "/",
    source: "",
    medium: "",
    campaign: "",
    content: "",
    term: "",
  });
  const [utmBusy, setUtmBusy] = useState(false);
  const [utmError, setUtmError] = useState("");
  const [utmResult, setUtmResult] = useState<UtmResult | null>(null);

  const [kw, setKw] = useState({ path: "/", keyword: "" });
  const [kwBusy, setKwBusy] = useState(false);
  const [kwError, setKwError] = useState("");
  const [kwResult, setKwResult] = useState<KeywordResponse | null>(null);

  const [altAudit, setAltAudit] = useState<AltAuditResponse | null>(null);
  const [altBusy, setAltBusy] = useState(false);
  const [altError, setAltError] = useState("");
  const [altForm, setAltForm] = useState({
    altText: "",
    filename: "",
    decorative: false,
  });
  const [altCheck, setAltCheck] = useState<AltCheckResult | null>(null);

  async function buildUtm(e: React.FormEvent) {
    e.preventDefault();
    setUtmBusy(true);
    setUtmError("");
    try {
      const r = await adminFetch<UtmResult>("/api/v1/admin/seo/utm", {
        method: "POST",
        body: JSON.stringify(utm),
      });
      setUtmResult(r.data);
    } catch (err) {
      setUtmResult(null);
      setUtmError(errorMessage(err));
    } finally {
      setUtmBusy(false);
    }
  }

  async function runKeywordCheck(e: React.FormEvent) {
    e.preventDefault();
    setKwBusy(true);
    setKwError("");
    try {
      const r = await adminFetch<KeywordResponse>(
        "/api/v1/admin/seo/keyword-check",
        {
          method: "POST",
          body: JSON.stringify(kw),
        },
      );
      setKwResult(r.data);
    } catch (err) {
      setKwResult(null);
      setKwError(errorMessage(err));
    } finally {
      setKwBusy(false);
    }
  }

  async function runAltAudit() {
    setAltBusy(true);
    setAltError("");
    try {
      const r = await adminFetch<AltAuditResponse>(
        "/api/v1/admin/seo/alt-text",
      );
      setAltAudit(r.data);
    } catch (err) {
      setAltAudit(null);
      setAltError(errorMessage(err));
    } finally {
      setAltBusy(false);
    }
  }

  async function checkOneAlt(e: React.FormEvent) {
    e.preventDefault();
    setAltError("");
    try {
      const r = await adminFetch<AltCheckResult>("/api/v1/admin/seo/alt-text", {
        method: "POST",
        body: JSON.stringify({
          altText: altForm.altText,
          filename: altForm.filename || undefined,
          decorative: altForm.decorative,
        }),
      });
      setAltCheck(r.data);
    } catch (err) {
      setAltCheck(null);
      setAltError(errorMessage(err));
    }
  }

  const needsAttention = (altAudit?.rows ?? [])
    .filter((row) => row.status !== "pass")
    .slice(0, 50);

  return (
    <div className="mt-6 space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Campaign link builder (UTM)"
          description="Tag a page on this site for a campaign. Values are lower-cased, spaces become hyphens, and any UTM parameters already on the link are replaced."
        >
          <form onSubmit={buildUtm} className="p-5 space-y-4">
            <Field
              label="Page"
              hint="A path such as /higher-study, or a full https://alaminn.info link."
            >
              <Input
                value={utm.url}
                onChange={(e) => setUtm({ ...utm, url: e.target.value })}
                placeholder="/higher-study"
                required
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Source" hint="Where the visit comes from.">
                <Input
                  value={utm.source}
                  onChange={(e) => setUtm({ ...utm, source: e.target.value })}
                  placeholder="linkedin"
                  required
                />
              </Field>
              <Field label="Medium" hint="The channel type.">
                <Input
                  value={utm.medium}
                  onChange={(e) => setUtm({ ...utm, medium: e.target.value })}
                  placeholder="social"
                  required
                />
              </Field>
              <Field label="Campaign" hint="The campaign name.">
                <Input
                  value={utm.campaign}
                  onChange={(e) => setUtm({ ...utm, campaign: e.target.value })}
                  placeholder="spring-2026"
                  required
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Content (optional)" hint="Which creative or post.">
                <Input
                  value={utm.content}
                  onChange={(e) => setUtm({ ...utm, content: e.target.value })}
                  placeholder="carousel-1"
                />
              </Field>
              <Field label="Term (optional)" hint="The paid keyword, if any.">
                <Input
                  value={utm.term}
                  onChange={(e) => setUtm({ ...utm, term: e.target.value })}
                  placeholder="study-abroad"
                />
              </Field>
            </div>
            <Button type="submit" disabled={utmBusy}>
              {utmBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Link2 className="size-4" />
              )}
              Build link
            </Button>
            {utmError && <Notice tone="error">{utmError}</Notice>}
            {utmResult && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={utmResult.url}
                    aria-label="Campaign link"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => copy(utmResult.url)}
                  >
                    <Copy className="size-4" /> Copy
                  </Button>
                </div>
                {utmResult.notes.map((note) => (
                  <p key={note} className="text-[11px] text-muted-foreground">
                    {note}
                  </p>
                ))}
              </div>
            )}
          </form>
        </Panel>

        <Panel
          title="Keyword check"
          description="Fetches one public page and reports where a phrase appears: title, description, H1, opening words, URL, subheadings and how often it occurs."
        >
          <form onSubmit={runKeywordCheck} className="p-5 space-y-4">
            <Field
              label="Page"
              hint="A public path on this site. Admin and API routes cannot be checked."
            >
              <Input
                value={kw.path}
                onChange={(e) => setKw({ ...kw, path: e.target.value })}
                placeholder="/higher-study"
                required
              />
            </Field>
            <Field
              label="Keyword or phrase"
              hint="The phrase a reader would search for. Matching ignores case and punctuation."
            >
              <Input
                value={kw.keyword}
                onChange={(e) => setKw({ ...kw, keyword: e.target.value })}
                placeholder="higher study"
                required
              />
            </Field>
            <Button type="submit" disabled={kwBusy}>
              {kwBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <SearchCheck className="size-4" />
              )}
              Check page
            </Button>
            {kwError && <Notice tone="error">{kwError}</Notice>}
          </form>
          {kwResult && (
            <div className="border-t">
              <div className="px-5 py-3 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Keyword score:{" "}
                  <strong className="text-foreground">
                    {kwResult.keyword.score}/100
                  </strong>
                </span>
                <span>
                  On-page audit:{" "}
                  <strong className="text-foreground">
                    {kwResult.onPage.score}/100
                  </strong>
                </span>
                <span>
                  Occurrences:{" "}
                  <strong className="text-foreground">
                    {kwResult.keyword.occurrences}
                  </strong>{" "}
                  in {kwResult.keyword.wordCount} words
                </span>
              </div>
              <CheckList checks={kwResult.keyword.checks} />
              <p className="px-5 py-3 text-[11px] text-muted-foreground border-t">
                {kwResult.keyword.summary}
              </p>
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Image alt-text audit"
        description="Checks the alt text of stored media against fixed accessibility rules, and lets you test a value before you save it."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={runAltAudit}
            disabled={altBusy}
          >
            {altBusy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImageIcon className="size-4" />
            )}
            Audit media
          </Button>
        }
      >
        <div className="p-5 space-y-4">
          {altError && <Notice tone="error">{altError}</Notice>}
          {altAudit && altAudit.total === 0 && (
            <EmptyKit
              title="No media stored yet"
              description="Upload images in the media library, then run the audit."
            />
          )}
          {altAudit && altAudit.total > 0 && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {altAudit.total} images checked:{" "}
                <strong className="text-foreground">
                  {altAudit.pass} pass
                </strong>
                ,{" "}
                <strong className="text-foreground">
                  {altAudit.warn} need a look
                </strong>
                ,{" "}
                <strong className="text-foreground">
                  {altAudit.fail} fail
                </strong>
                .
                {altAudit.audited >= altAudit.limit &&
                  ` Only the ${altAudit.limit} most recent images were read.`}
              </p>
              {needsAttention.length === 0 ? (
                <Notice tone="success">
                  Every image checked has usable alt text.
                </Notice>
              ) : (
                <ul className="divide-y border rounded-lg">
                  {needsAttention.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-start gap-3 px-4 py-3 text-xs"
                    >
                      <StatusBadge status={row.status} />
                      <div className="min-w-0">
                        <p className="font-semibold break-all">
                          {row.filename}
                        </p>
                        <p className="text-muted-foreground break-words">
                          {row.altText || "(no alt text)"}
                        </p>
                        <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                          {row.issues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/media">
                  Edit alt text in the media library
                </Link>
              </Button>
            </div>
          )}

          <form onSubmit={checkOneAlt} className="border-t pt-4 space-y-3">
            <p className="text-xs font-semibold">Check one value</p>
            <Field
              label="Alt text"
              hint="Leave empty to see what a missing value reports."
            >
              <Textarea
                rows={2}
                value={altForm.altText}
                onChange={(e) =>
                  setAltForm({ ...altForm, altText: e.target.value })
                }
                placeholder="Al Aminn speaking at a university partnership meeting"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="File name (optional)"
                hint="Used to spot alt text that only repeats the file name."
              >
                <Input
                  value={altForm.filename}
                  onChange={(e) =>
                    setAltForm({ ...altForm, filename: e.target.value })
                  }
                  placeholder="portrait.jpg"
                />
              </Field>
              <label className="flex items-center gap-2 text-xs pt-5">
                <input
                  type="checkbox"
                  checked={altForm.decorative}
                  onChange={(e) =>
                    setAltForm({ ...altForm, decorative: e.target.checked })
                  }
                />
                Decorative image (an empty alt is correct)
              </label>
            </div>
            <Button type="submit" variant="outline" size="sm">
              Check alt text
            </Button>
            {altCheck && (
              <div className="flex items-start gap-3 text-xs">
                <StatusBadge status={altCheck.status} />
                <div>
                  {altCheck.issues.length === 0 ? (
                    <p>No issues found.</p>
                  ) : (
                    <ul className="list-disc pl-4">
                      {altCheck.issues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </form>
        </div>
      </Panel>
    </div>
  );
}

export function SocialHashtagTool() {
  const [form, setForm] = useState({
    title: "",
    body: "",
    platform: "linkedin" as HashtagPlatform,
    limit: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<HashtagResult | null>(null);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const limit = form.limit ? Number(form.limit) : undefined;
      const r = await adminFetch<HashtagResult>(
        "/api/v1/admin/social/hashtags",
        {
          method: "POST",
          body: JSON.stringify({
            title: form.title,
            body: form.body,
            platform: form.platform,
            limit,
          }),
        },
      );
      setResult(r.data);
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      className="mt-6"
      title="Hashtag generator"
      description="Suggests tags from the words in your draft. Rule-based: no AI, no trend data. Review the list and keep only the tags that fit the post."
    >
      <form onSubmit={generate} className="p-5 space-y-4">
        <Field label="Post title">
          <Input
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Higher study in the UK: a planning checklist"
          />
        </Field>
        <Field
          label="Post body"
          hint="The draft you are about to publish. Tags already typed with # are left alone."
        >
          <Textarea
            rows={4}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Write or paste the post…"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform">
            <SelectField
              label="Platform"
              value={form.platform}
              onChange={(value) =>
                setForm({ ...form, platform: value as HashtagPlatform })
              }
              options={[
                { value: "linkedin", label: "LinkedIn" },
                { value: "instagram", label: "Instagram" },
                { value: "facebook", label: "Facebook" },
                { value: "x", label: "X" },
                { value: "tiktok", label: "TikTok" },
                { value: "youtube", label: "YouTube" },
              ]}
            />
          </Field>
          <Field
            label="Maximum tags (optional)"
            hint="Leave empty to use the recommendation for the platform."
          >
            <Input
              type="number"
              min={1}
              max={30}
              value={form.limit}
              onChange={(e) => setForm({ ...form, limit: e.target.value })}
            />
          </Field>
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Hash className="size-4" />
          )}
          Generate tags
        </Button>
        {error && <Notice tone="error">{error}</Notice>}
        {result && (
          <div className="space-y-2">
            {result.hashtags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {result.hashtags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border px-2.5 py-1 text-xs font-medium"
                  >
                    {tag}
                  </span>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copy(result.hashtags.join(" "))}
                >
                  <Copy className="size-4" /> Copy all
                </Button>
              </div>
            ) : (
              <Notice tone="warning">{result.notes[0]}</Notice>
            )}
            {result.alreadyPresent.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Already in the draft: {result.alreadyPresent.join(" ")}
              </p>
            )}
            {result.hashtags.length > 0 &&
              result.notes.map((note) => (
                <p key={note} className="text-[11px] text-muted-foreground">
                  {note}
                </p>
              ))}
          </div>
        )}
      </form>
    </Panel>
  );
}
