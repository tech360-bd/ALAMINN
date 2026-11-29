"use client";

import { useEffect, useState } from "react";
import { ScheduleMeetingModal } from "./schedule-meeting-modal";

/**
 * Owns the schedule dialog on multi-page public routes. The homepage keeps its
 * existing SiteChrome owner and keyboard shortcuts; this listener only handles
 * the public navigation's explicit schedule event.
 */
export function PublicScheduleMeetingHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    window.addEventListener("alaminn:open-schedule-meeting", handleOpen);
    return () => window.removeEventListener("alaminn:open-schedule-meeting", handleOpen);
  }, []);

  return <ScheduleMeetingModal open={open} onOpenChange={setOpen} />;
}
