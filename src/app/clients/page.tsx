"use client";

import dynamic from "next/dynamic";

// The application home: this browser's clients (docs/roadmap/MULTI_CLIENT_MANAGEMENT.md section 6). Rendered in the
// browser only (it reads browser storage), and outside the workstation chrome, which loads the workspace store.
const ClientsHome = dynamic(() => import("@/components/clients/ClientsHome").then((m) => m.ClientsHome), { ssr: false });

export default function ClientsPage() {
  return <ClientsHome />;
}
