/** Small, deliberately evolvable presentation helper. It has no authority or side effects. */
export function formatDraftLabel(fileCount: number): string {
  return `${fileCount} file${fileCount === 1 ? "" : "s"} proposed for review`;
}
