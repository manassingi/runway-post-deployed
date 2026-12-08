import { verify } from "@/lib/passport";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const result = verify(token);
  if (!result) return Response.json({ error: "This passport link is damaged." }, { status: 400 });
  return Response.json(result);
}
