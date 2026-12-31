import { useState } from "react";

export function useTicketRefresh(ticketId?: string) {
  const [version, setVersion] = useState(0);
  const [detailVersion, setDetailVersion] = useState(0);

  function refresh(tickets?: ReadonlySet<string> | null) {
    setVersion(v => v + 1);
    if (ticketId && (!tickets || tickets.has(ticketId))) setDetailVersion(v => v + 1);
  }

  return { version, detailVersion, refresh };
}
