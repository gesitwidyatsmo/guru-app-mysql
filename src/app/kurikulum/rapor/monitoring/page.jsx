'use client';

import ERaporMonitoringDashboard from '@/components/erapor/ERaporMonitoringDashboard';

export default function KurikulumMonitoringERaporPage() {
	return (
		<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16'>
			<ERaporMonitoringDashboard mode='kurikulum' cetakHref='/kurikulum/rapor/cetak' />
		</div>
	);
}
