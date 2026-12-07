import Link from "next/link";
import { ArrowRight, Compass, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicPage } from "@/components/site/public-chrome";

/**
 * Shown when a project address cannot be opened by this visitor: the
 * project does not exist, is not published, or is private. The text is the
 * same in all three cases, so the page never reveals that a project exists.
 *
 * The project page renders this itself for a link followed inside the site.
 * A document request never reaches the page: `src/proxy.ts` answers it with
 * the not-found page and a real 404 before the page shell is streamed.
 */
export function ProjectNotFound() {
  return (
    <PublicPage>
      <div className="container mx-auto max-w-3xl px-4 py-24 text-center">
        <p className="font-display text-[96px] font-extrabold leading-none text-primary sm:text-[128px]">
          404
        </p>
        <h1 className="mt-4 font-display text-2xl font-bold tracking-tight sm:text-3xl">
          Project not found
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
          This project is not available at this address. It may have been
          unpublished, or the address may be mistyped. The projects page lists
          everything that is public.
        </p>
        <div className="mx-auto mt-8 grid w-full max-w-md gap-2 sm:grid-cols-2">
          <Button asChild className="gap-2">
            <Link href="/projects">
              <Compass className="h-4 w-4" aria-hidden="true" />
              Browse all projects
            </Link>
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href="/contact">
              <Mail className="h-4 w-4" aria-hidden="true" />
              Contact Al Aminn
            </Link>
          </Button>
        </div>
        <p className="mt-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            Back to home
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </p>
      </div>
    </PublicPage>
  );
}
