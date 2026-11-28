'use client';

import React, { useEffect } from 'react';
import { AppShell } from '@/components/AppShell';
import { PublicAndAuthViews } from '@/components/views/PublicAndAuthViews';
import { useEduApprove } from '@/context/EduApproveContext';

export default function DirectQrVerifyRoute() {
  const { navigate } = useEduApprove();

  useEffect(() => {
    navigate('public-qr-verify');
  }, []);

  return (
    <AppShell>
      <PublicAndAuthViews />
    </AppShell>
  );
}
