import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { PublicAndAuthViews } from '@/components/views/PublicAndAuthViews';
import { RoleDashboardsView } from '@/components/views/RoleDashboardsView';
import { DocumentWorkflowViews } from '@/components/views/DocumentWorkflowViews';
import { ManagementAndAnalyticsViews } from '@/components/views/ManagementAndAnalyticsViews';

export default function EduApproveHomePage() {
  if (process.env.EDUSPHERE_DOCUMENTS_URL) redirect(process.env.EDUSPHERE_DOCUMENTS_URL);
  return (
    <AppShell>
      <PublicAndAuthViews />
      <RoleDashboardsView />
      <DocumentWorkflowViews />
      <ManagementAndAnalyticsViews />
    </AppShell>
  );
}
