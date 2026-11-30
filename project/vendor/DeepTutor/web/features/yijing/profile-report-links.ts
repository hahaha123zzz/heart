const reportSections = ["rhythm", "activity", "coverage", "knowledge"] as const;
export type ReportSection = typeof reportSections[number];

export function isReportSection(value: string | null): value is ReportSection {
  return reportSections.some(section => section === value);
}

export function profileReportHref(section: ReportSection, selection?: string) {
  const overview = section === "rhythm" || section === "activity";
  const params = new URLSearchParams({ tab: overview ? "overview" : "knowledge", section });
  if (overview) params.set("range", "7");
  if (selection) params.set(section === "knowledge" ? "point" : "date", selection);
  return `/profile?${params}`;
}
