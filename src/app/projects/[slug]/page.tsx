import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PublicPage } from "@/components/site/public-chrome";
import { ProjectCaseStudy } from "@/components/site/project/project-case-study";
import { projectHero, type ProjectRecord } from "@/lib/projects/content";
import { serializeJsonLd } from "@/lib/json-ld";
import { SITE_URL, DEFAULT_SHARE_IMAGE, absoluteMediaUrl, shareMetadata } from "@/lib/seo/page-metadata";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const project = await db.project.findFirst({
    where: { slug, visibility: "public" },
  });
  if (!project) return { title: "Project not found", robots: { index: false, follow: false } };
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

export default async function ProjectDetailPage({ params }: Params) {
  const { slug } = await params;
  const project = await db.project.findUnique({ where: { slug } });
  if (!project || project.visibility !== "public") notFound();

  const record = project as ProjectRecord;
  const projectUrl = `${SITE_URL}/projects/${record.slug}`;
  const hero = projectHero(record);
  const image = absoluteMediaUrl(hero?.url) ?? absoluteMediaUrl(record.logo) ?? DEFAULT_SHARE_IMAGE;

  return (
    <PublicPage>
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
      <ProjectCaseStudy project={record} />
    </PublicPage>
  );
}
