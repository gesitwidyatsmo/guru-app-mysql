'use client';

import SchoolProfileSettingsPanel from '@/components/SchoolProfileSettingsPanel';

export default function KepsekSekolahPage() {
	return (
		<SchoolProfileSettingsPanel
			userRole='Kepala Sekolah'
			titimangsaHref='/kepsek/titimangsa'
			cetakHref='/kepsek/rapor/cetak'
		/>
	);
}
