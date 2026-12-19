export interface Identity {
  participantId: string;
  token: string;
  nickname: string;
}

const key = (roomId: string) => `mah:identity:${roomId}`;
const NICK_KEY = "mah:nickname";

export function loadIdentity(roomId: string): Identity | null {
  try {
    const raw = localStorage.getItem(key(roomId));
    return raw ? (JSON.parse(raw) as Identity) : null;
  } catch {
    return null;
  }
}

export function saveIdentity(roomId: string, identity: Identity): void {
  try {
    localStorage.setItem(key(roomId), JSON.stringify(identity));
    localStorage.setItem(NICK_KEY, identity.nickname);
  } catch {
    /* storage unavailable (private mode): identity just won't persist */
  }
}

export function clearIdentity(roomId: string): void {
  try {
    localStorage.removeItem(key(roomId));
  } catch {
    /* ignore */
  }
}

export function lastNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? "";
  } catch {
    return "";
  }
}
