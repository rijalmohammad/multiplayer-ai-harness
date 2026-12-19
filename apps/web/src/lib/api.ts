import type { ArtifactContentResponse, CreateRoomResponse } from "@mah/shared";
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

const filesBase = (roomId: string, artifactId: string) =>
  `${SERVER_URL}/api/rooms/${encodeURIComponent(roomId)}/artifacts/${encodeURIComponent(artifactId)}`;

export async function fetchArtifact(roomId: string, artifactId: string, version?: number): Promise<ArtifactContentResponse> {
  const res = await fetch(`${filesBase(roomId, artifactId)}${version ? `?version=${version}` : ""}`);
  if (!res.ok) throw new Error(res.status === 404 ? "This file or version no longer exists." : "Could not load the file.");
  return (await res.json()) as ArtifactContentResponse;
}

export function downloadUrl(roomId: string, artifactId: string, version?: number): string {
  return `${filesBase(roomId, artifactId)}/download${version ? `?version=${version}` : ""}`;
}
