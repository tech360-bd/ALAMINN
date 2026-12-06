import { resolve } from "node:path";

/**
 * Where uploaded files live.
 *
 * Persistent storage outside `public/`, so a standalone build, a PM2
 * release or a Docker volume keeps uploaded files and no browser ever
 * executes a raw upload straight from the web root.
 *
 *   <root>/public   files any visitor may load (public and unlisted media)
 *   <root>/private  files only an authenticated admin may load
 */
export function resolveUploadStorageDir(): string {
  const configured = process.env.UPLOAD_STORAGE_DIR?.trim();
  return configured ? resolve(configured) : resolve(process.cwd(), "storage", "uploads");
}

/** The address prefix of a file in the public folder. */
export const PUBLIC_UPLOAD_PREFIX = "/uploads/";
/** The address prefix of a file in the private folder. */
export const PRIVATE_UPLOAD_PREFIX = "/api/v1/admin/uploads/";
