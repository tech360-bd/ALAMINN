import { redirect } from "next/navigation";

/**
 * /admin/articles — moved.
 *
 * Articles and journal stories are one kind of record and are edited in one
 * place, the Journal Studio. The old address keeps working and lands on the
 * Articles tab, so there is no second editor to keep in step.
 */
export default function AdminArticlesRedirect() {
  redirect("/admin/journal?type=article");
}
