import { createHashTokenHook } from "./useHashToken";

export const useInvitationToken = createHashTokenHook("#join=");
export const useResetToken = createHashTokenHook("#reset=");
