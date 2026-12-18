'use client';

import ERaporMonitoringDashboard from '@/components/erapor/ERaporMonitoringDashboard';

export default function AdminMonitoringERaporPage() {
	return (
		<div className='max-w-7xl mx-auto pb-16'>
			<ERaporMonitoringDashboard mode='admin' cetakHref='/kurikulum/rapor/cetak' />
		</div>
	);
}
