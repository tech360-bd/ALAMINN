import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { Eye } from "lucide-react";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { PublicPage } from "@/components/site/public-chrome";
import { ProjectCaseStudy } from "@/components/site/project/project-case-study";
import { ProjectNotFound } from "@/components/site/project/project-not-found";
import { projectHero, type ProjectRecord } from "@/lib/projects/content";
import {
  isPublicProject,
  sessionMayPreviewProjects,
  PROJECT_PREVIEW_PARAM,
} from "@/lib/projects/visibility";
import { serializeJsonLd } from "@/lib/json-ld";
import { SITE_URL, DEFAULT_SHARE_IMAGE, absoluteMediaUrl, shareMetadata } from "@/lib/seo/page-metadata";

/**
 * A project's page.
 *
 * Rendered on every request, so the answer always follows the console: a
 * project that is public answers 200, and a project that is missing,
 * unpublished or private shows the not-found view below. `src/proxy.ts`
 * answers that case before the page is reached, with the site's not-found
 * page and a real HTTP 404 — the root loading boundary would otherwise
 * stream the page shell first and leave the status at 200, and the proxy
 * cannot tell a data request from a document request. The view below is
 * what is left when the proxy does not answer first.
 *
 * An editor signed in with `projects.view` may open
 * `/projects/<slug>?preview=1` to read a project that is not public yet.
 */

export const dynamic = "force-dynamic";

type Params = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** One lookup per request, shared by the metadata and the page. */
const loadProject = cache((slug: string) => db.project.findUnique({ where: { slug } }));

/** True only for a signed-in editor who asked for the preview address. */
const mayPreview = cache(async (asked: boolean) => {
  if (!asked) return false;
  return sessionMayPreviewProjects(await getSession());
});

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { slug } = await params;
  const asked = (await searchParams)[PROJECT_PREVIEW_PARAM] === "1";
  const project = await loadProject(slug);
  const previewing = !!project && !isPublicProject(project) && (await mayPreview(asked));

  if (!project || (!isPublicProject(project) && !previewing)) {
    // No canonical: this address is not a page of the site.
    return {
      title: "Project not found",
      robots: { index: false, follow: false },
      alternates: { canonical: null },
    };
  }
  if (previewing) {
    return {
      title: `${project.name} (preview)`,
      robots: { index: false, follow: false },
      alternates: { canonical: null },
    };
  }

  const hero = projectHero(project as ProjectRecord);
  return {
    title: project.name,
    description: project.shortDescription,
    ...shareMetadata({
      title: project.name,
      description: project.shortDescription,
      path: `/projects/${slug}`,
      image: hero?.url ?? project.coverMedia ?? project.logo,
    }),
  };
}

export default async function ProjectDetailPage({ params, searchParams }: Params) {
  const { slug } = await params;
  const asked = (await searchParams)[PROJECT_PREVIEW_PARAM] === "1";
  const project = await loadProject(slug);
  const publicProject = isPublicProject(project);
  const previewing = !!project && !publicProject && (await mayPreview(asked));
  if (!project || (!publicProject && !previewing)) {
    return (
      <PublicPage>
        <ProjectNotFound />
      </PublicPage>
    );
  }

  const record = project as ProjectRecord;
  const projectUrl = `${SITE_URL}/projects/${record.slug}`;
  const hero = projectHero(record);
  const image = absoluteMediaUrl(hero?.url) ?? absoluteMediaUrl(record.logo) ?? DEFAULT_SHARE_IMAGE;

  return (
    <PublicPage>
      {previewing ? (
        <div
          role="status"
          className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <div className="container mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1">
            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              <strong>Preview.</strong> Only signed-in editors can see this page. It is not
              public, it is not in the sitemap and search engines are told not to index it.
            </p>
            <Link href="/admin/projects" className="font-medium underline underline-offset-2">
              Back to the projects console
            </Link>
          </div>
        </div>
      ) : null}
      {!previewing ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd({
              "@context": "https://schema.org",
              "@type": "CreativeWork",
              name: record.name,
              description: record.shortDescription,
              image: [image],
              author: { "@type": "Person", name: "Al Aminn", url: SITE_URL },
              dateModified: project.updatedAt.toISOString(),
              mainEntityOfPage: { "@type": "WebPage", "@id": projectUrl },
              inLanguage: "en",
              url: projectUrl,
            }),
          }}
        />
      ) : null}
      <ProjectCaseStudy project={record} />
    </PublicPage>
  );
}
