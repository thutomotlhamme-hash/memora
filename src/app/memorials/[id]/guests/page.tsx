import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { GuestManager } from '@/components/GuestManager';
import { StatusScreen } from '@/components/MemorialView';
import { SiteHeader } from '@/components/SiteHeader';
import { displayName } from '@/lib/memorial';
import { loadOwnedCase } from '@/lib/server/cases';
import { getServerSupabase, getSessionUser } from '@/lib/supabase/server';

export const metadata = { title: 'Messages & who’s coming', robots: { index: false } };

export default async function GuestsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await getServerSupabase();
  const user = await getSessionUser(supabase);
  if (!supabase || !user) redirect(`/account/login?next=/memorials/${id}/guests`);
  const loaded = await loadOwnedCase(supabase, id);
  if (!loaded) notFound();
  if (loaded.meta.status === 'DRAFT' || !loaded.meta.slug) {
    return (
      <StatusScreen
        eyebrow="Messages & who’s coming"
        title="Guests can write once the memorial is published."
        body="When it’s live, guests leave messages for the family and say they’ll be at the funeral. You’ll see them all here."
        action={
          <Link className="btn primary" href={`/memorials/${id}?step=publish`}>
            Go to publishing
          </Link>
        }
      />
    );
  }
  return (
    <>
      <SiteHeader />
      <main className="container" style={{ paddingBlock: 'clamp(32px, 6vw, 72px)' }}>
        <GuestManager caseId={id} name={displayName(loaded.draft.person)} slug={loaded.meta.slug} />
      </main>
    </>
  );
}
