import { copilotRequest } from "@/copilot/request";
import { connectorShare, connectorPreview, type ConnectorInputs, type ConnectorPreview, type ShareSettings } from "@/copilot/connectorInputs";
import { shareEngagement, type ShareEngagement } from "@/copilot/connectorMask";

// #123: what a share uploads, built from the engagement open in this tab, and the consent preview of exactly that.
// Pure, so the share control can build the copy the advisor authorizes at the moment they press Share (Task 5).

export interface ShareBody {
  inputs: ConnectorInputs;
  engagement: ShareEngagement;
  from_sample: boolean;
  share_salt: string;
}

export interface ShareBuild {
  inputs: ConnectorInputs;
  engagement: ShareEngagement;
  preview: ConnectorPreview;
  /** The request body fields every share carries. */
  body: ShareBody;
}

export function buildShare(state: Parameters<typeof copilotRequest>[0] & { shareSettings?: ShareSettings }, salt: string, sampleMode: boolean): ShareBuild {
  const request = copilotRequest(state, "");
  // PR 5a: the engagement's chosen sharing mode (private when none was chosen).
  const { inputs } = connectorShare(request.snapshot, { salt, share: state.shareSettings });
  const engagement = shareEngagement(request.context, salt, sampleMode);
  return { inputs, engagement, preview: connectorPreview(inputs), body: { inputs, engagement, from_sample: sampleMode, share_salt: salt } };
}
