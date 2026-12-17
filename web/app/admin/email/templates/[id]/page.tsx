import { Allowed } from "../../../_components/AdminShell";
import TemplateBuilder from "../../../_components/TemplateBuilder";

export const metadata = { title: "Email template · NoKard" };

/** /admin/email/templates/new (?category=…) or /admin/email/templates/<id>. */
export default async function TemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const [{ id }, { category }] = await Promise.all([params, searchParams]);
  return (
    <Allowed module="email" allUsers>
      <TemplateBuilder id={id} initialCategory={category} />
    </Allowed>
  );
}
