import type { Metadata } from 'next';
import { GuidesHub } from '@/components/marketing/guides-hub';

import { marketingPageMetadata } from '@/lib/marketing-seo';

export const metadata: Metadata = marketingPageMetadata({
  title: 'Guides & Insights | Constructa',
  description:
    'Short practical preview checklists for company profile, brief, price, programme and proposal — for accounts already set up for this preview only.',
  pathname: '/guides',
  index: false,
});

export default function GuidesPage() {
  return <GuidesHub />;
}
