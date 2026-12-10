import { notFound } from "next/navigation";
import ClientStage from "@/components/prototype/ClientStage";
import PortfolioStage from "@/components/prototype/PortfolioStage";
import ProposalStage from "@/components/prototype/ProposalStage";
import DeliverStage from "@/components/prototype/DeliverStage";

const STAGES = { client: ClientStage, portfolio: PortfolioStage, proposal: ProposalStage, deliver: DeliverStage } as const;

export default async function StagePage({ params }: { params: Promise<{ stage: string }> }) {
  const { stage } = await params;
  const Stage = STAGES[stage as keyof typeof STAGES];
  if (!Stage) notFound();
  return <Stage />;
}
