const origins = (process.env.CLIENT_ORIGINS ?? "http://localhost:5173")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);

export const config = {
  port: Number(process.env.PORT ?? 3001),
  allowAnyOrigin: origins.includes("*"),
  origins,
};

export function isOriginAllowed(origin: string | undefined): boolean {
  // Non-browser clients send no Origin header.
  if (!origin) return true;
  return config.allowAnyOrigin || config.origins.includes(origin.replace(/\/$/, ""));
}
