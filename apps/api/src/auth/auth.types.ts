export interface AuthenticatedUser {
  role?: "OWNER" | "MEMBER";
  scopes?: string[];
  userId: string;
  familyId: string;
  memberId: string;
  email: string;
  displayName: string;
  avatarData?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AcceptInvitationInput extends LoginInput {
  invitationCode: string;
}

export interface AuthRequestContext {
  sourceIp: string;
}
