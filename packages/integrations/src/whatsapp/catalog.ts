import type { Template } from "@ds/shared/contract";
import { z } from "zod";
import { type Graph, graphId } from "./graph.js";
import { type Definition, templateDefinitions } from "./templates.js";
import { type ProviderAccount, WhatsappError } from "./types.js";

// Small, self-contained document for provider approval. There is no input
// from the school, payment, branding or receipt storage.
function samplePdf() {
  const content =
    "BT /F1 14 Tf 45 730 Td (DEMO - sample driving school receipt - INR 2000) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];
  let pdf = "%PDF-1.4\n",
    index = "xref\n0 6\n0000000000 65535 f \n";
  for (const [i, obj] of objects.entries()) {
    index += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  return Buffer.from(
    `${pdf + index}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`,
  );
}

async function uploadExample(graph: Graph, token: string) {
  const pdf = samplePdf();
  const { id } = await graph.request(
    `${graph.appId}/uploads`,
    z.object({
      id: z
        .string()
        .max(2048)
        .regex(/^upload:[A-Za-z0-9_=:.-]+(?:\?sig=[A-Za-z0-9_=.-]+)?$/),
    }),
    {
      token,
      body: {},
      query: {
        file_name: "sample.pdf",
        file_length: String(pdf.length),
        file_type: "application/pdf",
      },
    },
  );
  const { h } = await graph.request(id, z.object({ h: z.string().min(1).max(4096) }), {
    token,
    body: pdf,
  });
  return h;
}

const fields = z.object({ id: graphId, category: z.string(), status: z.string() });
const existing = fields.extend({
  name: z.string(),
  language: z.string(),
  components: z.array(
    z.object({ type: z.string(), format: z.string().optional(), text: z.string().optional() }),
  ),
  rejected_reason: z.string().nullish(),
});
const page = z.object({
  data: z.array(existing),
  paging: z
    .object({ next: z.string().optional(), cursors: z.object({ after: z.string() }).optional() })
    .optional(),
});

function matches(def: Definition, row: z.infer<typeof existing>) {
  const [first, second] = row.components;
  if (row.components.length !== (def.document ? 2 : 1)) return false;
  if (def.document && (first?.type !== "HEADER" || first.format !== "DOCUMENT")) return false;
  const body = def.document ? second : first;
  return body?.type === "BODY" && body.text === def.text;
}

function state(
  def: Definition,
  row?: z.infer<typeof fields> & { rejected_reason?: string | null },
): Template {
  const { name, language, version } = def;
  const entry = { name, language, version };
  if (!row) return { ...entry, status: "disabled", reason: "template_missing" };
  if (row.category !== def.category)
    return { ...entry, status: "disabled", reason: "category_changed" };
  const status = row.status.toLowerCase();
  if (status === "approved" || status === "pending") return { ...entry, status, reason: null };
  const reason = z
    .string()
    .regex(/^[A-Z_]{1,64}$/)
    .safeParse(row.rejected_reason);
  return {
    ...entry,
    status: status === "paused" || status === "rejected" ? status : "disabled",
    reason: reason.success ? reason.data : "template_unavailable",
  };
}

export async function catalog(
  graph: Graph,
  { wabaId, token }: ProviderAccount,
  create: boolean,
): Promise<Template[]> {
  const path = `${wabaId}/message_templates`;
  const templates: z.infer<typeof existing>[] = [];
  const query: Record<string, string> = {
    fields: "id,name,language,status,category,components,rejected_reason",
    limit: "100",
  };
  for (let i = 0; ; i++) {
    const result = await graph.request(path, page, { token, query });
    templates.push(...result.data);
    if (!result.paging?.next) break;
    if (!result.paging.cursors?.after || i >= 9)
      throw new WhatsappError("incomplete_template_list");
    query.after = result.paging.cursors.after;
  }
  const collected: Template[] = [];
  for (const def of templateDefinitions) {
    const { name, language, category } = def;
    const rows = templates.filter((t) => t.name === name && t.language === language);
    const [row] = rows;
    if (row) {
      const item = state(def, row);
      if (rows.length !== 1 || !matches(def, row)) {
        item.status = "disabled";
        item.reason = "template_mismatch";
      }
      collected.push(item);
    } else if (create) {
      const header = def.document
        ? [
            {
              type: "HEADER",
              format: "DOCUMENT",
              example: { header_handle: [await uploadExample(graph, token)] },
            },
          ]
        : [];
      const body = { type: "BODY", text: def.text, example: { body_text: [def.examples] } };
      const created = await graph.request(path, fields, {
        token,
        body: { name, language, category, components: [...header, body] },
      });
      collected.push(state(def, created));
    } else collected.push(state(def));
  }
  return collected;
}
