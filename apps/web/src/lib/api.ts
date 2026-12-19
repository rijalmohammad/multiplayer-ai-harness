import type { CreateRoomResponse } from "@mah/shared";
import { SERVER_URL } from "./config";

export async function createRoom(): Promise<string> {
  const res = await fetch(`${SERVER_URL}/api/rooms`, { method: "POST" });
  if (!res.ok) throw new Error("Could not create a room. Please try again.");
  return ((await res.json()) as CreateRoomResponse).roomId;
}

/** "yes" | "no" | "error" (server unreachable). */
export async function checkRoom(roomId: string): Promise<"yes" | "no" | "error"> {
  try {
    const res = await fetch(`${SERVER_URL}/api/rooms/${encodeURIComponent(roomId)}`);
    if (res.ok) return "yes";
    return res.status === 404 ? "no" : "error";
  } catch {
    return "error";
  }
}
