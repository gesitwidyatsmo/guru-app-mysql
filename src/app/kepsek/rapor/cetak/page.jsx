'use client';

import RaporPrintWorkspace from '@/components/erapor/RaporPrintWorkspace';

export default function KepsekCetakRaporPage() {
	return (
		<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16'>
			<RaporPrintWorkspace
				mode='kurikulum'
				backHref='/kepsek/rapor/monitoring'
				backLabel='Kembali ke Monitoring E-Rapor'
				showPrintStatus={true}
				readOnlyPrintStatus={true}
			/>
		</div>
	);
}
