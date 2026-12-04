import { redirect } from "next/navigation";

export default async function JobDeepLinkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/?job=${encodeURIComponent(id)}`);
}
