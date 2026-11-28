'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { PublicAndAuthViews } from '@/components/views/PublicAndAuthViews';
import { RoleDashboardsView } from '@/components/views/RoleDashboardsView';
import { DocumentWorkflowViews } from '@/components/views/DocumentWorkflowViews';
import { ManagementAndAnalyticsViews } from '@/components/views/ManagementAndAnalyticsViews';

export default function EduApproveHomePage() {
  return (
    <AppShell>
      <PublicAndAuthViews />
      <RoleDashboardsView />
      <DocumentWorkflowViews />
      <ManagementAndAnalyticsViews />
    </AppShell>
  );
}
