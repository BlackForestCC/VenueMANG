import fs from "node:fs";
import path from "node:path";
import { get, UPLOAD_DIR } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getCustomerByToken } from "@/lib/queries";
import type { DocumentRow } from "@/lib/types";

export const dynamic = "force-dynamic";

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "document";
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const document = get<DocumentRow>("SELECT * FROM documents WHERE id = ?", Number(id));
  if (!document) {
    return new Response("Not found", { status: 404 });
  }

  let allowed = false;
  const session = await getSessionUser();
  if (session) {
    allowed = true;
  } else {
    const token = new URL(request.url).searchParams.get("token");
    if (token && document.customer_id) {
      const customer = getCustomerByToken(token);
      allowed = Boolean(customer && customer.id === document.customer_id);
    }
  }
  if (!allowed) {
    return new Response("Not found", { status: 404 });
  }

  const filePath = path.join(UPLOAD_DIR, path.basename(document.file_path));
  if (!fs.existsSync(filePath)) {
    return new Response("The file is missing from storage", { status: 404 });
  }

  const bytes = fs.readFileSync(filePath);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": document.mime || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeFileName(document.name)}"`,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
    },
  });
}
