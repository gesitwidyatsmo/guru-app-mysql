'use client';

import RaporPrintWorkspace from '@/components/erapor/RaporPrintWorkspace';

export default function KurikulumCetakRaporPage() {
	return <RaporPrintWorkspace mode='kurikulum' showPrintStatus={true} readOnlyPrintStatus={false} />;
}
