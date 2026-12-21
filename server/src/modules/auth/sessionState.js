// Only refresh rotation writes revokedAt and lastUsedAt together. This signal
// allows a tab to attempt /auth/sync. It never authorizes a protected request.
export const isRotatedSession = (session, now = new Date()) =>
  Boolean(
    session?.revokedAt &&
    session.lastUsedAt?.getTime() === session.revokedAt.getTime() &&
    session.expiresAt > now &&
    session.family?.userId === session.userId &&
    !session.family.revokedAt &&
    session.family.expiresAt > now &&
    session.user?.isActive
  );
