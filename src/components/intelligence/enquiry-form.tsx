"use client";

import { useState } from "react";

/**
 * The public enquiry form.
 *
 * Everything here is a real control: the fields map to the endpoint's contract,
 * the honeypot field is hidden from people and visible to bots, and the success
 * state shows the reference the server returned rather than a canned thank-you.
 *
 * Failures are shown per field where the server named a field, and as a single
 * message where it did not. A 429 is described as a rate limit rather than as a
 * generic error, because "try again later" is true and "something went wrong" is
 * not.
 */

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; reference: string }
  | { kind: "error"; message: string; fields: string[] };

const FIELD_LABEL: Record<string, string> = {
  name: "your name",
  email: "email address",
  category: "enquiry type",
  message: "message",
  message_too_long: "message length",
  consent_required: "privacy consent",
  organisation: "organisation",
  country: "country",
  rate_limited: "rate limit",
  rejected: "submission",
  persistence_failed: "delivery",
};

export function EnquiryForm({ categories }: { categories: { value: string; label: string }[] }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [fields, setFields] = useState({
    name: "",
    email: "",
    organisation: "",
    country: "",
    category: categories[0]?.value ?? "general",
    message: "",
    privacyConsent: false,
    website: "",
  });

  const update = <K extends keyof typeof fields>(key: K, value: (typeof fields)[K]) =>
    setFields((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState({ kind: "sending" });

    try {
      const response = await fetch("/api/v1/intelligence/enquiries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fields),
      });
      const json = (await response.json()) as {
        success: boolean;
        message: string;
        data: { reference?: string } | null;
        errors: string[];
      };

      if (response.ok && json.success && json.data?.reference) {
        setState({ kind: "sent", reference: json.data.reference });
        return;
      }

      const fieldsNamed = (json.errors ?? []).filter(
        (code) => code !== "rate_limited" && code !== "rejected" && code !== "persistence_failed",
      );
      setState({
        kind: "error",
        message:
          response.status === 429
            ? "Too many enquiries have been sent from this connection. Please try again in a few minutes."
            : json.message || "This enquiry could not be sent.",
        fields: json.errors ?? [],
      });
      if (fieldsNamed.length > 0) {
        document.getElementById(`enquiry-${fieldsNamed[0]}`)?.focus();
      }
    } catch {
      setState({
        kind: "error",
        message: "The form could not reach the server. Please check your connection and try again.",
        fields: [],
      });
    }
  }

  if (state.kind === "sent") {
    return (
      <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-6 dark:border-emerald-800 dark:bg-emerald-950/30">
        <h3 className="font-display text-lg font-extrabold text-emerald-900 dark:text-emerald-200">
          Your enquiry has been recorded
        </h3>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-emerald-900/90 dark:text-emerald-200/80">
          A person reads these. You will get a reply at the address you gave, usually within two
          working days. If the answer is that we cannot help yet, we will say so rather than send a
          proposal.
        </p>
        <p className="mt-3 text-[0.8125rem] font-semibold text-emerald-900 dark:text-emerald-200">
          Reference:{" "}
          <code className="rounded bg-white/70 px-1.5 py-0.5 font-mono dark:bg-emerald-950/60">
            {state.reference}
          </code>
        </p>
        <p className="mt-2 text-[0.75rem] text-emerald-800/80 dark:text-emerald-200/60">
          Keep this reference if you need to follow up.
        </p>
      </div>
    );
  }

  const bad = (code: string) => state.kind === "error" && state.fields.includes(code);

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {state.kind === "error" && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-[0.8125rem] text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <p className="font-semibold">{state.message}</p>
          {state.fields.length > 0 && (
            <p className="mt-1 text-[0.75rem]">
              Please check:{" "}
              {state.fields
                .map((code) => FIELD_LABEL[code] ?? code)
                .filter((label, index, list) => list.indexOf(label) === index)
                .join(", ")}
              .
            </p>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">
            Your name <span className="text-rose-600">*</span>
          </span>
          <input
            id="enquiry-name"
            required
            value={fields.name}
            onChange={(event) => update("name", event.target.value)}
            autoComplete="name"
            className={`mt-1 h-10 w-full rounded-lg border bg-white px-3 text-[0.875rem] text-ink-900 dark:bg-ink-900 dark:text-white ${
              bad("name")
                ? "border-rose-400 dark:border-rose-700"
                : "border-ink-300 dark:border-blue-800"
            }`}
          />
        </label>
        <label className="block">
          <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">
            Email <span className="text-rose-600">*</span>
          </span>
          <input
            id="enquiry-email"
            type="email"
            required
            value={fields.email}
            onChange={(event) => update("email", event.target.value)}
            autoComplete="email"
            className={`mt-1 h-10 w-full rounded-lg border bg-white px-3 text-[0.875rem] text-ink-900 dark:bg-ink-900 dark:text-white ${
              bad("email")
                ? "border-rose-400 dark:border-rose-700"
                : "border-ink-300 dark:border-blue-800"
            }`}
          />
        </label>
        <label className="block">
          <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">Organisation</span>
          <input
            value={fields.organisation}
            onChange={(event) => update("organisation", event.target.value)}
            autoComplete="organization"
            className="mt-1 h-10 w-full rounded-lg border border-ink-300 bg-white px-3 text-[0.875rem] text-ink-900 dark:border-blue-800 dark:bg-ink-900 dark:text-white"
          />
        </label>
        <label className="block">
          <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">Country</span>
          <input
            value={fields.country}
            onChange={(event) => update("country", event.target.value)}
            autoComplete="country-name"
            className="mt-1 h-10 w-full rounded-lg border border-ink-300 bg-white px-3 text-[0.875rem] text-ink-900 dark:border-blue-800 dark:bg-ink-900 dark:text-white"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">Enquiry type</span>
        <select
          value={fields.category}
          onChange={(event) => update("category", event.target.value)}
          className="mt-1 h-10 w-full rounded-lg border border-ink-300 bg-white px-3 text-[0.875rem] text-ink-900 dark:border-blue-800 dark:bg-ink-900 dark:text-white"
        >
          {categories.map((category) => (
            <option key={category.value} value={category.value}>
              {category.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[0.75rem] font-semibold text-ink-800 dark:text-blue-100">
          What are you trying to do? <span className="text-rose-600">*</span>
        </span>
        <textarea
          id="enquiry-message"
          required
          rows={6}
          value={fields.message}
          onChange={(event) => update("message", event.target.value)}
          placeholder="The situation, the volume, and what a good outcome would look like. Twenty characters minimum."
          className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-[0.875rem] leading-relaxed text-ink-900 dark:bg-ink-900 dark:text-white ${
            bad("message") || bad("message_too_long")
              ? "border-rose-400 dark:border-rose-700"
              : "border-ink-300 dark:border-blue-800"
          }`}
        />
        <span className="mt-1 block text-right text-[0.6875rem] text-ink-400 dark:text-blue-400/50">
          {fields.message.length} / 5000
        </span>
      </label>

      {/* Honeypot: visually hidden, not display:none, so a naive bot still fills it. */}
      <div aria-hidden="true" className="absolute h-0 w-0 overflow-hidden opacity-0">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            value={fields.website}
            onChange={(event) => update("website", event.target.value)}
          />
        </label>
      </div>

      <label className="flex items-start gap-2.5 text-[0.8125rem] leading-relaxed text-ink-700 dark:text-blue-200/80">
        <input
          id="enquiry-privacyConsent"
          type="checkbox"
          checked={fields.privacyConsent}
          onChange={(event) => update("privacyConsent", event.target.checked)}
          className="mt-0.5 size-4 shrink-0 rounded border-ink-300 text-blue-700 dark:border-blue-800"
        />
        <span>
          I agree that Alaminn.info may store these details to respond to this enquiry. Consent is
          recorded with a timestamp. <span className="text-rose-600">*</span>
        </span>
      </label>

      <button
        type="submit"
        disabled={state.kind === "sending"}
        className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-blue-700 px-5 text-[0.875rem] font-semibold text-white hover:bg-blue-800 disabled:opacity-60 sm:w-auto"
      >
        {state.kind === "sending" ? "Sending…" : "Send enquiry"}
      </button>
    </form>
  );
}
