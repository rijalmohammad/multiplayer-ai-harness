import { Prisma, type Artifact, type ArtifactVersion } from "@prisma/client";
import { MAX_FILE_CHARS, MAX_FILES_PER_ROOM, type ArtifactContentResponse, type ArtifactDTO, type ArtifactType } from "@mah/shared";
import { prisma } from "./db.js";

type ArtifactWithVersions = Artifact & { versions: Pick<ArtifactVersion, "version" | "requestedById" | "createdAt">[] };

const versionMeta = {
  select: { version: true, requestedById: true, createdAt: true },
  orderBy: { version: "asc" },
} satisfies Prisma.Artifact$versionsArgs;

export function toArtifactDTO(a: ArtifactWithVersions): ArtifactDTO {
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    currentVersion: a.currentVersion,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    versions: a.versions.map((v) => ({
      version: v.version,
      requestedById: v.requestedById,
      createdAt: v.createdAt.toISOString(),
    })),
  };
}

/**
 * Turns a model-supplied name into a safe file name with the right extension.
 * Returns null if nothing usable is left.
 */
export function normalizeFileName(raw: string, type: ArtifactType): string | null {
  let name = raw
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/[^\w.\- ]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\-\s]+/, "")
    .slice(0, 80)
    .trim();
  if (!name) return null;
  const hasExt = type === "MARKDOWN" ? /\.(md|markdown)$/i.test(name) : /\.html?$/i.test(name);
  if (!hasExt) name = `${name.replace(/\.+$/, "")}${type === "MARKDOWN" ? ".md" : ".html"}`;
  return name;
}

export async function listArtifacts(roomId: string): Promise<ArtifactDTO[]> {
  const rows = await prisma.artifact.findMany({
    where: { roomId },
    orderBy: { createdAt: "asc" },
    include: { versions: versionMeta },
  });
  return rows.map(toArtifactDTO);
}

/** Finds a file by name, ignoring case and a missing/different extension. */
export async function findArtifact(roomId: string, name: string): Promise<ArtifactDTO | null> {
  const all = await listArtifacts(roomId);
  const wanted = name.trim().toLowerCase();
  const stem = (n: string) => n.toLowerCase().replace(/\.(md|markdown|html?)$/, "");
  return all.find((a) => a.name.toLowerCase() === wanted) ?? all.find((a) => stem(a.name) === stem(wanted)) ?? null;
}

export type ArtifactResult<T = ArtifactDTO> = { ok: true; value: T } | { ok: false; error: string };

export async function createArtifact(input: {
  roomId: string;
  name: string;
  type: ArtifactType;
  content: string;
  requestedById: string;
}): Promise<ArtifactResult> {
  if (!input.content.trim()) return { ok: false, error: "The file content is empty." };
  if (input.content.length > MAX_FILE_CHARS) {
    return { ok: false, error: `The file is too large (max ${MAX_FILE_CHARS.toLocaleString("en-US")} characters).` };
  }
  const name = normalizeFileName(input.name, input.type);
  if (!name) return { ok: false, error: "That is not a valid file name." };

  const existing = await listArtifacts(input.roomId);
  if (existing.length >= MAX_FILES_PER_ROOM) {
    return { ok: false, error: `This room already has the maximum of ${MAX_FILES_PER_ROOM} files.` };
  }
  if (await findArtifact(input.roomId, name)) {
    return { ok: false, error: `A file named "${name}" already exists. Use edit_file to change it.` };
  }

  try {
    const row = await prisma.artifact.create({
      data: {
        roomId: input.roomId,
        name,
        type: input.type,
        versions: { create: { version: 1, content: input.content, requestedById: input.requestedById } },
      },
      include: { versions: versionMeta },
    });
    return { ok: true, value: toArtifactDTO(row) };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: `A file named "${name}" already exists. Use edit_file to change it.` };
    }
    throw err;
  }
}

/** Writes a new version. Returns the unchanged file (no new version) if the content is identical. */
export async function editArtifact(input: {
  roomId: string;
  artifactId: string;
  content: string;
  requestedById: string;
}): Promise<ArtifactResult<{ artifact: ArtifactDTO; changed: boolean }>> {
  if (!input.content.trim()) return { ok: false, error: "The new file content is empty." };
  if (input.content.length > MAX_FILE_CHARS) {
    return { ok: false, error: `The file is too large (max ${MAX_FILE_CHARS.toLocaleString("en-US")} characters).` };
  }

  const current = await prisma.artifact.findFirst({
    where: { id: input.artifactId, roomId: input.roomId },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!current) return { ok: false, error: "That file no longer exists." };

  if (current.versions[0]?.content === input.content) {
    const same = await prisma.artifact.findUniqueOrThrow({ where: { id: current.id }, include: { versions: versionMeta } });
    return { ok: true, value: { artifact: toArtifactDTO(same), changed: false } };
  }

  const row = await prisma.$transaction(async (tx) => {
    const { currentVersion } = await tx.artifact.update({
      where: { id: current.id },
      data: { currentVersion: { increment: 1 } },
      select: { currentVersion: true },
    });
    await tx.artifactVersion.create({
      data: {
        artifactId: current.id,
        version: currentVersion,
        content: input.content,
        requestedById: input.requestedById,
      },
    });
    return tx.artifact.findUniqueOrThrow({ where: { id: current.id }, include: { versions: versionMeta } });
  });
  return { ok: true, value: { artifact: toArtifactDTO(row), changed: true } };
}

/** Content of one version (latest by default), scoped to the room so ids alone grant nothing. */
export async function getArtifactContent(
  roomId: string,
  artifactId: string,
  version?: number,
): Promise<ArtifactContentResponse | null> {
  const row = await prisma.artifact.findFirst({
    where: { id: artifactId, roomId },
    include: { versions: versionMeta },
  });
  if (!row) return null;
  const wanted = version ?? row.currentVersion;
  const v = await prisma.artifactVersion.findUnique({
    where: { artifactId_version: { artifactId, version: wanted } },
    select: { content: true },
  });
  if (!v) return null;
  return { artifact: toArtifactDTO(row), version: wanted, content: v.content };
}

export interface FileForPrompt {
  name: string;
  type: ArtifactType;
  version: number;
  createdBy: string;
  lastEditedBy: string;
  content: string;
}

/** Latest content of every file in the room, with author names, for the AI's context. */
export async function loadFilesForPrompt(roomId: string): Promise<FileForPrompt[]> {
  const rows = await prisma.artifact.findMany({
    where: { roomId },
    orderBy: { createdAt: "asc" },
    include: {
      versions: {
        orderBy: { version: "asc" },
        include: { requestedBy: { select: { nickname: true } } },
      },
    },
  });
  return rows.map((a) => {
    const first = a.versions[0];
    const last = a.versions[a.versions.length - 1];
    return {
      name: a.name,
      type: a.type,
      version: a.currentVersion,
      createdBy: first?.requestedBy.nickname ?? "unknown",
      lastEditedBy: last?.requestedBy.nickname ?? "unknown",
      content: last?.content ?? "",
    };
  });
}
