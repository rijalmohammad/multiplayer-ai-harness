import { z } from "zod";
import type { ArtifactType } from "@mah/shared";
import { createArtifact, editArtifact, findArtifact, getArtifactContent, listArtifacts } from "../artifacts.js";
import type { Hub } from "../hub.js";
import type { AiTool } from "./provider.js";

export interface ToolContext {
  roomId: string;
  hub: Hub;
  /** The person whose message triggered this run. Recorded on every version written. */
  requesterId: string;
  /** Shows progress to the room (e.g. "Writing plan.md…"). */
  announce(text: string): void;
  /** Plain-language record of what the tools did; used if the model ends without any text. */
  record(summary: string): void;
}

const fileType = z.enum(["markdown", "html"]);
const toType = (t: z.infer<typeof fileType>): ArtifactType => (t === "markdown" ? "MARKDOWN" : "HTML");

/**
 * The AI's only way to change files. These run on the server, so clients can never write files directly.
 * Failures are returned as text so the model can correct itself instead of aborting the run.
 */
export function buildFileTools(ctx: ToolContext): AiTool[] {
  const { roomId, hub, requesterId } = ctx;

  return [
    {
      name: "create_file",
      description:
        "Create a new file in the room that everyone can preview and download. Use for documents, plans, reports (markdown) or web pages (a single self-contained HTML file with inline CSS/JS). Fails if the name already exists; use edit_file for that.",
      parameters: z.object({
        name: z.string().describe('File name, e.g. "project-plan.md" or "landing.html"'),
        type: fileType.describe("markdown or html"),
        content: z.string().describe("The complete file content"),
      }),
      async execute({ name, type, content }: { name: string; type: z.infer<typeof fileType>; content: string }) {
        ctx.announce(`Writing ${name}…`);
        const res = await createArtifact({ roomId, name, type: toType(type), content, requestedById: requesterId });
        if (!res.ok) return `Error: ${res.error}`;
        hub.broadcast(roomId, { type: "artifact_updated", action: "created", artifact: res.value });
        ctx.record(`Created ${res.value.name} (v1).`);
        return `Created ${res.value.name} (version 1).`;
      },
    },
    {
      name: "edit_file",
      description:
        "Replace the content of an existing file with a new, complete version. Always send the whole file, not a diff. Previous versions are kept.",
      parameters: z.object({
        name: z.string().describe("Name of the existing file"),
        content: z.string().describe("The complete new file content"),
      }),
      async execute({ name, content }: { name: string; content: string }) {
        ctx.announce(`Editing ${name}…`);
        const found = await findArtifact(roomId, name);
        if (!found) {
          const names = (await listArtifacts(roomId)).map((a) => a.name);
          return `Error: no file named "${name}". ${names.length ? `Existing files: ${names.join(", ")}.` : "There are no files yet."} Use create_file for a new file.`;
        }
        const res = await editArtifact({ roomId, artifactId: found.id, content, requestedById: requesterId });
        if (!res.ok) return `Error: ${res.error}`;
        const { artifact, changed } = res.value;
        if (!changed) return `No changes: ${artifact.name} already has exactly this content.`;
        hub.broadcast(roomId, { type: "artifact_updated", action: "edited", artifact });
        ctx.record(`Updated ${artifact.name} (v${artifact.currentVersion}).`);
        return `Updated ${artifact.name} (version ${artifact.currentVersion}).`;
      },
    },
    {
      name: "read_file",
      description: "Read the latest content of a file in the room (use when its content is not already shown).",
      parameters: z.object({ name: z.string().describe("Name of the file") }),
      async execute({ name }: { name: string }) {
        const found = await findArtifact(roomId, name);
        if (!found) return `Error: no file named "${name}".`;
        const file = await getArtifactContent(roomId, found.id);
        return file ? file.content : `Error: could not read "${name}".`;
      },
    },
  ];
}
