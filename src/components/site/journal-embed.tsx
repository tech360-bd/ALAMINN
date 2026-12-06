/**
 * An authorized official embed (a YouTube, Vimeo, Facebook, Instagram,
 * LinkedIn or X player) inside a story.
 *
 * Only the address is stored, and only an address from a provider's own
 * embed endpoint is rendered (see `cleanEmbedUrl`). The frame is sandboxed
 * and loaded lazily; no provider script is added to the page.
 */
export function JournalEmbed({ url, title }: { url: string | null; title: string }) {
  if (!url) return null;
  let safe: URL;
  try {
    safe = new URL(url);
  } catch {
    return null;
  }
  if (safe.protocol !== "https:") return null;

  return (
    <div className="my-8 overflow-hidden rounded-2xl border bg-muted">
      <iframe
        src={safe.toString()}
        title={`Embedded media for ${title}`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
        allow="fullscreen; picture-in-picture"
        className="aspect-video w-full border-0"
      />
    </div>
  );
}
